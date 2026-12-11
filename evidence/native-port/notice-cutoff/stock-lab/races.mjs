import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);
const waitQuery = `SELECT requesting.TRX_MYSQL_THREAD_ID, blocking.TRX_MYSQL_THREAD_ID,
       requested.LOCK_TABLE, requested.LOCK_INDEX, COALESCE(requested.LOCK_DATA, '')
  FROM information_schema.INNODB_LOCK_WAITS queued
  JOIN information_schema.INNODB_TRX requesting ON requesting.TRX_ID = queued.REQUESTING_TRX_ID
  JOIN information_schema.INNODB_TRX blocking ON blocking.TRX_ID = queued.BLOCKING_TRX_ID
  JOIN information_schema.INNODB_LOCKS requested ON requested.LOCK_ID = queued.REQUESTED_LOCK_ID
  WHERE requested.LOCK_TYPE = 'RECORD'`;

export function noticeRaces(base, compose, project) {
  const database = ["compose", "-f", base, "-f", compose, "-p", project, "exec", "-T", "database", "sh", "-eu", "-c",
    'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb --protocol=SOCKET -u root --database="$MARIADB_DATABASE" --batch --skip-column-names --raw --unbuffered "$@"', 'notice-fixture'];

  async function waitingOn(owner, table, record) {
    const deadline = Date.now() + 10000;
    do {
      const { stdout } = await exec("docker", [...database, "-e", waitQuery], { timeout: 5000 });
      for (const line of stdout.trim().split("\n")) {
        const [requester, blocker, lockTable, lockIndex, lockData] = line.split("\t");
        if (blocker === owner && lockTable?.endsWith(`.\`${table}\``) &&
            (record === undefined || (lockIndex === "PRIMARY" && lockData === record))) {
          return requester;
        }
      }
      await delay(120);
    } while (Date.now() < deadline);
    throw Error(`Missing InnoDB wait for ${table} behind connection ${owner}`);
  }

  return async function overlap(groupedId, first, second) {
    assert.match(groupedId, /^[1-9]\d{0,19}$/);
    const holder = spawn("docker", database, { stdio: ["pipe", "pipe", "inherit"] });
    const ended = once(holder, "close");
    holder.stdin.on("error", () => {});
    const lines = createInterface({ input: holder.stdout });
    let firstRequest;
    let secondRequest;
    try {
      const held = once(lines, "line", { signal: AbortSignal.timeout(8000) });
      holder.stdin.write(`START TRANSACTION;\nSELECT CONNECTION_ID() FROM pre_home_notification WHERE id = ${groupedId} AND uid = 1 FOR UPDATE;\n`);
      const [holderId] = await Promise.race([
        held, ended.then(([code]) => { throw Error(`Fixture lock connection ended before reporting its ID (${code})`); }),
      ]);
      assert.match(holderId, /^[1-9]\d*$/);
      // Each request starts only after the previous row owner is visible in
      // InnoDB's wait graph. Releasing the fixture row establishes the order.
      firstRequest = first();
      firstRequest.catch(() => {});
      const firstId = await waitingOn(holderId, "pre_home_notification");
      secondRequest = second();
      secondRequest.catch(() => {});
      const secondId = await waitingOn(firstId, "pre_common_member", "1");
      assert.equal(new Set([holderId, firstId, secondId]).size, 3);
      holder.stdin.end("ROLLBACK;\n");
      const [code] = await ended;
      assert.equal(code, 0);
      const results = await Promise.all([firstRequest, secondRequest]);
      return { results, waits: ["grouped-notice-row", "recipient-member-row"] };
    } finally {
      if (!holder.stdin.writableEnded) holder.stdin.end("ROLLBACK;\n");
      await Promise.allSettled([ended, firstRequest, secondRequest]);
      lines.close();
    }
  };
}

export async function refillPromptAfter(base, compose, project, commit, priorTotal = 2) {
  const child = spawn("docker", ["compose", "-f", base, "-f", compose, "-p", project, "exec", "-T", "forum",
    "php", "/notice-fixture/state.php", "hold-stale-prompt-read", String(priorTotal)], { stdio: ["pipe", "pipe", "inherit"] });
  const ended = once(child, "close");
  child.stdin.on("error", () => {});
  const lines = createInterface({ input: child.stdout });
  try {
    const ready = once(lines, "line", { signal: AbortSignal.timeout(8000) });
    const [marker] = await Promise.race([
      ready, ended.then(([code]) => { throw Error(`Cache fixture exited before holding a snapshot (${code})`); }),
    ]);
    assert.equal(marker, "snapshot-held");
    const result = await commit();
    child.stdin.end("refill\n");
    const [code] = await ended;
    assert.equal(code, 0);
    return result;
  } finally {
    if (!child.stdin.writableEnded) child.stdin.end("discard\n");
    await Promise.allSettled([ended]);
    lines.close();
  }
}
