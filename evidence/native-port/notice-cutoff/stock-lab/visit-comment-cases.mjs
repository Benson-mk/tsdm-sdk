import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createTaskMagicClient } from "tsdm-sdk";

const policy = "native-quiet-required";
const post = "?mod=magic&action=mybox&infloat=yes&inajax=1";
const memberTable = "pre_common_member";
const noticeTable = "pre_home_notification";
const message = "I'm here again";
const commentChoice = { method: "comment", message };
const nextSecond = () => delay(1030 - Date.now() % 1000);
const freshNotices = (before, after) => after.notifications.filter(row => !before.notifications.some(old => old.id === row.id));

// Failures: the writer bypasses a member lock, either order changes the
// cutoff decision, a later recipient's counter error leaks notice state,
// or the guarded handler changes stock wall or card accounting effects.
export async function exerciseVisitComment({ origin, jars, seeds, noticeClient, checkHeader, lab, state, observe, guardEnabled }) {
  const { actor, friends: [alice, bob], noFriends: outside, magicid } = seeds;
  assert.ok(alice.uid < bob.uid);
  assert.match(String(bob.uid), /^[1-9]\d*$/);
  const requests = [], browserReads = [], checks = [], races = [], failures = [];
  let rollback;
  let appAttempts = 0;
  const session = { memberId: String(actor.uid), continuity: "local-stock-login" };
  const author = jars.get(actor.uid);
  const sdk = createTaskMagicClient({ origin, session: () => session, transport: {
    async request(url, options) {
      const target = new URL(url);
      if (target.origin !== origin || target.pathname !== "/home.php" ||
          [...target.searchParams.keys()].some(key => /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key))) {
        appAttempts++;
        throw Error("Unexpected route in the App-free Visit replay");
      }
      assert.deepEqual(options.session, session);
      assert.equal(options.fresh, true);
      assert.equal(options.effect, options.method === "POST");
      if (options.method === "POST") {
        assert.equal(target.search, post);
        const body = new URLSearchParams(options.body);
        assert.deepEqual(body.getAll("magicid"), [String(magicid), String(magicid)]);
        assert.deepEqual(body.getAll("operation"), ["use", "use"]);
        assert.equal(body.get("usesubmit"), "yes");
        assert.match(body.get("formhash"), /^[a-f0-9]{8}$/);
        if (body.get("visitway") === "comment") assert.equal(body.get("visitmsg"), message);
      }
      const response = await author.request(url, options);
      requests.push({ method: options.method, path: target.pathname + target.search, status: response.status });
      return { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "",
        redirect: response.headers.location ? "opaque" : "none" };
    },
  } });
  const clients = new Map([alice, bob, outside].map(friend => [friend.uid, noticeClient(friend.uid)]));
  const stock = snapshot => snapshot.inventory.find(row => row.uid === actor.uid)?.num ?? 0;
  const member = (snapshot, uid) => snapshot.members.find(row => row.uid === uid);
  const prepare = async count => {
    const result = await sdk.prepareVisitMagic();
    assert.equal(result.kind, "visit-magic-form");
    assert.equal(result.form.count, count);
    assert.equal(result.form.magicId, String(magicid));
    assert.ok(result.form.messages.some(option => option.value === message));
    return result.form;
  };
  const write = (form, choice = commentChoice) => sdk.confirmVisitMagic(form, choice, true);
  const poll = async (friend = alice) => {
    const result = await clients.get(friend.uid).pollUnreadNotices({ since: 0, coverage: "account", policy });
    assert.equal(result.route, "native-quiet");
    assert.equal(result.accountCoverage, "exhausted");
    return result;
  };
  const ack = proof => clients.get(alice.uid).acknowledgeAllUnreadNotices(proof);
  const check = async (name, exercise) => {
    try {
      await exercise();
      checks.push(name);
    } catch (error) {
      failures.push({ name, message: error.message });
    }
  };

  function assertWall(snapshot, selected) {
    assert.deepEqual(snapshot.comments.map(({ cid, dateline, ...effect }) => effect), selected.map(friend => ({
      uid: friend.uid, id: friend.uid, idtype: "uid", authorid: actor.uid, author: actor.username, message,
    })));
  }
  async function checkWall(snapshot, selected) {
    assertWall(snapshot, selected);
    for (const friend of selected) {
      const row = snapshot.comments.find(comment => comment.uid === friend.uid);
      const path = `/home.php?mod=space&uid=${friend.uid}&do=wall&cid=${row.cid}`;
      const response = await jars.get(friend.uid).request(path);
      browserReads.push({ path, status: response.status });
      assert.equal(response.status, 200);
      assert.match(response.body, new RegExp(`<dd id="comment_${row.cid}"[^>]*>I'm here again</dd>`));
    }
  }
  function assertAccounting(result, before, after, selected, method) {
    assert.equal(result.kind, "used", JSON.stringify(result));
    assert.equal(result.method, method);
    assert.deepEqual([...result.recipients].sort((a, b) => Number(a.memberId) - Number(b.memberId)), selected.map(friend => ({
      memberId: String(friend.uid), username: friend.username,
    })));
    assert.equal(result.remainingCount, stock(before) - 1);
    assert.deepEqual(after.inventory, before.inventory.flatMap(row => row.uid !== actor.uid ? [row] : row.num > 1 ? [{ ...row, num: row.num - 1 }] : []));
    assert.equal(after.logs.length, 1);
    const { dateline, ...log } = after.logs[0];
    assert.deepEqual(log, { uid: actor.uid, magicid, action: 2, amount: 1, credit: 0, price: 0, targetid: actor.uid, idtype: "uid", targetuid: 0 });
    assert.deepEqual(after.catalog, before.catalog);
    return dateline;
  }
  function projections(before, after, selected, ackFirst) {
    const selectedIds = selected.map(friend => friend.uid);
    assert.deepEqual(after.members, before.members.map(old => ({ ...old,
      newprompt: ackFirst && old.uid === alice.uid ? 1 : old.newprompt + Number(selectedIds.includes(old.uid)),
    })));
    assert.deepEqual(after.promptCategories, before.promptCategories.filter(row => !ackFirst || row.uid !== alice.uid));
    assert.deepEqual(after.notifications.filter(row => before.notifications.some(old => old.id === row.id)),
      before.notifications.map(row => ackFirst && row.uid === alice.uid ? { ...row, new: 0, from_num: 0 } : row));
  }
  async function assertComment(result, before, after, selected, ackFirst = false) {
    const dateline = assertAccounting(result, before, after, selected, "comment");
    projections(before, after, selected, ackFirst);
    const rows = freshNotices(before, after);
    assert.deepEqual(rows.map(({ id, ...effect }) => effect), selected.map(friend => ({
      uid: friend.uid, type: "comment", new: 1, authorid: actor.uid, author: actor.username,
      note: `<a href="home.php?mod=space&uid=${actor.uid}">${actor.username}</a> left you a <a href="home.php?mod=space&uid=${friend.uid}&do=wall" target="_blank">message</a> on the wall`,
      dateline, from_id: 0, from_idtype: "", from_num: 0, category: 0,
    })));
    assert.deepEqual(after.comments.map(row => row.dateline), selected.map(() => dateline));
    assert.deepEqual([...after.comments].sort((a, b) => a.cid - b.cid).map(row => String(row.uid)), result.recipients.map(friend => friend.memberId));
    for (const field of ["visitors", "pokes", "friends"]) assert.deepEqual(after[field], before[field]);
    await checkWall(after, selected);
    for (const friend of [alice, bob, outside]) {
      const unread = await poll(friend);
      const expected = after.notifications.filter(row => row.uid === friend.uid && row.new === 1);
      assert.equal(unread.forumUnreadCount, expected.length);
      assert.deepEqual(unread.rows.map(row => row.id).sort(), expected.map(row => String(row.id)).sort());
      await checkHeader(jars.get(friend.uid), member(after, friend.uid).newprompt,
        after.promptCategories.some(row => row.uid === friend.uid) ? { system: 1 } : {});
    }
  }

  state("enable-pm");
  await check("Single-recipient wall parity and final card", async () => {
    state("reset", "single");
    const form = await prepare(1);
    const before = observe();
    const result = await write(form);
    await assertComment(result, before, observe(), [alice]);
    assert.deepEqual(await sdk.prepareVisitMagic(), { kind: "refused", code: "visit-not-owned" });
    if (!guardEnabled) assert.deepEqual(await ack(await poll()), { kind: "not-dispatched" });
  });

  if (guardEnabled) {
    for (const writerFirst of [true, false]) {
      const order = writerFirst ? "Visit first" : "Acknowledgment first";
      await check(order, async () => {
        const { oldId } = state("reset", "pair");
        assert.match(oldId, /^[1-9]\d*$/);
        const form = await prepare(2);
        const before = observe();
        await checkHeader(jars.get(alice.uid), 2, { system: 1 });
        await checkHeader(jars.get(bob.uid), 1, {});
        const table = writerFirst ? memberTable : noticeTable;
        const column = writerFirst ? "uid" : "id";
        const held = writerFirst ? bob.uid : oldId;
        const initialDeadlocks = await lab.deadlocks();
        const outcome = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${table} WHERE ${column} = ${held} FOR UPDATE`,
          async ({ holderId, launch, release }) => {
            await nextSecond();
            const proof = await poll();
            assert.equal(proof.rows.length, 2);
            assert.ok(proof.rows.every(row => row.dateline < proof.nextSince));
            const visit = () => write(form);
            const markSeen = () => ack(proof);
            const first = launch(writerFirst ? visit : markSeen);
            const firstEdge = await lab.waitForEdge(edge => edge.blocker === holderId && edge.table === table);
            const second = launch(writerFirst ? markSeen : visit);
            const secondEdge = await lab.waitForEdge(edge => edge.requester !== firstEdge.requester &&
              (edge.blocker === firstEdge.requester || edge.blocker === holderId));
            const heldSnapshot = observe();
            await release();
            const [a, b] = await Promise.all([first, second]);
            return { cutoff: proof.nextSince, edges: [firstEdge, secondEdge], heldSnapshot,
              writeResult: writerFirst ? a : b, acknowledgment: writerFirst ? b : a };
          });
        const after = observe();
        const { cutoff, edges, heldSnapshot, writeResult, acknowledgment } = outcome;
        const deadlocks = (await lab.deadlocks()) - initialDeadlocks;
        const record = { order, cutoff, firstEdge: edges[0], secondEdge: edges[1], acknowledgment: acknowledgment.kind,
          deadlocks, before, heldSnapshot, after };
        races.push(record);
        assert.equal(edges[1].blocker, edges[0].requester);
        assert.deepEqual([edges[1].table, edges[1].index, edges[1].record], [memberTable, "PRIMARY", String(alice.uid)]);
        assert.equal(deadlocks, 0);
        assertWall(heldSnapshot, [alice, bob]);
        assert.deepEqual(heldSnapshot, { ...before, comments: heldSnapshot.comments }, "Only the wall rows may be independently visible before the notice batch commits");
        assert.deepEqual(freshNotices(before, after).map(row => row.dateline), [cutoff, cutoff]);
        assert.deepEqual(acknowledgment, { kind: writerFirst ? "newer-unread" : "cleared" });
        await assertComment(writeResult, before, after, [alice, bob], !writerFirst);
        if (writerFirst) {
          await nextSecond();
          const later = await poll();
          assert.ok(later.nextSince > cutoff);
          assert.deepEqual(await ack(later), { kind: "cleared" });
          const cleared = observe();
          assert.deepEqual(cleared, { ...after,
            notifications: after.notifications.map(row => row.uid === alice.uid ? { ...row, new: 0, from_num: 0 } : row),
            members: after.members.map(row => row.uid === alice.uid ? { ...row, newprompt: 0 } : row),
            promptCategories: after.promptCategories.filter(row => row.uid !== alice.uid),
          });
          assert.equal((await poll()).forumUnreadCount, 0);
          await checkHeader(jars.get(alice.uid), 0, {});
          record.followup = { cutoff: later.nextSince, acknowledgment: "cleared", cleared };
        }
      });
    }
  }

  await check("Second-recipient counter failure preserves walls and stops card accounting", async () => {
    state("reset", "pair");
    const form = await prepare(2);
    const before = observe();
    await checkHeader(jars.get(alice.uid), 2, { system: 1 });
    await checkHeader(jars.get(bob.uid), 1, {});
    state("fail-second-badge");
    try {
      const postCount = requests.filter(row => row.method === "POST").length;
      const result = await write(form);
      assert.deepEqual(result, { kind: "uncertain", magicId: String(magicid), method: "comment", remainingCount: 2, recipients: null });
      assert.deepEqual(await write(form), { kind: "invalid-input" });
      assert.equal(requests.filter(row => row.method === "POST").length, postCount + 1);
      assert.equal(requests.filter(row => row.method === "POST").at(-1).status, 503);
      const after = observe();
      await checkWall(after, [alice, bob]);
      const notices = freshNotices(before, after);
      rollback = { before, after, result, survivingDirectRows: notices.length };
      assert.equal(notices.length, guardEnabled ? 0 : 2);
      assert.deepEqual({ ...after, notifications: after.notifications.filter(row => !notices.includes(row)), comments: [] }, before);
      await checkHeader(jars.get(alice.uid), 2, { system: 1 });
      await checkHeader(jars.get(bob.uid), 1, {});
    } finally {
      state("restore-badges");
    }
  });

  await check("Plain Visit and Poke preserve their stock behavior", async () => {
    state("reset", "pair");
    const visit = await prepare(2);
    const before = observe();
    const visited = await write(visit, { method: "visit" });
    const afterVisit = observe();
    const dateline = assertAccounting(visited, before, afterVisit, [alice, bob], "visit");
    for (const friend of [alice, bob]) assert.ok(afterVisit.visitors.some(row => row.uid === friend.uid && row.vuid === actor.uid && row.dateline === dateline));
    for (const field of ["members", "notifications", "promptCategories", "comments", "pokes"]) assert.deepEqual(afterVisit[field], before[field]);
    state("reset", "pair");
    const poke = await prepare(2);
    const beforePoke = observe();
    const greeted = await write(poke, { method: "poke", icon: "4" });
    const afterPoke = observe();
    assertAccounting(greeted, beforePoke, afterPoke, [alice, bob], "poke");
    assert.deepEqual(afterPoke.pokes.map(row => [row.uid, row.fromuid, row.iconid]), [[alice.uid, actor.uid, 4], [bob.uid, actor.uid, 4]]);
    assert.deepEqual(freshNotices(beforePoke, afterPoke).map(row => [row.uid, row.type, row.from_id, row.from_num, row.category]),
      [alice, bob].map(friend => [friend.uid, "poke", actor.uid, 1, 2]));
    assert.deepEqual(afterPoke.comments, beforePoke.comments);
    assert.deepEqual(afterPoke.visitors, beforePoke.visitors);
    for (const friend of [alice, bob]) assert.equal(member(afterPoke, friend.uid).newprompt, member(beforePoke, friend.uid).newprompt + 1);
  });

  return { checks, failures, appAttempts, requests, browserReads, races, rollback };
}
