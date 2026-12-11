import assert from "node:assert/strict";

export async function exerciseStockMemberRestrictions({ panel, access, state, requests, alter }) {
  const writes = () => requests().flatMap(row => row.restrictionChange ? [row.restrictionChange] : []);
  const observe = () => state("observe-native-restriction");
  const results = [];
  async function read(target = "2") {
    const page = await panel.readNativeAdminMemberRestriction(access, target);
    assert.equal(page.kind, "native-admin-member-restriction", JSON.stringify({ page, requests: requests().slice(-9) }));
    assert.equal(page.memberId, "2");
    assert.equal(page.username, "labmember");
    return page;
  }
  async function noWrite(page, intent, kind, code, approved = true) {
    const before = observe(), prior = writes().length;
    const result = await panel.changeNativeAdminMemberRestriction(page, intent, approved);
    assert.equal(result.kind, kind, JSON.stringify(result));
    if (code) assert.equal(result.code, code);
    if (kind === "native-admin-restriction-observed") assert.equal(result.changed, false);
    assert.equal(writes().length, prior);
    assert.deepEqual(observe(), before);
  }
  async function change(page, intent, expected) {
    const before = observe(), prior = writes().length;
    const result = await panel.changeNativeAdminMemberRestriction(page, intent, true);
    const after = observe();
    if (expected.lost) {
      assert.deepEqual(result, { kind: "uncertain", operation: "native-restriction-change" });
    } else {
      assert.equal(result.kind, "native-admin-restriction-observed", JSON.stringify({ result, before, after, requests: requests().slice(-13) }));
      assert.equal(result.changed, true);
      assert.equal(result.page.memberId, "2");
      assert.equal(result.page.ban, intent.ban);
      if ("days" in intent) assert.equal(result.expiryDate, page.durations.find(value => value.days === intent.days).expectedDate);
      else assert.equal(result.expiryDate, expected.retainMain ? page.groupTerms.mainExpiresOn : null);
    }
    assert.equal(writes().length, prior + 1);
    assert.deepEqual(writes().at(-1), { uid: "2", username: "labmember", ban: intent.ban, days: String(intent.days ?? 0), clear: [] });
    const main = intent.days ? after.historyTime + intent.days * 86400 : expected.retainMain ? before.termExpiry : null;
    const aggregate = expected.retainEarlier || expected.retainMain ? before.member.groupexpiry : main ?? 0;
    assert.deepEqual(after.member, { uid: 2, groupid: expected.group, status: expected.status ?? 0,
      adminid: "days" in intent ? -1 : 0, groupexpiry: aggregate });
    assert.equal(after.termExpiry, main);
    assert.deepEqual(after.history, [...before.history, { operatorid: 1, action: expected.action, reason: intent.reason }]);
    assert.deepEqual(after.comments, "days" in intent ? before.comments.filter(row => row.authorid !== 2 || row.rpid === 0) : before.comments);
    if (expected.retainEarlier) assert.equal(Object.values(after.extExpiry).includes(aggregate), true);
    if (expected.reassign) assert.equal(before.restoreGroup, 2);
    assert.deepEqual(after.unrelated, before.unrelated);
    results.push({ intent, result, after });
    return result.page;
  }
  const lock = { ban: "status", reason: "Disposable native lock" };
  const noRestriction = { ban: "", reason: "Disposable native unlock" };
  const posting = { ban: "post", days: 1, reason: "Disposable timed posting", acknowledgeReplyCommentDeletion: true };
  const visit = { ban: "visit", days: 7, reason: "Disposable timed access", acknowledgeReplyCommentDeletion: true };
  const lift = { ...noRestriction, acknowledgeGroupReassignment: true };
  const indefinite = { ...posting, days: 0, reason: "Disposable indefinite posting" };
  let page = await read({ username: "labmember" });
  assert.equal(page.ban, "");
  assert.equal(page.groupTerms.groupId, "10");
  await noWrite(page, noRestriction, "native-admin-restriction-observed");
  page = await read({ memberId: "2" });
  await noWrite(page, lock, "not-confirmed", undefined, false);
  await noWrite({ ...page }, lock, "invalid-input");
  page = await change(page, lock, { group: 10, status: -1, action: 6 });
  page = await change(page, noRestriction, { group: 10, action: 10 });
  state("seed-native-restriction-comments");
  const { acknowledgeReplyCommentDeletion, ...missingCommentApproval } = posting;
  await noWrite(page, missingCommentApproval, "invalid-input");
  page = await change(page, posting, { group: 4, action: 4 });
  await noWrite(page, noRestriction, "invalid-input");
  page = await change(page, lift, { group: 10, action: 10 });
  state("seed-native-restriction-comments");
  page = await change(page, { ...visit, days: 1 }, { group: 5, action: 5 });
  page = await change(page, lift, { group: 10, action: 10 });
  page = await change(page, indefinite, { group: 4, action: 4 });
  await change(page, lift, { group: 10, action: 10 });

  state("seed-native-restriction-terms", "switch");
  page = await read();
  assert.equal(page.ban, "post");
  await noWrite(page, visit, "refused", "conflicting_expiry");
  page = await read();
  await noWrite(page, { ...indefinite, acknowledgeRetainedExpiryTerms: true }, "refused", "conflicting_expiry");
  page = await read();
  const retain = { ...visit, acknowledgeRetainedExpiryTerms: true };
  alter("expired-group-view");
  try { await noWrite(page, retain, "stale"); } finally { alter(undefined); }
  await change(await read(), retain, { group: 5, action: 5, retainEarlier: true });

  state("seed-native-restriction-terms", "extended");
  page = await read();
  assert.deepEqual(Object.keys(page.groupTerms.extendedDates), ["3"]);
  await noWrite(page, posting, "refused", "conflicting_expiry");
  await change(await read(), { ...posting, days: 7, acknowledgeRetainedExpiryTerms: true }, { group: 4, action: 4, retainEarlier: true });

  state("seed-native-restriction-terms", "lift");
  page = await read();
  assert.deepEqual(page.groupTerms.creditGroupIds, ["10"]);
  assert.equal(page.groupTerms.restorationGroupId, "2");
  await change(page, lift, { group: 10, action: 10, reassign: true });
  state("seed-native-restriction-terms", "lift-zero");
  page = await read();
  assert.equal(page.groupTerms.restorationGroupId, "0");
  await change(page, lift, { group: 10, action: 10, retainMain: true });
  state("seed-native-restriction-terms", "lift-unknown");
  await noWrite(await read(), lift, "refused", "unverified_restoration_group");
  state("seed-native-restriction-terms", "clear");
  page = await read();
  alter("lost-write-response");
  try { await change(page, lock, { group: 10, status: -1, action: 6, lost: true }); } finally { alter(undefined); }
  await noWrite(page, lock, "invalid-input");
  assert.equal((await read()).ban, "status");
  return { results, refusedUnsafeTransitions: true, retryAfterLostResponseRejected: true };
}
