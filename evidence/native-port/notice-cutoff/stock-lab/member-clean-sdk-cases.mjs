import assert from "node:assert/strict";

export async function exerciseNativeMemberDeletion({ client, access, subjects, state, requests, alter }) {
  const memberIds = subjects.map(String);
  const observe = () => ({ notice: state("observe"), members: state("observe-cleanup-members") });
  const before = observe();
  assert.deepEqual(before.members, { main: [1, 2, 3], archive: null, ucenter: [1, 2, 3] });
  const countPosts = () => requests().filter(request => request.method === "POST").length;
  const postsBefore = countPosts();
  assert.equal(typeof client.prepareNativeAdminMemberDeletion, "function", "The installed SDK exposes exact member deletion preparation");
  assert.equal(typeof client.deleteNativeAdminMembers, "function", "The installed SDK exposes separately approved deletion");

  const start = requests().length;
  for (const invalid of [[], ["02"], ["4294967296"], ["2", "2"]]) {
    assert.equal((await client.prepareNativeAdminMemberDeletion(access, invalid)).kind, "invalid-input");
  }
  assert.equal(requests().length, start);
  const operator = await client.prepareNativeAdminMemberDeletion(access, ["1"]);
  assert.equal(operator.kind, "refused");
  assert.equal(countPosts(), postsBefore);
  assert.deepEqual(observe(), before);

  for (const [shape, expectedPosts] of [["different-action", 0], ["disabled-uid", 0], ["wrong-profile", 0], ["wrong-confirmation-uid", 1]]) {
    const beforeCase = countPosts();
    alter(shape);
    try {
      const failed = await client.prepareNativeAdminMemberDeletion(access, memberIds);
      assert.ok(["refused", "invalid-response"].includes(failed.kind), JSON.stringify({ shape, failed }));
    } finally {
      alter(undefined);
    }
    assert.equal(countPosts(), beforeCase + expectedPosts, shape);
    assert.deepEqual(observe(), before, shape);
  }
  const postsBeforeOffer = countPosts();
  const preview = await client.prepareNativeAdminMemberDeletion(access, memberIds);
  assert.equal(preview.kind, "native-admin-member-deletion");
  assert.deepEqual(preview.members.map(member => member.memberId), memberIds);
  assert.equal(preview.ucenter, "required");
  assert.equal(countPosts(), postsBeforeOffer + 1);
  assert.deepEqual(observe(), before, "Preparation leaves notices and accounts unchanged");

  const requestsBeforeReview = requests().length;
  assert.equal((await client.deleteNativeAdminMembers({ ...preview }, { includeUCenter: true }, true)).kind, "invalid-input");
  assert.equal((await client.deleteNativeAdminMembers(preview, { includeUCenter: true }, false)).kind, "not-confirmed");
  assert.equal((await client.deleteNativeAdminMembers(preview, { includeUCenter: false }, true)).kind, "invalid-input");
  assert.equal(requests().length, requestsBeforeReview);
  assert.deepEqual(observe(), before, "Declined or copied plans leave accounts unchanged");

  alter("wrong-confirmation-uid");
  try {
    assert.equal((await client.deleteNativeAdminMembers(preview, { includeUCenter: true }, true)).kind, "stale");
  } finally {
    alter(undefined);
  }
  assert.deepEqual(observe(), before, "A changed fresh confirmation leaves accounts unchanged");
  const retry = await client.prepareNativeAdminMemberDeletion(access, memberIds);
  assert.equal(retry.kind, "native-admin-member-deletion");
  const requestsBeforeSubmit = requests().length;
  const result = await client.deleteNativeAdminMembers(retry, { includeUCenter: true }, true);
  const writes = requests().slice(requestsBeforeSubmit).filter(row => row.method === "POST");
  assert.equal(writes.length, 2, "One fresh confirmation and one final member deletion");
  assert.deepEqual(writes.map(row => row.memberCleanup), [
    { selected: memberIds, confirm: false, includeUCenter: false, includePosts: false },
    { selected: memberIds, confirm: true, includeUCenter: true, includePosts: false },
  ]);
  assert.equal(result.kind, "native-admin-members-deleted", JSON.stringify(result));
  assert.deepEqual(result.memberIds, memberIds);
  assert.deepEqual(observe().members, {
    main: before.members.main.filter(uid => !subjects.includes(uid)),
    archive: before.members.archive?.filter(uid => !subjects.includes(uid)) ?? null,
    ucenter: before.members.ucenter.filter(uid => !subjects.includes(uid)),
  });
  const requestsAfterDelete = requests().length;
  assert.ok(["invalid-input", "stale"].includes((await client.deleteNativeAdminMembers(retry, { includeUCenter: true }, true)).kind));
  assert.equal(requests().length, requestsAfterDelete, "An approved deletion plan is single-use");
  return { before, after: observe(), result };
}
