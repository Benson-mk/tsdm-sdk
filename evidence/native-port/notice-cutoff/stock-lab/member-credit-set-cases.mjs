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
