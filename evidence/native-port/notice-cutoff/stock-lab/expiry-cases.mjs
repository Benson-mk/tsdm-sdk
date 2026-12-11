import assert from "node:assert/strict";

const policy = "native-quiet-required";
const noticeTable = "pre_home_notification";
const memberTable = "pre_common_member";
const completed = { completed: true, optimizeStatements: 1 };
const keep = (snapshot, include) => ({ ...snapshot,
  notices: snapshot.notices.filter(include), archive: snapshot.archive.slice(1),
});
const markRead = snapshot => ({ ...snapshot,
  notices: snapshot.notices.map(row => row.uid === 1 && row.new === 1 ? { ...row, new: 0, from_num: 0 } : row),
  prompts: snapshot.prompts.map(row => row.uid === 1 ? { ...row, newprompt: 0 } : row),
  maps: snapshot.maps.filter(row => row.uid !== 1),
});
const keepRecent = row => !["Old read", "Other old unread"].includes(row.note);

// Failures: the job changes a badge or pending greeting, uses an inclusive
// age boundary, skips later recipient batches, deletes a refreshed group,
// starts its writes outside the member lock, or partially expires one member.
export async function exerciseExpiry({ sessions, checkHeader, lab, noticeClient, guardEnabled, run, state }) {
  const checks = [], failures = [], races = [];
  let boundaries, rollback, gateOff;
  const actor = noticeClient("1");
  const poll = viewer => viewer.pollUnreadNotices({ since: 0, coverage: "account", policy });
  const observe = () => state("observe");
  const expire = () => run("run");
  const ack = proof => actor.acknowledgeAllUnreadNotices(proof);
  async function check(name, runCase) {
    try {
      await runCase();
      checks.push(name);
    } catch (error) {
      failures.push({ name, message: error.message });
    }
  }
  async function readback(snapshot) {
    const observations = [];
    for (const [member, jar] of sessions) {
      const uid = Number(member);
      const expected = snapshot.notices.filter(row => row.uid === uid && row.new === 1);
      const result = await poll(noticeClient(member));
      assert.equal(result.route, "native-quiet");
      assert.equal(result.accountCoverage, "exhausted");
      assert.equal(result.forumUnreadCount, expected.length);
      assert.deepEqual(result.rows.map(row => [row.id, row.dateline]).sort(), expected.map(row => [row.id, row.dateline]).sort());
      const badge = snapshot.prompts.find(row => row.uid === uid).newprompt;
      await checkHeader(jar, badge);
      observations.push({ member, unreadIds: result.rows.map(row => row.id), badge });
    }
    return observations;
  }
  async function overlap(id, first, second) {
    assert.match(id, /^[1-9]\d*$/);
    const deadlocks = await lab.deadlocks();
    const observed = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${noticeTable} WHERE id = ${id} FOR UPDATE`, async ({ holderId, launch, release }) => {
      const initial = launch(first);
      const firstEdge = await Promise.race([
        lab.waitForEdge(edge => edge.blocker === holderId && edge.table === noticeTable, AbortSignal.timeout(10000)),
        initial.then(() => { throw Error("First operation completed without waiting for the fixture notice row"); }),
      ]);
      const following = launch(second);
      const watcher = new AbortController();
      let secondObservation;
      try {
        secondObservation = await Promise.race([
          lab.waitForEdge(edge => edge.requester !== firstEdge.requester && (edge.blocker === firstEdge.requester || edge.blocker === holderId), watcher.signal)
            .then(edge => ({ edge })),
          following.then(result => ({ finishedEarly: result })),
        ]);
      } finally {
        watcher.abort();
      }
      const held = observe();
      await release();
      const results = await Promise.allSettled([initial, following]);
      return { results, firstEdge, secondObservation, held };
    });
    return { ...observed, deadlocks: (await lab.deadlocks()) - deadlocks };
  }
  function assertOverlap(before, race, held = before) {
    const { edge } = race.secondObservation;
    assert.ok(edge, "The second native operation must wait on the current recipient's member lock");
    assert.deepEqual(edge, { requester: edge.requester, blocker: race.firstEdge.requester, table: memberTable, index: "PRIMARY", record: "1" });
    assert.equal(race.deadlocks, 0);
    assert.deepEqual(race.held, held);
  }

  await check("Strict stock expiry boundaries and unchanged projections", async () => {
    const { before, after, clock, optimizeStatements } = await run("boundary");
    assert.equal(optimizeStatements, 1);
    assert.deepEqual(after, keep(before, row => row.new === 2 || row.dateline >= clock - (row.new === 1 ? 30 : 2) * 86400));
    assert.deepEqual(after.notices.map(row => row.note), ["Read at cutoff", "Read inside cutoff", "Unread at cutoff", "Unread inside cutoff", "Other unread at cutoff", "Other flag"]);
    assert.deepEqual(before.archive.map(row => row.note), ["Archive -1", "Archive 0", "Archive 1"]);
    boundaries = { clock, beforeCounts: { notices: before.notices.length, archive: before.archive.length }, after,
      observations: await readback(after), optimizeStatements };
  });

  if (!guardEnabled) {
    await check("Gate off preserves stock behavior with no signed authority or member wait", async () => {
      const before = state("seed-overlap");
      assert.deepEqual(await ack(await poll(actor)), { kind: "not-dispatched" });
      gateOff = await lab.whileMemberHeld(expire, observe);
      assert.deepEqual(gateOff.response, completed);
      assert.deepEqual(gateOff.snapshot, keep(before, keepRecent));
      await readback(gateOff.snapshot);
    });
  } else {
    for (const expiryFirst of [true, false]) {
      const name = expiryFirst ? "Expiry then acknowledgment retains the old newly read row" : "Acknowledgment then expiry removes the newly read row";
      await check(name, async () => {
        const before = state("seed-overlap");
        const proof = await poll(actor);
        assert.equal(proof.rows.length, 2);
        assert.ok(before.notices.every(row => row.dateline < proof.nextSince));
        const acknowledge = () => ack(proof);
        const id = before.notices.find(row => row.note === (expiryFirst ? "Old read" : "Transition candidate")).id;
        const race = await overlap(id, expiryFirst ? expire : acknowledge, expiryFirst ? acknowledge : expire);
        const after = observe();
        const record = { name, id, proofCutoff: proof.nextSince, before, after, ...race };
        races.push(record);
        assertOverlap(before, race);
        const cleared = { kind: "cleared" };
        const expected = expiryFirst ? [completed, cleared] : [cleared, completed];
        assert.deepEqual(race.results, expected.map(value => ({ status: "fulfilled", value })));
        const afterAck = markRead(before);
        assert.deepEqual(after, keep(afterAck, row => keepRecent(row) && (expiryFirst || row.note !== "Transition candidate")));
        record.observations = await readback(after);
      });
    }
    for (const expiryFirst of [false, true]) {
      const name = expiryFirst ? "Expiry before grouped writer creates a new group" : "Grouped writer before expiry preserves the refreshed ID";
      await check(name, async () => {
        const before = state("seed-refresh");
        const [target, other] = before.notices;
        const refresh = () => run("refresh");
        const race = await overlap(target.id, expiryFirst ? expire : refresh, expiryFirst ? refresh : expire);
        const after = observe();
        const record = { name, id: target.id, before, after, ...race };
        races.push(record);
        assertOverlap(before, race);
        const refreshed = { refreshed: true };
        assert.deepEqual(race.results, (expiryFirst ? [completed, refreshed] : [refreshed, completed]).map(value => ({ status: "fulfilled", value })));
        const row = after.notices.find(row => row.uid === 1);
        assert.ok(row.dateline > target.dateline + 30*86400);
        assert.equal(row.new, 1);
        assert.equal(row.from_num, expiryFirst ? 1 : 4);
        assert.equal(row.id === target.id, !expiryFirst);
        const expected = keep(before, item => item.uid !== 1);
        if (expiryFirst) {
          expected.prompts = before.prompts.map(item => item.uid === 1 ? { ...item, newprompt: 4 } : item);
          expected.maps = before.maps.map(item => item.uid === 1 ? { ...item, data: 'a:2:{s:6:"system";i:3;s:4:"post";i:1;}' } : item);
        }
        assert.deepEqual({ ...after, notices: after.notices.filter(item => item.uid !== 1) }, { ...expected, notices: [other] });
        record.observations = await readback(after);
      });
    }
    await check("A recipient failure rolls back that recipient and permits the next run to finish", async () => {
      const before = state("seed-failure");
      state("inject-failure");
      try {
        const response = await expire();
        const after = observe();
        rollback = { before, after, response };
        assert.deepEqual(response, { completed: false, optimizeStatements: 0 });
        assert.deepEqual(after, { ...before, notices: before.notices.filter(row => row.uid === 2) });
        await readback(after);
      } finally {
        state("restore");
      }
      assert.deepEqual(await expire(), completed);
      const retried = observe();
      assert.deepEqual(retried, keep(before, () => false));
      rollback.retried = retried;
      rollback.observations = await readback(retried);
    });
  }
  return { checks, failures, boundaries, races, rollback, gateOff };
}
