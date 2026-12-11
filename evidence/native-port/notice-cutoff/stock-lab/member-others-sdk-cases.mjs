import assert from "node:assert/strict";

export async function exerciseNativeOthersCleanup({ panel, access, state, requests, alter }) {
  const reason = "Disposable SDK miscellaneous cleanup";
  const observe = () => ({ records: state("observe-ban-others"), notices: state("observe") });
  const writes = () => requests().filter(row => row.othersCleanup);
  const prepare = () => panel.prepareNativeAdminOthersCleanup(access, "2", reason);
  const before = observe();
  assert.equal(typeof panel.prepareNativeAdminOthersCleanup, "function", "The installed SDK exposes native Others preparation");
  assert.equal(typeof panel.applyNativeAdminOthersCleanup, "function", "The installed SDK exposes separately approved Others cleanup");

  state("downgrade-ban-others-operator");
  try {
    assert.equal((await prepare()).kind, "refused");
    assert.equal(writes().length, 0);
    assert.deepEqual(observe(), before);
  } finally {
    state("restore-ban-others-operator");
  }

  for (const shape of ["role-unselected", "role-wrong-identity", "others-disabled", "others-preselected", "others-duplicated", "others-unoffered", "target-locked"]) {
    alter(shape);
    try {
      const result = await prepare();
      assert.ok(["refused", "invalid-response"].includes(result.kind), JSON.stringify({ shape, result }));
    } finally {
      alter(undefined);
    }
    assert.equal(writes().length, 0);
    assert.deepEqual(observe(), before);
  }

  const preview = await prepare();
  assert.equal(preview.kind, "native-admin-others-cleanup", JSON.stringify({ preview, requests: requests().slice(-9) }));
  assert.deepEqual(preview, {
    kind: "native-admin-others-cleanup",
    memberId: "2",
    username: "labmember",
    reason,
    cleanupLabel: "Miscellaneous",
    recordsNormalStatus: true,
  });
  const requestCount = requests().length;
  assert.equal((await panel.applyNativeAdminOthersCleanup(preview, false)).kind, "not-confirmed");
  assert.equal((await panel.applyNativeAdminOthersCleanup({ ...preview }, true)).kind, "invalid-input");
  assert.equal(requests().length, requestCount);
  assert.deepEqual(observe(), before);

  state("downgrade-ban-others-operator");
  try {
    assert.ok(["refused", "stale"].includes((await panel.applyNativeAdminOthersCleanup(preview, true)).kind));
    assert.equal(writes().length, 0);
    assert.deepEqual(observe(), before);
  } finally {
    state("restore-ban-others-operator");
  }

  const changedTarget = await prepare();
  assert.equal(changedTarget.kind, "native-admin-others-cleanup");
  alter("target-locked");
  try {
    assert.equal((await panel.applyNativeAdminOthersCleanup(changedTarget, true)).kind, "stale");
  } finally {
    alter(undefined);
  }
  assert.equal(writes().length, 0);
  assert.deepEqual(observe(), before);

  const approved = await prepare();
  assert.equal(approved.kind, "native-admin-others-cleanup");
  const loseResponse = process.env.TSDM_NATIVE_ACP_OTHERS_LOST_RESPONSE === "1";
  if (loseResponse) alter("lost-write-response");
  let result;
  try {
    result = await panel.applyNativeAdminOthersCleanup(approved, true);
  } finally {
    alter(undefined);
  }
  if (loseResponse) {
    assert.deepEqual(result, { kind: "uncertain", operation: "native-member-others-cleanup" });
  } else {
    assert.equal(result.kind, "native-admin-others-submitted", JSON.stringify({ result, requests: requests().slice(-10) }));
    assert.equal(result.memberId, "2");
    assert.equal(result.historyEntry.action, "Normal Status");
    assert.equal(result.historyEntry.reason, reason);
    assert.equal(result.historyEntry.operatorId, "1");
  }
  assert.deepEqual(writes().map(row => row.othersCleanup), [{
    uid: "2", username: "labmember", ban: "", clear: [["clear[others]", "others"]],
  }]);

  const afterRequests = requests().length;
  assert.ok(["stale", "invalid-input"].includes((await panel.applyNativeAdminOthersCleanup(approved, true)).kind));
  assert.equal(requests().length, afterRequests);
  return { preview: approved, result, before, after: observe() };
}
