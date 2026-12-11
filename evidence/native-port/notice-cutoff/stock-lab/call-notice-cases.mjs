import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createTaskMagicClient } from "tsdm-sdk";

const policy = "native-quiet-required";
const callPost = "?mod=magic&action=mybox&infloat=yes&inajax=1";
const memberTable = "pre_common_member";
const noticeTable = "pre_home_notification";

// Failures: the writer bypasses a recipient lock, either order changes the
// cutoff decision, a later recipient's counter error leaves any batch effects,
// or the native route changes the stock recipients, badge map or accounting.
export async function exerciseCallNotice({ origin, author, recipient, secondRecipient, seeds, noticeClient,
  secondNoticeClient, checkHeader, state, observe, lab, guardEnabled }) {
  const [alice, bob, carol] = seeds.friends;
  const uids = seeds.friends.map(friend => String(friend.uid));
  assert.deepEqual(uids, [...uids].sort((a, b) => Number(a) - Number(b)));
  assert.ok(uids.every(uid => /^[1-9]\d*$/.test(uid)));
  const requests = [], checks = [], races = [], failures = [];
  let appAttempts = 0;
  const session = { memberId: String(seeds.actor.uid), continuity: "local-stock-login" };
  const blogId = String(seeds.blogid), magicId = String(seeds.magicid);
  const blogPath = `/home.php?mod=space&uid=${session.memberId}&do=blog&id=${blogId}`;
  const sdk = createTaskMagicClient({ origin, session: () => session, transport: {
    async request(url, options) {
      const target = new URL(url);
      if (target.origin !== origin || target.pathname !== "/home.php" ||
          [...target.searchParams.keys()].some(key => /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key))) {
        appAttempts++;
        throw Error("Unexpected route in the App-free Call replay");
      }
      assert.deepEqual(options.session, session);
      assert.equal(options.fresh, true);
      assert.equal(options.effect, options.method === "POST");
      if (options.method === "POST") {
        assert.equal(target.search, callPost);
        assert.deepEqual(new URLSearchParams(options.body).getAll("fusername[]"), [bob.username, alice.username]);
      }
      const response = await author.request(url, options);
      requests.push({ method: options.method, path: target.pathname + target.search, status: response.status });
      return { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "",
        redirect: response.headers.location ? "opaque" : "none" };
    },
  } });
  const noticeRows = snapshot => snapshot.notifications.filter(row => row.type === "magic");
  const prompt = (snapshot, uid) => snapshot.members.find(member => member.uid === uid).newprompt;
  const prepare = async count => {
    const result = await sdk.prepareBlogCall(blogId);
    assert.deepEqual(result, { kind: "blog-call-form", form: {
      blogId, blogURL: origin + blogPath, magicId, count, name: seeds.magicName,
    } });
    return result.form;
  };
  const call = form => sdk.confirmBlogCall(form, [bob.username, alice.username], true);
  const poll = async (client = noticeClient) => {
    const result = await client.pollUnreadNotices({ since: 0, coverage: "account", policy });
    assert.equal(result.route, "native-quiet");
    assert.equal(result.accountCoverage, "exhausted", `Quiet poll stopped at ${result.stop}`);
    return result;
  };
  const observePm = () => state("pm", ...uids);
  const assertPm = () => assert.deepEqual(observePm(), [7, 6, 5]);
  const assertUse = (result, before, after, clearFirst) => {
    const remaining = before.inventory[0].num - 1;
    assert.equal(result.kind, "used");
    assert.equal(result.blogId, blogId);
    assert.equal(result.magicId, magicId);
    assert.equal(result.remainingCount, remaining);
    assert.deepEqual([...result.recipients].sort((a, b) => Number(a.memberId) - Number(b.memberId)), [alice, bob].map(friend => ({
      memberId: String(friend.uid), username: friend.username,
    })));
    assert.deepEqual(after.inventory, remaining ? [{ ...before.inventory[0], num: remaining }] : []);
    const logShape = logs => logs.map(({ dateline, ...effect }) => effect);
    assert.deepEqual(logShape(after.logs), [...logShape(before.logs), {
      uid: seeds.actor.uid, magicid: seeds.magicid, action: 2, amount: 1, credit: 0, price: 0, targetid: seeds.blogid, idtype: "blogid", targetuid: 0,
    }]);
    const expectedNote = `mentioned you in the blog, <a href="${blogPath.slice(1)}" target="_blank">go check it out</a>`;
    assert.deepEqual(noticeRows(after).map(({ id, dateline, ...item }) => item), [alice, bob].map(friend => ({
      uid: friend.uid, type: "magic", new: 1, authorid: seeds.actor.uid, author: seeds.actor.username, note: expectedNote,
      from_id: 0, from_idtype: "", from_num: 0, category: 3,
    })));
    assert.deepEqual(after.notifications.filter(row => row.type !== "magic"), before.notifications.map(row =>
      clearFirst && row.uid === alice.uid ? { ...row, new: 0, from_num: 0 } : row));
    assert.deepEqual(after.members, before.members.map(row => ({ ...row,
      newprompt: row.uid === alice.uid && clearFirst ? 1 : row.newprompt + Number([alice.uid, bob.uid].includes(row.uid)),
    })));
    assert.deepEqual(after.promptCategories, before.promptCategories.filter(row => !(clearFirst && row.uid === alice.uid)));
    for (const key of ["friends", "catalog", "blogs"]) assert.deepEqual(after[key], before[key]);
    assertPm();
  };
  const check = async (name, exercise) => {
    try {
      await exercise();
      checks.push(name);
    } catch (error) {
      failures.push({ name, message: error.message });
    }
  };
  const replayReadback = async (after, clearFirst) => {
    const [alicePoll, bobPoll] = await Promise.all([poll(), poll(secondNoticeClient)]);
    for (const [result, friend, count] of [[alicePoll, alice, clearFirst ? 1 : 2], [bobPoll, bob, 2]]) {
      assert.equal(result.forumUnreadCount, count);
      const saved = noticeRows(after).find(row => row.uid === friend.uid);
      assert.ok(result.rows.some(row => row.id === String(saved.id) && row.type === "magic" && row.dateline === saved.dateline));
    }
    await checkHeader(recipient, prompt(after, alice.uid), clearFirst ? {} : { system: 1 });
    await checkHeader(secondRecipient, prompt(after, bob.uid), { system: 1 });
  };

  async function failedBatch(atomic) {
    state("seed", ...uids);
    const form = await prepare(observe().inventory[0].num);
    const before = observe();
    const sent = requests.filter(row => row.method === "POST").length;
    state("fail-recipient-update", String(bob.uid));
    try {
      const result = await call(form);
      assert.equal(result.kind, "uncertain");
      assert.equal((await call(form)).kind, "invalid-input");
      const posts = requests.filter(row => row.method === "POST");
      assert.equal(posts.length, sent + 1);
      assert.equal(posts.at(-1).status, 503);
      const after = observe();
      if (atomic) {
        assert.deepEqual(after, before, "No notice, badge, stock debit or log may survive a failed batch");
      } else {
        assert.deepEqual(noticeRows(after).map(row => row.uid), [alice.uid, bob.uid]);
        assert.deepEqual({ ...after, notifications: after.notifications.filter(row => row.type !== "magic") }, before);
      }
      assertPm();
    } finally {
      state("restore", String(bob.uid));
    }
  }

  if (!guardEnabled) {
    await check("Gate off retains stock Call and issues no acknowledgment authority", async () => {
      state("seed", ...uids);
      const form = await prepare(3);
      const before = observe();
      const result = await call(form);
      const after = observe();
      assertUse(result, before, after, false);
      await replayReadback(after, false);
      assert.deepEqual(await noticeClient.acknowledgeAllUnreadNotices(await poll()), { kind: "not-dispatched" });
      assert.equal(requests.filter(row => row.method === "POST").length, 1);
    });
    await check("Gate off takes the legacy insert branch on an injected counter error", () => failedBatch(false));
    return { checks, races, failures, appAttempts, callRequests: requests };
  }

  for (const order of ["Call first", "Acknowledgment first"]) {
    await check(order, async () => {
      const { ids: [backlogId] } = state("seed", ...uids);
      assert.match(backlogId, /^[1-9]\d*$/);
      const form = await prepare(observe().inventory[0].num);
      const before = observe();
      const writerFirst = order === "Call first";
      const heldTable = writerFirst ? memberTable : noticeTable;
      const heldRecord = writerFirst ? String(bob.uid) : backlogId;
      const heldColumn = writerFirst ? "uid" : "id";
      const deadlocksBefore = await lab.deadlocks();
      const result = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${heldTable} WHERE ${heldColumn} = ${heldRecord} FOR UPDATE`,
        async ({ holderId, launch, release }) => {
          // Start early in a real server second. The requests and ticket use
          // the ordinary stock clock. Verify equality from the saved row.
          await delay(1030 - Date.now() % 1000);
          const proof = await poll();
          assert.equal(proof.rows.length, 1);
          assert.equal(proof.rows[0].id, backlogId);
          assert.ok(proof.rows[0].dateline < proof.nextSince);
          const dispatch = () => call(form);
          const acknowledge = () => noticeClient.acknowledgeAllUnreadNotices(proof);
          const first = launch(writerFirst ? dispatch : acknowledge);
          const firstEdge = await lab.waitForEdge(edge => edge.blocker === holderId && edge.table === heldTable);
          const second = launch(writerFirst ? acknowledge : dispatch);
          const secondEdge = await lab.waitForEdge(edge => edge.requester !== firstEdge.requester &&
            (edge.blocker === firstEdge.requester || edge.blocker === holderId));
          const visibleBeforeCommit = observe();
          await release();
          const [a, b] = await Promise.all([first, second]);
          return { cutoff: proof.nextSince, edges: [firstEdge, secondEdge], visibleBeforeCommit,
            use: writerFirst ? a : b, acknowledgment: writerFirst ? b : a };
        });
      const after = observe();
      const { edges, cutoff, use, acknowledgment, visibleBeforeCommit } = result;
      const directDates = noticeRows(after).map(row => row.dateline);
      const deadlocks = (await lab.deadlocks()) - deadlocksBefore;
      races.push({ order, cutoff, directDates, edges: edges.map(({ requester, blocker, ...edge }, index) => ({
        ...edge, waitsBehind: index === 0 || blocker !== edges[0].requester ? "fixture" : "first-request",
      })), deadlocks, acknowledgment: acknowledgment.kind, before, after, visibleBeforeCommit });
      assert.equal(edges[1].blocker, edges[0].requester, "The second request must wait behind the first native request");
      assert.deepEqual([edges[1].table, edges[1].index, edges[1].record], [memberTable, "PRIMARY", String(alice.uid)]);
      assert.equal(deadlocks, 0);
      assert.deepEqual(visibleBeforeCommit, before, "No part of the uncommitted Call batch may be visible");
      assert.deepEqual(directDates, [cutoff, cutoff], "Both Call notices must use the exact signed cutoff second");
      assert.deepEqual(acknowledgment, { kind: writerFirst ? "newer-unread" : "cleared" });
      assertUse(use, before, after, !writerFirst);
      await replayReadback(after, !writerFirst);
    });
  }

  await check("Second-recipient counter failure rolls back the notice batch before stock accounting", () => failedBatch(true));
  return { checks, races, failures, appAttempts, callRequests: requests };
}
