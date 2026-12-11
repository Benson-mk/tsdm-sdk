import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createSpaceClient } from "tsdm-sdk";

const inbox = "/home.php?mod=spacecp&ac=poke";
const policy = "native-quiet-required";
const primary = "PRIMARY";
const memberTable = "pre_common_member";
const noticeTable = "pre_home_notification";

const withoutPending = (view, sender) => view.pending.filter(row => row.uid !== 1 || (sender !== 0 && row.fromuid !== sender));
const ignored = (view, sender) => ({ ...view, pending: withoutPending(view, sender),
  notices: view.notices.filter(row => !(row.uid === 1 && row.type === "poke" && row.authorid === sender)) });
const cleared = view => ({ ...view,
  notices: view.notices.map(row => row.uid === 1 && row.new ? { ...row, new: 0, from_num: 0 } : row),
  prompts: view.prompts.map(row => row.uid === 1 ? { ...row, newprompt: 0 } : row),
  maps: view.maps.filter(row => row.uid !== 1),
});

// Failures: the inbox and notice deletes split, Ignore crosses account/type
// scope, the member wait is absent, or either order changes acknowledgment.
export async function exercisePokeIgnore({ origin, sessions, checkHeader, lab, noticeClient, guardEnabled, state }) {
  const checks = [], failures = [], requests = [], parity = [], races = [];
  let rollback;
  let appAttempts = 0;
  const observe = () => state("observe");
  const sdk = new Map([...sessions].map(([uid, jar]) => [uid, createSpaceClient({
    origin, mode: "native", session: () => `stock-poke-ignore-${uid}`, transport: {
      async request(url, options) {
        const target = new URL(url);
        if (target.origin !== origin || target.pathname !== "/home.php" || target.searchParams.get("ac") !== "poke" ||
            [...target.searchParams.keys()].some(key => /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key))) {
          appAttempts++;
          throw Error("Unexpected route in the App-free Poke Ignore replay");
        }
        assert.equal(options.fresh, true);
        if (options.method === "POST") {
          assert.equal(options.effect, true);
          assert.equal(target.searchParams.get("op"), "ignore");
          const fields = new URLSearchParams(options.body);
          assert.equal(fields.get("ignoresubmit"), "true");
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
        }
        const response = await jar.request(url, options);
        requests.push({ member: uid, method: options.method, path: target.pathname + target.search, status: response.status });
        return { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none" };
      },
    },
  })]));
  const actor = sdk.get("1");
  const acker = noticeClient("1");
  const submit = form => actor.submit(form, { deliberate: true });
  const ack = proof => acker.acknowledgeAllUnreadNotices(proof);
  async function prepare(sender) {
    const action = sender ? "ignore-greeting" : "ignore-all-greetings";
    const command = sender ? { action, memberId: String(sender) } : { action };
    const form = await actor.prepare({ accountId: "1", command, source: origin + inbox });
    assert.equal(form.kind, "prepared", JSON.stringify(form));
    assert.equal(form.targetId, sender ? String(sender) : null);
    assert.equal((await actor.submit(form, { deliberate: false })).kind, "invalid");
    return form;
  }
  async function poll(viewer = acker) {
    const proof = await viewer.pollUnreadNotices({ since: 0, coverage: "account", policy });
    assert.equal(proof.route, "native-quiet");
    assert.equal(proof.accountCoverage, "exhausted");
    return proof;
  }
  async function readback(view) {
    for (const [uid, client] of sdk) {
      const page = await client.read(origin + inbox);
      assert.equal(page.kind, "page");
      assert.equal(page.view, "greetings");
      assert.equal(page.owner?.id, uid);
      assert.deepEqual(page.entries.map(row => row.id).sort(), view.pending.filter(row => String(row.uid) === uid).map(row => String(row.fromuid)).sort());
      const unread = await poll(uid === "1" ? acker : noticeClient(uid));
      const expected = view.notices.filter(row => String(row.uid) === uid && row.new === 1).map(row => row.id).sort();
      assert.equal(unread.forumUnreadCount, expected.length);
      assert.deepEqual(unread.rows.map(row => row.id).sort(), expected);
      await checkHeader(sessions.get(uid), view.prompts.find(row => String(row.uid) === uid).newprompt);
    }
  }
  async function check(name, run) {
    try {
      await run();
      checks.push(name);
    } catch (error) {
      failures.push({ name, message: error.message });
    }
  }
  const postCount = () => requests.filter(row => row.method === "POST").length;

  state("enable-pm");
  for (const sender of [2, 0]) {
    await check(sender ? "Ignore one preserves scoped stock effects" : "Ignore All keeps named-author notices", async () => {
      state("seed");
      const before = observe();
      const form = await prepare(sender);
      assert.deepEqual(observe(), before);
      const posts = postCount();
      const result = await submit(form);
      assert.equal(result.kind, "confirmed");
      assert.equal(result.action, sender ? "ignore-greeting" : "ignore-all-greetings");
      assert.equal((await submit(form)).kind, "stale");
      assert.equal(postCount(), posts + 1);
      const after = observe();
      assert.deepEqual(after, ignored(before, sender));
      await readback(after);
      parity.push({ sender, before, after });
    });
  }

  const failureCheck = guardEnabled ? "Notice delete failure rolls back the native inbox change"
    : "Gate off commits the inbox delete before a notice failure";
  await check(failureCheck, async () => {
    state("seed");
    const form = await prepare(2);
    const before = observe();
    await checkHeader(sessions.get("1"), 3);
    state("fail-notice-delete");
    try {
      const posts = postCount();
      const result = await submit(form);
      assert.deepEqual(result, { kind: "uncertain" });
      assert.equal(postCount(), posts + 1);
      assert.equal(requests.filter(row => row.method === "POST").at(-1).status, 503);
      assert.equal((await submit(form)).kind, "stale");
      const after = observe();
      rollback = { before, after, result };
      const expected = guardEnabled ? before : { ...before, pending: withoutPending(before, 2) };
      assert.deepEqual(after, expected, "Pending state must roll back with the failed notice delete");
      await readback(after);
    } finally {
      state("restore-notice-delete");
    }
  });

  if (!guardEnabled) {
    await check("Gate off retains stock writes while the member row is held", async () => {
      state("seed");
      const form = await prepare(2);
      const before = observe();
      assert.deepEqual(await ack(await poll()), { kind: "not-dispatched" });
      await lab.withHeldRecord("SELECT CONNECTION_ID() FROM pre_common_member WHERE uid = 1 FOR UPDATE", async ({ launch }) => {
        const result = await Promise.race([launch(() => submit(form)), delay(3000, null, { ref: false })]);
        assert.equal(result?.kind, "confirmed");
        assert.deepEqual(observe(), ignored(before, 2));
      });
    });
  } else {
    for (const [order, ignoreFirst, exact] of [["Ignore first at cutoff", true, true],
      ["Acknowledgment first at cutoff", false, true], ["Acknowledgment first with older history", false, false]]) {
      await check(order, async () => {
        const { target } = state("seed");
        assert.match(target, /^[1-9]\d*$/);
        const form = await prepare(2);
        const proof = await poll();
        assert.equal(proof.rows.length, 3);
        if (exact) state("at-cutoff", target, String(proof.nextSince));
        const before = observe();
        assert.equal(before.notices.find(row => row.id === target).dateline === proof.nextSince, exact);
        const initialDeadlocks = await lab.deadlocks();
        const overlap = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${noticeTable} WHERE id = ${target} FOR UPDATE`,
          async ({ holderId, launch, release }) => {
            const ignore = () => submit(form);
            const acknowledge = () => ack(proof);
            const first = launch(ignoreFirst ? ignore : acknowledge);
            const firstEdge = await lab.waitForEdge(edge => edge.blocker === holderId && edge.table === noticeTable);
            const second = launch(ignoreFirst ? acknowledge : ignore);
            const secondEdge = await lab.waitForEdge(edge => edge.requester !== firstEdge.requester &&
              (edge.blocker === firstEdge.requester || edge.blocker === holderId));
            const held = observe();
            await release();
            const [a, b] = await Promise.all([first, second]);
            return { firstEdge, secondEdge, held, result: ignoreFirst ? a : b, acknowledgment: ignoreFirst ? b : a };
          });
        const after = observe();
        const deadlocks = (await lab.deadlocks()) - initialDeadlocks;
        races.push({ order, cutoff: proof.nextSince, target, before, after, deadlocks, ...overlap });
        assert.equal(overlap.secondEdge.blocker, overlap.firstEdge.requester);
        assert.deepEqual([overlap.secondEdge.table, overlap.secondEdge.index, overlap.secondEdge.record], [memberTable, primary, "1"]);
        assert.equal(deadlocks, 0);
        assert.deepEqual(overlap.held, before, "Pending and notice deletions stay invisible until commit");
        assert.equal(overlap.result.kind, "confirmed");
        assert.deepEqual(overlap.acknowledgment, { kind: ignoreFirst || !exact ? "cleared" : "newer-unread" });
        const expected = ignoreFirst ? cleared(ignored(before, 2)) : ignored(exact ? before : cleared(before), 2);
        assert.deepEqual(after, expected);
        await readback(after);
      });
    }
  }
  return { checks, failures, appAttempts, requests, parity, races, rollback };
}
