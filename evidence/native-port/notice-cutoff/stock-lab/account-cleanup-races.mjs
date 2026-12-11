import assert from "node:assert/strict";

const memberTable = "pre_common_member";
const noticeTable = "pre_home_notification";
const observe = state => state("observe");
const markRead = snapshot => ({ ...snapshot,
  notices: snapshot.notices.map(row => row.uid === 1 && row.new === 1 ? { ...row, new: 0, from_num: 0 } : row),
  prompts: snapshot.prompts.map(row => row.uid === 1 ? { ...row, newprompt: 0 } : row),
  maps: snapshot.maps.filter(row => row.uid !== 1),
});

// Failures: the shared delete bypasses survivor locks, misses an owner that
// appears while waiting, applies a partial notice delete, or changes the
// independent badges and PM state. Confirm at the stock ACP and SDK boundaries.
export async function exerciseCleanupOverlap({ scenario, lab, state, run, acker, prepareBan, prepareDeletion,
  confirmMemberAbsent, requireSuccess, readAll, expected, subjects }) {
  const deletion = scenario.startsWith("deletion-");
  const kind = deletion ? "deletion" : "ban";
  const { target } = state("seed-reply", "unread");
  assert.match(target, /^[1-9]\d*$/);
  const cleanup = await (deletion ? prepareDeletion : prepareBan)();
  const polling = () => acker.pollUnreadNotices({ since: 0, coverage: "account", policy: "native-quiet-required" });
  let overlap, before, stateExpected;
  const initialDeadlocks = await lab.deadlocks();
  if (scenario.endsWith("-first")) {
    const proof = await polling();
    assert.equal(proof.accountCoverage, "exhausted");
    assert.ok(proof.rows.some(row => row.id === target));
    state("at-cutoff", target, String(proof.nextSince));
    before = observe(state);
    assert.equal(before.notices.find(row => row.id === target)?.dateline, proof.nextSince);
    const ack = () => acker.acknowledgeAllUnreadNotices(proof);
    const cleanupFirst = scenario.endsWith("cleanup-first");
    const result = await lab.overlap(target, cleanupFirst ? cleanup : ack, cleanupFirst ? ack : cleanup);
    const [first, second] = result.results;
    overlap = { edges: result.edges, acknowledgment: cleanupFirst ? second : first, cleanupStatus: (cleanupFirst ? first : second).status };
    assert.deepEqual(result.edges[1], { requester: result.edges[1].requester, blocker: result.edges[0].requester,
      table: memberTable, index: "PRIMARY", record: "1" }, "Both stock ACP routes must coordinate with the surviving recipient");
    assert.deepEqual(overlap.acknowledgment, { kind: cleanupFirst ? "cleared" : "newer-unread" });
    requireSuccess(cleanupFirst ? first : second, kind);
    stateExpected = cleanupFirst ? markRead(before) : before;
  } else if (scenario === "ban-owner-expands") {
    const beforeDiscovery = observe(state);
    assert.ok(beforeDiscovery.notices.every(row => row.uid !== 3 || row.authorid !== 2));
    overlap = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${memberTable} WHERE uid = 1 FOR UPDATE`, async held => {
      const dispatched = held.launch(cleanup);
      const firstEdge = await Promise.race([
        lab.waitForEdge(edge => edge.blocker === held.holderId && edge.table === memberTable),
        dispatched.then(() => { throw Error("Cleanup bypassed its initially discovered owner"); }),
      ]);
      state("publish-newly-affected-recipient");
      before = observe(state);
      assert.equal(before.notices.filter(row => row.uid === 3 && row.authorid === 2).length, 1);
      return lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${memberTable} WHERE uid = 3 FOR UPDATE`, async expanded => {
        await held.release();
        const expandedEdge = await Promise.race([
          lab.waitForEdge(edge => edge.blocker === expanded.holderId && edge.table === memberTable),
          dispatched.then(() => { throw Error("Cleanup bypassed the newly affected recipient"); }),
        ]);
        assert.deepEqual(observe(state), before);
        await expanded.release();
        const response = await dispatched;
        requireSuccess(response, kind);
        return { firstEdge, expandedEdge, cleanupStatus: response.status };
      });
    });
    stateExpected = before;
  } else if (scenario === "deletion-two-subjects") {
    before = observe(state);
    requireSuccess(await cleanup(), kind);
    stateExpected = before;
  } else if (scenario === "ban-owner-orphaned") {
    state("seed-orphan-notices");
    before = observe(state);
    assert.deepEqual(before.notices.filter(row => row.authorid === 2 && [0, 77].includes(row.uid)).map(row => row.uid), [0, 77]);
    requireSuccess(await cleanup(), kind);
    stateExpected = before;
  } else if (scenario === "ban-blocks-publisher") {
    before = observe(state);
    const query = state("prepare-lifecycle-barrier");
    const barrier = "pre_fixture_notice_lifecycle_barrier";
    try {
      overlap = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${barrier} WHERE id = 1 FOR UPDATE`, async held => {
        const dispatched = held.launch(cleanup);
        const deleting = await lab.waitForEdge(edge => edge.blocker === held.holderId && edge.table === barrier);
        const writer = held.launch(() => run("publish-newly-affected-recipient"));
        const inserting = await Promise.race([
          lab.waitForEdge(edge => edge.blocker === deleting.requester && edge.table === noticeTable, AbortSignal.timeout(10000)),
          writer.then(() => { throw Error("A new matching recipient published before cleanup committed"); }),
        ]);
        assert.deepEqual(observe(state), before);
        await held.release();
        const [response] = await Promise.all([dispatched, writer]);
        requireSuccess(response, kind);
        return { deleting, inserting, cleanupStatus: response.status, query };
      });
    } finally {
      state("restore-lifecycle-barrier");
    }
    const published = observe(state);
    const fresh = published.notices.find(row => row.uid === 3 && row.authorid === 2);
    assert.ok(fresh?.new);
    assert.deepEqual(published.notices.filter(row => row.id !== fresh.id), expected(before));
    assert.deepEqual(published.prompts, before.prompts.map(row => row.uid === 3 ? { ...row, newprompt: row.newprompt + 1 } : row));
    assert.deepEqual(published.maps.filter(row => row.uid !== 3), before.maps.filter(row => row.uid !== 3));
    assert.equal(published.maps.find(row => row.uid === 3).data, 'a:2:{s:6:"system";i:1;s:4:"post";i:1;}');
    // The writer ran after cleanup, so the new row remains visible.
    const deadlocks = (await lab.deadlocks()) - initialDeadlocks;
    assert.equal(deadlocks, 0);
    return { scenario, deadlocks, before, after: published, overlap, reads: await readAll(published) };
  } else if (scenario.endsWith("-failure")) {
    before = observe(state);
    state("fail-lifecycle-delete");
    try {
      const response = await cleanup();
      assert.equal(response.status, 503);
      const afterFailure = observe(state);
      assert.deepEqual(afterFailure, before);
      const failedReads = await readAll(afterFailure);
      overlap = { failureStatus: response.status, afterFailure, failedReads };
    } finally {
      state("restore-lifecycle-delete");
    }
    requireSuccess(await (await (deletion ? prepareDeletion : prepareBan)())(), kind);
    stateExpected = before;
  } else if (scenario === "gate-off") {
    before = observe(state);
    assert.deepEqual(await acker.acknowledgeAllUnreadNotices(await polling()), { kind: "not-dispatched" });
    const result = await lab.whileMemberHeld(cleanup, () => observe(state));
    requireSuccess(result.response, kind);
    assert.deepEqual(result.snapshot.notices, expected(before));
    overlap = { cleanupStatus: result.response.status };
    stateExpected = before;
  } else throw Error(`Unknown cleanup case ${scenario}`);
  if (deletion) await confirmMemberAbsent();
  const after = observe(state);
  assert.deepEqual(after.notices, expected(stateExpected));
  assert.deepEqual(after.prompts, deletion ? stateExpected.prompts.filter(row => !subjects.includes(row.uid)) : stateExpected.prompts);
  assert.deepEqual(after.maps, stateExpected.maps);
  const deadlocks = (await lab.deadlocks()) - initialDeadlocks;
  assert.equal(deadlocks, 0);
  return { scenario, deadlocks, before, after, overlap, reads: await readAll(after) };
}
