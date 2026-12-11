import assert from "node:assert/strict";

export async function exerciseStockMemberGroups({ panel, access, state, requests }) {
  const memberId = "2";
  const posts = () => requests().filter(request => request.groupEdit);
  const observe = () => state("observe-native-group-edit");
  assert.equal(typeof panel.readNativeAdminGroup, "function");
  assert.equal(typeof panel.changeNativeAdminGroup, "function");
  const dates = state("seed-native-group-edit");
  const original = observe();
  const withRole = () => panel.readNativeAdminGroup(access, { username: "labmember" }, { includeFixedRoles: true });
  let page = await withRole();
  assert.equal(page.kind, "native-admin-group", JSON.stringify({ page, routes: requests().slice(-9) }));
  assert.equal(page.memberId, memberId);
  assert.equal(page.groupId, "10");
  assert.equal(page.groupChoices.find(choice => choice.id === "72")?.fixedAdminId, 3);
  assert.ok(page.extendedChoices.some(choice => choice.id === "73"));
  const outcomes = [];

  async function change(intent) {
    const sent = posts().length;
    const result = await panel.changeNativeAdminGroup(page, intent, true);
    const after = observe();
    assert.equal(result.kind, "native-group-verified", JSON.stringify({ result, after, routes: requests().slice(-14) }));
    assert.equal(result.changed, true);
    assert.ok(posts().length === sent + 1);
    const write = posts().at(-1).groupEdit;
    assert.equal(write.uid, memberId);
    assert.equal(write.group, intent.groupId);
    assert.equal(write.expiryDate, intent.expiry?.date ?? "");
    assert.deepEqual(write.extendedSet, intent.extendedGroups.map(group => group.groupId));
    assert.equal(after.target.groupid, Number(intent.groupId));
    assert.deepEqual(after.target.extgroupids, write.extendedSet.join("\t"));
    assert.deepEqual(after.unrelated, original.unrelated);
    outcomes.push({ intent, after, result: { kind: result.kind, current: result.page.groupId, expiry: result.page.expiry } });
    page = result.page;
  }

  const timed = { groupId: "72", expiry: { date: dates.main, groupId: "10", adminId: 0 },
    extendedGroups: [{ groupId: "73", expiresOn: dates.extension }], reason: "Disposable native group reassignment", notify: true };
  assert.equal((await panel.changeNativeAdminGroup(page, timed, false)).kind, "not-confirmed");
  assert.equal((await panel.changeNativeAdminGroup({ ...page }, timed, true)).kind, "invalid-input");
  const withoutRole = await panel.readNativeAdminGroup(access, memberId);
  assert.equal(withoutRole.kind, "native-admin-group");
  assert.equal((await panel.changeNativeAdminGroup(withoutRole, timed, true)).kind, "invalid-input");
  const expired = { ...timed, expiry: { ...timed.expiry, date: dates.past } };
  assert.equal((await panel.changeNativeAdminGroup(page, expired, true)).kind, "stale");
  assert.deepEqual(observe(), original);
  assert.equal(posts().length, 0);

  page = await withRole();
  await change(timed);
  const timedReadback = observe();
  assert.equal(timedReadback.target.adminid, 3);
  assert.deepEqual(timedReadback.terms, {
    main: { time: dates.mainTime, adminid: "0", groupid: "10" },
    ext: { "72": dates.mainTime, "73": dates.extensionTime },
  });
  assert.equal(timedReadback.target.groupexpiry, dates.extensionTime);
  assert.equal(timedReadback.notices.length, 1);
  assert.equal(timedReadback.notices[0].from_idtype, "changeusergroup");
  assert.equal(page.adminId, 3);
  assert.deepEqual(page.expiry, timed.expiry);
  assert.deepEqual(page.extendedGroups, timed.extendedGroups);

  await change({ groupId: "71", relatedAdminId: 0, expiry: null, extendedGroups: [{ groupId: "73" }],
    reason: "Disposable clear timed group" });
  const cleared = observe();
  assert.equal(cleared.target.adminid, -1);
  assert.equal(cleared.target.groupexpiry, 0);
  assert.deepEqual(cleared.terms, []);
  assert.deepEqual(cleared.notices, timedReadback.notices);
  assert.equal(page.adminId, null);
  assert.equal(page.expiry, null);

  const reset = { groupId: "10", expiry: null, extendedGroups: [] };
  await change(reset);
  const beforeNoop = posts().length;
  assert.equal((await panel.changeNativeAdminGroup(page, reset, true)).changed, false);
  assert.equal(posts().length, beforeNoop);
  assert.equal(observe().target.adminid, 0);
  return { dates, original, outcomes };
}
