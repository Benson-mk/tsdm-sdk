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

export function deleteRaceLab(base, compose, project) {
  const database = ["compose", "-f", base, "-f", compose, "-p", project, "exec", "-T", "database", "sh", "-eu", "-c",
    'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb --protocol=SOCKET -u root --database="$MARIADB_DATABASE" --batch --skip-column-names --raw --unbuffered "$@"', 'delnotice-fixture'];

  async function waitForEdge(select, signal) {
    const deadline = Date.now() + 10000;
    do {
      signal?.throwIfAborted();
      const { stdout } = await exec("docker", [...database, "-e", waitQuery], { timeout: 5000, signal });
      const edges = stdout.trim().split("\n").filter(Boolean).map(line => {
        const [requester, blocker, lockTable, index, record] = line.split("\t");
        const table = lockTable.match(/\.`([^`]+)`$/)?.[1];
        return { requester, blocker, table, index, record };
      });
      const match = edges.find(select);
      if (match) return match;
      await delay(120, undefined, { signal });
    } while (Date.now() < deadline);
    throw Error("No matching InnoDB lock edge appeared");
  }

  async function withHeldRecord(select, exercise) {
    const holder = spawn("docker", database, { stdio: ["pipe", "pipe", "inherit"] });
    const ended = once(holder, "close");
    holder.stdin.on("error", () => {});
    const lines = createInterface({ input: holder.stdout });
    const requests = [];
    const launch = start => {
      const request = start();
      request.catch(() => {});
      requests.push(request);
      return request;
    };
    const release = async ({ commit = false } = {}) => {
      if (!holder.stdin.writableEnded) holder.stdin.end(commit ? "COMMIT;\n" : "ROLLBACK;\n");
      const [code] = await ended;
      assert.equal(code, 0, "The fixture lock connection must close its transaction cleanly");
    };
    try {
      const held = once(lines, "line", { signal: AbortSignal.timeout(8000) });
      holder.stdin.write(`START TRANSACTION;\n${select};\n`);
      const [holderId] = await Promise.race([
        held, ended.then(([code]) => { throw Error(`Fixture lock connection ended before reporting its ID (${code})`); }),
      ]);
      assert.match(holderId, /^[1-9]\d*$/);
      return await exercise({ holderId, launch, release });
    } finally {
      try {
        await release();
      } finally {
        await Promise.allSettled(requests);
        lines.close();
      }
    }
  }

  return {
    withHeldRecord,
    waitForEdge,
    async disconnect(connectionId) {
      assert.match(connectionId, /^[1-9]\d*$/);
      await exec("docker", [...database, "-e", `KILL CONNECTION ${connectionId}`], { timeout: 5000 });
    },
    async deadlocks() {
      const { stdout } = await exec("docker", [...database, "-e", "SHOW GLOBAL STATUS LIKE 'Innodb_deadlocks'"], { timeout: 5000 });
      const match = stdout.trim().match(/^Innodb_deadlocks\t(\d+)$/i);
      assert.ok(match, "MariaDB must expose its deadlock counter");
      return Number(match[1]);
    },
    overlap(noticeId, first, second) {
      assert.match(noticeId, /^[1-9]\d*$/);
      return withHeldRecord(`SELECT CONNECTION_ID() FROM pre_home_notification WHERE id = ${noticeId} FOR UPDATE`, async ({ holderId, launch, release }) => {
        const firstRequest = launch(first);
        const firstEdge = await waitForEdge(edge => edge.blocker === holderId && edge.table === "pre_home_notification");
        const secondRequest = launch(second);
        const secondEdge = await waitForEdge(edge => edge.requester !== firstEdge.requester &&
          (edge.blocker === holderId || edge.blocker === firstEdge.requester));
        await release();
        return { edges: [firstEdge, secondEdge], results: await Promise.all([firstRequest, secondRequest]) };
      });
    },
    whileMemberHeld(request, observe) {
      return withHeldRecord("SELECT CONNECTION_ID() FROM pre_common_member WHERE uid = 1 FOR UPDATE", async ({ launch }) => {
        const response = await Promise.race([
          launch(request),
          delay(6000, undefined, { ref: false }).then(() => { throw Error("Gate-disabled deletion waited on the member lock"); }),
        ]);
        return { response, snapshot: observe() };
      });
    },
  };
}
