import assert from "node:assert/strict";

export async function exerciseStockMemberCreditSet({ panel, access, state, requests, dropNextResponse }) {
  assert.equal(typeof panel.readNativeAdminCredits, "function", "The installed SDK must read the native credit editor");
  assert.equal(typeof panel.setNativeAdminCredits, "function", "The installed SDK must submit the native credit editor");
  state("seed-native-credit-set");
  const observe = () => state("observe-native-credit-set");
  const original = observe();
  const creditPosts = () => requests().filter(row => row.creditSet);
  const memberId = "2";
  const creditTypes = [{ id: "1", title: "Fixture Coins", unit: "coins" }, { id: "2", title: "Fixture Stars", unit: "stars" }];
  const observedPage = (coins, stars) => ({ kind: "native-admin-credits", memberId, username: "labmember", creditTypes, balances: { 1: coins, 2: stars } });
  assert.deepEqual(original.balances[1], { uid: 2, extcredits1: 46, extcredits2: -5, extcredits3: 23 });
  assert.deepEqual(original.balances[2], { uid: 3, extcredits1: 61, extcredits2: 8, extcredits3: 31 });
  assert.deepEqual(original.notices, []);
  function expectStored(coins, stars) {
    const after = observe();
    assert.deepEqual(after, { ...original, balances: [original.balances[0],
      { uid: 2, extcredits1: coins, extcredits2: stars, extcredits3: 23 }, original.balances[2]] });
    return after;
  }
  function expectRead(result, coins, stars) {
    assert.deepEqual(result, observedPage(coins, stars), JSON.stringify({ result, routes: requests().slice(-9) }));
  }
  function expectPost(row, amount, lostResponse = false) {
    assert.equal(row.method, "POST");
    assert.equal(row.status, 200);
    assert.equal(Boolean(row.lostResponse), lostResponse);
    assert.deepEqual(row.creditSet, { uid: memberId, fields: ["anchor", "creditsubmit", "extcreditsnew[1]", "formhash", "reason", "reasonnotify", "scrolltop"],
      changed: [["extcreditsnew[1]", String(amount)]], notify: "0" });
  }

  const lookupStart = requests().length;
  let page = await panel.readNativeAdminCredits(access, { username: "labmember" });
  expectRead(page, 46, -5);
  assert.deepEqual(requests().slice(lookupStart).map(row => [row.method, row.creditTarget]), [
    ["GET", { username: "labmember" }], ["GET", { uid: memberId }],
  ]);
  expectRead(await panel.readNativeAdminCredits(access, memberId), 46, -5);

  const intent = { balances: { 1: -12 }, notify: false };
  const beforeDecline = requests().length;
  const declined = await panel.setNativeAdminCredits(page, intent, false);
  const copied = await panel.setNativeAdminCredits({ ...page }, intent, true);
  assert.equal(declined.kind, "not-confirmed");
  assert.equal(copied.kind, "invalid-input");
  assert.equal(requests().length, beforeDecline);
  const noop = await panel.setNativeAdminCredits(page, { balances: { 1: 46 } }, true);
  assert.equal(noop.kind, "native-credits-verified");
  assert.deepEqual(noop.changed, []);
  assert.notEqual(noop.page, page);
  expectRead(noop.page, 46, -5);
  assert.equal(creditPosts().length, 0);
  expectStored(46, -5);

  state("drift-native-credit-set");
  const drift = await panel.setNativeAdminCredits(noop.page, intent, true);
  assert.equal(drift.kind, "stale");
  assert.equal(creditPosts().length, 0);
  const afterDrift = expectStored(46, -6);

  page = await panel.readNativeAdminCredits(access, { memberId });
  expectRead(page, 46, -6);
  const approvedStart = requests().length;
  const approved = await panel.setNativeAdminCredits(page, intent, true);
  assert.equal(approved.kind, "native-credits-verified", JSON.stringify({ approved, routes: requests().slice(approvedStart) }));
  assert.deepEqual(approved.changed, ["1"]);
  expectRead(approved.page, -12, -6);
  assert.deepEqual(requests().slice(approvedStart).filter(row => row.creditTarget).map(row => row.method), ["GET", "POST", "GET"]);
  assert.equal(creditPosts().length, 1);
  expectPost(creditPosts()[0], -12);
  const afterApproved = expectStored(-12, -6);

  dropNextResponse();
  const lostIntent = { balances: { 1: 9 }, notify: false };
  const lost = await panel.setNativeAdminCredits(approved.page, lostIntent, true);
  assert.deepEqual(lost, { kind: "uncertain", operation: "native-credit-set" });
  assert.equal(creditPosts().length, 2);
  expectPost(creditPosts()[1], 9, true);
  const beforeReuse = requests().length;
  const repeated = await panel.setNativeAdminCredits(approved.page, lostIntent, true);
  assert.equal(repeated.kind, "invalid-input");
  assert.equal(requests().length, beforeReuse);
  expectRead(await panel.readNativeAdminCredits(access, memberId), 9, -6);
  const afterLost = expectStored(9, -6);

  return { original, declined: declined.kind, copied: copied.kind, noop: noop.changed, drift: drift.kind,
    afterDrift, approved: approved.kind, afterApproved, lost: lost.kind, repeated: repeated.kind, afterLost,
    creditPosts: creditPosts().length };
}

export async function exerciseStockMemberCreditNotice({ panel, access, state, requests, watchers }) {
  state("seed-native-credit-set");
  const before = state("observe-native-credit-notice");
  assert.deepEqual(before.notices, []);
  const priorPolls = await Promise.all(watchers.map(watcher => watcher.poll()));
  const uid = "2";
  const amount = 52;
  const reason = "Fixture reviewed credit adjustment";
  const intent = { balances: { 1: amount }, notify: true, reason };
  const page = await panel.readNativeAdminCredits(access, uid);
  assert.equal(page.kind, "native-admin-credits");
  assert.equal(page.memberId, uid);
  assert.deepEqual(page.balances, { 1: 46, 2: -5 });

  const initialRequests = requests().length;
  assert.equal((await panel.setNativeAdminCredits(page, intent, false)).kind, "not-confirmed");
  assert.equal(requests().length, initialRequests);
  const unchanged = await panel.setNativeAdminCredits(page, { ...intent, balances: { 1: 46 } }, true);
  assert.equal(unchanged.kind, "native-credits-verified");
  assert.deepEqual(unchanged.changed, []);
  const posts = () => requests().filter(row => row.creditSet);
  assert.deepEqual(posts(), []);
  assert.deepEqual(state("observe-native-credit-notice"), before);

  const approvedStart = requests().length;
  const result = await panel.setNativeAdminCredits(unchanged.page, intent, true);
  assert.equal(result.kind, "native-credits-verified", JSON.stringify({ result, routes: requests().slice(approvedStart) }));
  assert.equal(result.page.memberId, uid);
  assert.deepEqual(result.page.balances, { 1: amount, 2: -5 });
  assert.deepEqual(result.changed, ["1"]);
  assert.deepEqual(requests().slice(approvedStart).filter(row => row.creditTarget).map(row => row.method), ["GET", "POST", "GET"]);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].status, 200);
  assert.deepEqual(posts()[0].creditSet, {
    uid, fields: ["anchor", "creditsubmit", "extcreditsnew[1]", "formhash", "reason", "reasonnotify", "scrolltop"],
    changed: [["extcreditsnew[1]", String(amount)]], notify: "1", reason,
  });
  const attemptedRequests = requests().length;
  assert.equal((await panel.setNativeAdminCredits(unchanged.page, intent, true)).kind, "invalid-input");
  assert.equal(requests().length, attemptedRequests);

  const after = state("observe-native-credit-notice");
  assert.deepEqual(after.balances, before.balances.map(row => row.uid === 2 ? { ...row, extcredits1: amount } : row));
  assert.deepEqual(after.prompts, before.prompts.map(row => row.uid === 2 ? { ...row, newprompt: row.newprompt + 2 } : row));
  assert.deepEqual(after.notices.map(row => row.from_idtype).sort(), ["changecredits", "changeusergroup"]);
  const noticeIds = after.notices.map(row => String(row.id));
  assert.equal(new Set(noticeIds).size, 2);
  for (const { id, note, from_idtype, ...meta } of after.notices) {
    assert.match(String(id), /^[1-9]\d*$/);
    assert.deepEqual(meta, { uid: 2, new: 1, type: "system", authorid: 0, from_num: 1 });
    if (from_idtype === "changecredits") {
      assert.ok(note.includes(`Fixture Coins => ${amount}`));
      assert.ok(note.includes(reason));
    } else {
      assert.match(note, /Your user group has been upgraded/);
    }
  }
  const subsequentPolls = await Promise.all(watchers.map(watcher => watcher.poll()));
  const visible = [];
  for (const [index, watcher] of watchers.entries()) {
    const prior = priorPolls[index];
    const subsequent = subsequentPolls[index];
    assert.equal(prior.accountCoverage, "exhausted");
    assert.equal(subsequent.accountCoverage, "exhausted");
    const expectedIds = prior.rows.map(row => row.id);
    if (index === 0) expectedIds.push(...noticeIds);
    assert.deepEqual(subsequent.rows.map(row => row.id).sort(), expectedIds.sort());
    assert.equal(subsequent.forumUnreadCount, expectedIds.length);
    if (index === 0) {
      for (const stored of after.notices) {
        const notice = subsequent.rows.find(row => row.id === String(stored.id));
        assert.equal(notice.type, "system");
        const content = JSON.stringify(notice.body);
        if (stored.from_idtype === "changecredits") {
          assert.ok(content.includes(`Fixture Coins => ${amount}`));
          assert.ok(content.includes(reason));
        } else {
          assert.match(content, /Your user group has been upgraded/);
        }
      }
    }
    const prompt = after.prompts.find(row => row.uid === index + 2);
    await watcher.checkHeader(prompt.newprompt, prompt.newpm);
    visible.push({ uid: prompt.uid, noticeIds: expectedIds, headerUnread: prompt.newprompt, headerUnreadPM: prompt.newpm });
  }
  assert.deepEqual(state("observe-native-credit-notice"), after);
  return { before, after, visible, approved: result.kind, creditPosts: posts().length };
}
