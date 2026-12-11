import assert from "node:assert/strict";

export async function exerciseStockPostComments({ panel, access, state, requests, alter }) {
  const observe = () => state("observe-native-postcomments");
  const writes = () => requests().flatMap(row => row.postCommentDelete ? [row.postCommentDelete] : []);
  async function first(total) {
    const result = await panel.readNativeAdminPostComments(access, "2");
    assert.equal(result.kind, "native-admin-post-comments", JSON.stringify({ result, requests: requests().slice(-9) }));
    assert.equal(result.total, total);
    assert.equal(result.page, 1);
    assert.equal(result.pages, Math.max(Math.ceil(total / 20), 1));
    return result;
  }
  async function next(page) {
    const result = await panel.openNextNativeAdminPostComments(page);
    assert.equal(result.kind, "native-admin-post-comments", JSON.stringify({ result, requests: requests().slice(-9) }));
    assert.equal(result.page, page.page + 1);
    assert.equal(result.total, page.total);
    assert.ok(result.comments.every(row => !page.comments.some(known => known.id === row.id)));
    return result;
  }
  async function refused(page, ids, kind, approved = true) {
    const before = observe(), prior = writes().length;
    const result = await panel.deleteNativeAdminPostComments(page, ids, approved);
    assert.equal(result.kind, kind, JSON.stringify(result));
    assert.equal(writes().length, prior);
    assert.deepEqual(observe(), before);
  }
  const operations = [];
  async function remove(page, ids, lost = false) {
    const before = observe(), prior = writes().length;
    if (lost) alter("lost-delete-response");
    let answer;
    try { answer = await panel.deleteNativeAdminPostComments(page, ids, true); }
    finally { alter(undefined); }
    const after = observe();
    if (lost) assert.deepEqual(answer, { kind: "uncertain", operation: "native-post-comment-delete" });
    else {
      assert.equal(answer.kind, "native-admin-post-comment-delete-observed", JSON.stringify({ answer, requests: requests().slice(-11) }));
      assert.deepEqual(answer.removed, ids);
      assert.equal(answer.page.total, page.total - ids.length);
      assert.equal(answer.page.page, 1);
    }
    assert.equal(writes().length, prior + 1);
    assert.deepEqual(writes().at(-1), { ids, cids: "" });
    assert.deepEqual(after.rows, before.rows.filter(({id}) => !ids.includes(id)));
    assert.deepEqual(after.cache, [{ pid: 84 }]);
    operations.push({ requestedPage: page.page, ids, outcome: answer.kind, before, after });
    return answer.page;
  }

  const seeded = observe();
  assert.equal(seeded.rows.filter(row => row.authorid === 2).length, 43);
  assert.deepEqual(seeded.cache, [{pid: 82}, {pid: 84}]);
  const base = await first(43);
  const second = await next(base);
  const third = await next(second);
  assert.equal(third.comments.length, 3);
  const ids = [...base.comments, ...second.comments, ...third.comments].map(row => row.id).sort();
  assert.deepEqual(ids, seeded.rows.filter(row => row.authorid === 2).map(row => row.id).sort());
  assert.ok([...base.comments, ...second.comments, ...third.comments].every(row => row.username === "labmember" && row.threadId === "80" && row.postId === "82"));
  await refused(second, [second.comments[0].id], "not-confirmed", false);
  await refused(second, [base.comments[0].id], "invalid-input");
  await refused({...second}, [second.comments[0].id], "invalid-input");
  state("drift-native-postcomments");
  await refused(second, [second.comments[0].id], "stale");
  const fresh = await next(await first(44));
  let page = await remove(fresh, fresh.comments.slice(0, 19).map(row => row.id));
  assert.equal(page.total, 25);
  page = await remove(page, page.comments.map(row => row.id));
  assert.equal(page.total, 5);
  await remove(page, page.comments.map(row => row.id), true);
  await refused(page, page.comments.map(row => row.id), "invalid-input");
  const empty = await first(0);
  assert.deepEqual(empty.comments, []);
  assert.deepEqual(observe().rows, seeded.rows.filter(row => row.authorid !== 2));
  return { operations, empty, final: observe() };
}
