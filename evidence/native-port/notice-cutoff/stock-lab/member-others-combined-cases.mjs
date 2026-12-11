import assert from "node:assert/strict";

const cases = {
  post: { ban: "post", days: 1, code: 4, notice: "banspeak", group: 4, status: 0 },
  indefinite: { ban: "post", days: 0, code: 4, notice: "banspeak", group: 4, status: 0 },
  visit: { ban: "visit", days: 1, code: 5, notice: "banvisit", group: 5, status: 0 },
  switch: { ban: "visit", days: 7, code: 5, notice: "banvisit", group: 5, status: 0, prior: "post", retained: true },
  extended: { ban: "post", days: 7, code: 4, notice: "banspeak", group: 4, status: 0, retained: true },
  status: { ban: "status", code: 6, notice: "banstatus", group: 10, status: -1 },
  lift: { ban: "", code: 10, group: 10, status: 0, prior: "post", reassign: true },
  "lift-zero": { ban: "", code: 10, group: 10, status: 0, prior: "post", reassign: true, retainsMain: true },
  "lift-unknown": { ban: "", prior: "post", reassign: true, refused: true },
};

export async function exerciseCombinedOthers({ panel, access, state, requests, alter, scenario }) {
  const expected = cases[scenario];
  assert.ok(expected, `Invalid combined replay case ${scenario}`);
  const reason = `Disposable combined form ${scenario}`;
  const intent = { ban: expected.ban, reason,
    ...(expected.days !== undefined ? { days: expected.days, acknowledgeReplyCommentDeletion: true } : {}),
    ...(expected.notice ? { acknowledgeRestrictionNoticeRemoval: true } : {}),
    ...(expected.reassign ? { acknowledgeGroupReassignment: true } : {}),
    ...(expected.retained ? { acknowledgeRetainedExpiryTerms: true } : {}),
  };
  state("seed-native-combined", scenario);
  const observe = () => ({
    restriction: state("observe-native-combined"),
    others: state("observe-ban-others"),
    inbox: state("observe"),
  });
  const prepare = (choice = intent) => panel.prepareNativeAdminOthersCleanup(access, "2", choice);
  const before = observe();
  const assertUnchanged = () => {
    assert.equal(requests().filter(row => row.othersCleanup).length, 0);
    assert.deepEqual(observe(), before);
  };

  for (const flag of Object.keys(intent).filter(key => key.startsWith("acknowledge"))) {
    const incomplete = { ...intent };
    delete incomplete[flag];
    const outcome = await prepare(incomplete);
    if (flag === "acknowledgeRetainedExpiryTerms") {
      assert.deepEqual(outcome, { kind: "refused", code: "conflicting_expiry" });
    } else assert.equal(outcome.kind, "invalid-input");
    assertUnchanged();
  }
  if (expected.refused) {
    assert.deepEqual(await prepare(), { kind: "refused", code: "unverified_restoration_group" });
    assertUnchanged();
    return { scenario, before, after: observe(), result: { kind: "refused", code: "unverified_restoration_group" } };
  }
  if (scenario === "indefinite") {
    state("set-native-combined-expiry");
    try {
      assert.deepEqual(await prepare(), { kind: "refused", code: "conflicting_expiry" });
    } finally {
      state("clear-native-combined-expiry");
    }
    assertUnchanged();
  }

  const reviewed = await prepare();
  assert.equal(reviewed.kind, "native-admin-others-cleanup", JSON.stringify({ reviewed, requests: requests().slice(-9) }));
  assert.equal(reviewed.memberId, "2");
  assert.equal(reviewed.username, "labmember");
  assert.equal(reviewed.reason, reason);
  assert.equal(reviewed.cleanupLabel, "Miscellaneous");
  assert.equal(reviewed.recordsNormalStatus, expected.ban === "");
  assert.equal(reviewed.restriction.current, expected.prior ?? "");
  assert.equal(reviewed.restriction.requested, expected.ban);
  assert.equal(reviewed.restriction.days, expected.days ?? 0);
  assert.equal(reviewed.restriction.removesReplyComments, expected.days !== undefined);
  assert.equal(reviewed.restriction.reassignsGroup, Boolean(expected.reassign));
  assert.equal(reviewed.restriction.discardsRestrictionNotice, Boolean(expected.notice));
  assert.equal(reviewed.restriction.retainsExpiryTerms, Boolean(expected.retained || expected.retainsMain));
  assert.equal(expected.days || expected.retainsMain ? typeof reviewed.restriction.mainExpiresOn : reviewed.restriction.mainExpiresOn,
    expected.days || expected.retainsMain ? "string" : null);
  if (expected.reassign) assert.equal(reviewed.restriction.creditGroupId, "10");

  const atDecline = requests().length;
  assert.equal((await panel.applyNativeAdminOthersCleanup(reviewed, false)).kind, "not-confirmed");
  assert.equal((await panel.applyNativeAdminOthersCleanup({ ...reviewed }, true)).kind, "invalid-input");
  assert.equal(requests().length, atDecline);
  assertUnchanged();

  state("downgrade-ban-others-operator");
  try {
    assert.equal((await panel.applyNativeAdminOthersCleanup(reviewed, true)).kind, "refused");
    assertUnchanged();
  } finally {
    state("restore-ban-others-operator");
  }

  const stale = await prepare();
  assert.equal(stale.kind, "native-admin-others-cleanup");
  alter("combined-target-changed");
  try {
    assert.equal((await panel.applyNativeAdminOthersCleanup(stale, true)).kind, "stale");
  } finally {
    alter(undefined);
  }
  assertUnchanged();

  const staleGroup = await prepare();
  assert.equal(staleGroup.kind, "native-admin-others-cleanup");
  alter("combined-expiry-changed");
  try {
    assert.equal((await panel.applyNativeAdminOthersCleanup(staleGroup, true)).kind, "stale");
  } finally {
    alter(undefined);
  }
  assertUnchanged();

  const prepared = await prepare();
  const lostResponse = process.env.TSDM_NATIVE_ACP_COMBINED_LOST === "1";
  if (lostResponse) alter("lost-write-response");
  let result;
  try {
    result = await panel.applyNativeAdminOthersCleanup(prepared, true);
  } finally {
    alter(undefined);
  }
  if (lostResponse) {
    assert.deepEqual(result, { kind: "uncertain", operation: "native-member-others-cleanup" });
  } else {
    assert.equal(result.kind, "native-admin-others-submitted", JSON.stringify({ result, requests: requests().slice(-11) }));
    assert.equal(result.memberId, "2");
    assert.equal(result.historyEntry.reason, reason);
    assert.equal(result.historyEntry.operatorId, "1");
    assert.deepEqual(result.restriction, { ban: expected.ban, mainExpiresOn: prepared.restriction.mainExpiresOn });
  }
  const writes = requests().flatMap(row => row.othersCleanup ? [row.othersCleanup] : []);
  assert.deepEqual(writes, [{ uid: "2", username: "labmember", ban: expected.ban,
    days: String(expected.days ?? 0), clear: [["clear[others]", "others"]] }]);
  const after = observe();
  const { member, termExpiry, history, historyTime, comments, noticeEvents } = after.restriction;
  const expectedMain = expected.days ? historyTime + expected.days * 86400 : expected.retainsMain ? before.restriction.termExpiry : null;
  const expectedAggregate = expected.retained || expected.retainsMain ? before.restriction.member.groupexpiry : expectedMain ?? 0;
  assert.deepEqual(member, { uid: 2, groupid: expected.group, status: expected.status,
    adminid: expected.days !== undefined ? -1 : 0, groupexpiry: expectedAggregate });
  assert.equal(termExpiry, expectedMain);
  if (scenario === "switch") assert.equal(after.restriction.extExpiry["4"], before.restriction.extExpiry["4"]);
  if (scenario === "extended") assert.equal(after.restriction.extExpiry["3"], before.restriction.extExpiry["3"]);
  if (scenario === "lift") assert.equal(before.restriction.restoreGroup, 2);
  assert.deepEqual(history, [...before.restriction.history, { action: expected.code, operatorid: 1, reason }]);
  assert.deepEqual(comments, expected.days !== undefined
    ? before.restriction.comments.filter(row => row.authorid !== 2 || row.rpid === 0)
    : before.restriction.comments);
  if (expected.notice) {
    assert.deepEqual(noticeEvents.map(row => [row.step, row.origin]), [["insert", expected.notice], ["delete", expected.notice]]);
    assert.equal(noticeEvents[0].noticeid, noticeEvents[1].noticeid);
  } else assert.deepEqual(noticeEvents, []);

  for (const [name, otherId] of [["clicks"], ["promotions"], ["visitors", "vuid"], ["follows", "followuid"],
    ["friends", "fuid"], ["requests", "fuid"]]) {
    assert.deepEqual(after.others[name], before.others[name].filter(row => row.uid !== 2 && row[otherId] !== 2));
  }
  assert.deepEqual(after.others.feeds, before.others.feeds.filter(row => row.uid !== 2 && (row.idtype !== "uid" || row.sourceid !== 2)));
  assert.deepEqual(after.inbox.notices, before.inbox.notices.filter(row => row.uid !== 2 && row.authorid !== 2));
  for (const key of ["pending", "archive"]) {
    assert.deepEqual(after.inbox[key], before.inbox[key].filter(row => row.uid !== 2 && row.fromuid !== 2));
  }
  assert.deepEqual(after.inbox.prompts, before.inbox.prompts.map(row => row.uid === 2 && expected.notice
    ? { ...row, newprompt: row.newprompt + 1 } : row));
  assert.equal(after.inbox.notices.filter(row => row.uid === 2 && row.new === 1).length, 0);
  const atRepeat = requests().length;
  assert.equal((await panel.applyNativeAdminOthersCleanup(prepared, true)).kind, "invalid-input");
  assert.equal(requests().length, atRepeat);
  return { scenario, preview: prepared, result, before, after };
}
