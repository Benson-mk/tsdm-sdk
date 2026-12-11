import assert from "node:assert/strict";

const variants = ["", "_real"].flatMap(type => ["big", "middle", "small"].map(size => `${type}_avatar_${size}.jpg`));
const avatarPath = (uid, variant) => `/data/avatar/000/00/00/0${uid}${variant}`;

export async function exerciseStockMemberAvatar({ panel, access, state, requests, observer, mode }) {
  const observe = () => state("observe-native-avatar");
  const writes = () => requests().flatMap(row => row.avatarReset ? [row.avatarReset] : []);
  async function asset(path, status) {
    const response = await observer.request(path, { headers: { Accept: "image/*" } });
    assert.equal(response.status, status, path);
    if (status === 200) assert.match(response.headers["content-type"], /^image\//i);
    return { path, status: response.status };
  }
  async function images(uid, status) {
    return Promise.all(variants.map(variant => asset(avatarPath(uid, variant), status)));
  }
  async function page() {
    const answer = await panel.readNativeAdminMemberRestriction(access, "2");
    assert.equal(answer.kind, "native-admin-member-restriction");
    return answer;
  }
  async function avatar(uid, expected) {
    const answer = await panel.readNativeAdminMemberAvatar(access, String(uid));
    assert.equal(answer.kind, "native-admin-member-avatar", JSON.stringify({ answer, requests: requests().slice(-9) }));
    assert.equal(answer.state, expected);
    assert.equal(answer.memberId, String(uid));
    assert.equal(new URL(answer.url).pathname, expected === "default" ? "/data/avatar/noavatar.svg" : avatarPath(uid, "_avatar_middle.jpg"));
    return answer;
  }
  async function refused(review, intent, kind, approved = true, code) {
    const before = observe(), prior = writes().length;
    const result = await panel.changeNativeAdminMemberRestriction(review, intent, approved);
    assert.equal(result.kind, kind, JSON.stringify(result));
    if (code) assert.equal(result.code, code);
    assert.equal(writes().length, prior);
    assert.deepEqual(observe(), before);
  }

  const before = observe();
  assert.equal(before.mode, Number(mode));
  assert.equal(before.standalone, true);
  assert.deepEqual(before.members, [{ uid: 2, avatarstatus: 1 }, { uid: 3, avatarstatus: 1 }]);
  for (const uid of [2, 3]) {
    assert.equal(Object.keys(before.files[uid]).length, variants.length);
    for (const hash of Object.values(before.files[uid])) assert.match(hash, /^[a-f0-9]{64}$/);
  }
  const servedBefore = [...await images(2, 200), ...await images(3, 200)];
  const first = await page();
  assert.equal(first.ban, "");
  const selected = await avatar(2, "custom");
  const unrelated = await avatar(3, "custom");
  const intent = { ban: "", reason: "Disposable native avatar reset", avatarReset: selected };
  await refused(first, intent, "not-confirmed", false);
  await refused(first, { ...intent, avatarReset: {...selected} }, "invalid-input");
  await refused(first, { ...intent, avatarReset: unrelated }, "invalid-input");

  // Simulate another authorized member replacing the approved asset with its default before dispatch.
  state("toggle-native-avatar-middle", "missing");
  try { await refused(first, intent, "stale"); } finally { state("toggle-native-avatar-middle", "restore"); }
  await refused(await page(), intent, "invalid-input");

  const review = await page();
  const approvedAvatar = await avatar(2, "custom");
  const restriction = mode === "1" ? { ban: "post", days: 1, acknowledgeReplyCommentDeletion: true } : { ban: "" };
  const outcome = await panel.changeNativeAdminMemberRestriction(review, { ...intent, ...restriction, avatarReset: approvedAvatar }, true);
  assert.equal(outcome.kind, "native-admin-restriction-observed", JSON.stringify({ outcome, requests: requests().slice(-15) }));
  assert.equal(outcome.changed, true);
  assert.equal(outcome.page.ban, restriction.ban);
  assert.equal(outcome.avatar?.state, "default");
  assert.equal(outcome.avatar?.memberId, "2");
  assert.deepEqual(writes(), [{ uid: "2", username: "labmember", ban: restriction.ban,
    clear: [["clear[avatar]", "avatar"]] }]);
  assert.equal(outcome.page.history.filter(row => row.operatorId === "1" && row.reason === intent.reason).length, 1);
  const after = observe();
  assert.deepEqual(after.members, [{ uid: 2, avatarstatus: 0 }, before.members[1]]);
  assert.ok(Object.values(after.files[2]).every(value => value === null));
  assert.deepEqual(after.files[3], before.files[3]);
  const servedAfter = [...await images(2, 404), ...await images(3, 200), await asset("/data/avatar/noavatar.svg", 200)];
  const confirmedDefault = await avatar(2, "default");
  await refused(await page(), { ...intent, ...restriction, avatarReset: confirmedDefault }, "refused", true, "avatar_already_default");
  await refused(review, { ...intent, ...restriction, avatarReset: approvedAvatar }, "invalid-input");
  return { before, after, servedBefore, servedAfter, outcome: { ban: outcome.page.ban, avatar: outcome.avatar }, staleAndDuplicateDeclined: true };
}
