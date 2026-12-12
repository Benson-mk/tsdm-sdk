import assert from "node:assert/strict";

const cutoff = "2020-01-01";
const inheritedSearch = { action: "prune", detail: "1", users: "labmember", searchsubmit: "1", perpage: "50", fromumanage: "1" };

export function stockAuthoredPostsRequest(address, request) {
  assert.equal(address.origin, "https://forum.test");
  assert.ok(["/home.php", "/admin.php", "/index.php"].includes(address.pathname));
  const parsed = new URLSearchParams(address.search);
  const embedded = parsed.get("platform")?.split("?")[1];
  if (embedded) for (const [key, value] of new URLSearchParams(embedded)) {
    assert.equal(parsed.has(key), false);
    parsed.set(key, value);
  }
  parsed.delete("app");
  parsed.delete("platform");
  const action = parsed.get("action");
  if (action === null || action === "logout") return undefined;
  assert.equal(address.pathname, "/admin.php");
  if (action === "members") {
    assert.equal(request.method, "GET");
    assert.deepEqual(Object.fromEntries(parsed), { action, operation: "edit", uid: "2" });
    return { kind: "member", uid: "2" };
  }
  if (action === "postsplit") {
    assert.equal(request.method, "GET");
    assert.deepEqual(Object.fromEntries(parsed), { action, operation: "manage" });
    return { kind: "tables" };
  }
  assert.equal(action, "prune");
  if (request.method === "GET") {
    assert.deepEqual(Object.fromEntries(parsed), inheritedSearch);
    return { kind: "offered" };
  }
  assert.equal(request.method, "POST");
  assert.equal(request.effect, false);
  assert.deepEqual(Object.fromEntries(parsed), { action });
  const fields = new URLSearchParams(request.body);
  const tableId = fields.get("posttableid");
  const page = fields.get("page");
  assert.ok(["0","1","2"].includes(tableId));
  assert.ok(page === "1" || (page === "2" && tableId === "0"));
  assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
  assert.ok(fields.get("searchsubmit"));
  const expected = { anchor: "", scrolltop: "", fromumanage: "1", detail: "1", page, pp: "20",
    perpage: "20", forums: "", users: "labmember", endtime: cutoff, starttime: "", useip: "", keywords: "", lengthlimit: "", posttableid: tableId };
  assert.deepEqual(Object.fromEntries([...fields].filter(([key]) => !["formhash","searchsubmit"].includes(key))), expected);
  return { kind: "search", tableId, page: Number(page), cutoff };
}

export async function exerciseStockAuthoredPosts({ panel, access, state, requests }) {
  assert.equal(typeof panel.readNativeAdminAuthoredPosts, "function", "The installed SDK must expose the authored-post inventory");
  const fixture = state("seed-native-authored-posts");
  const observe = () => state("observe-native-authored-posts");
  const before = observe();
  const positions = tables => tables.map(({ tableId, posts }) =>
    [tableId, posts.map(row => [Number(row.postId), Number(row.threadId), Number(row.forumId)]).sort((a,b) => a[0]-b[0])]);
  const exact = rows => rows.map(({ tableId, posts }) =>
    [tableId, posts.filter(row => row.authorid === 2 && row.dateline < fixture.cutoff).map(({pid,tid,fid})=>[pid,tid,fid])]);
  const search = (grant = access) => panel.readNativeAdminAuthoredPosts(grant, "2", { beforeForumDate: cutoff });
  let start = requests().length;
  assert.equal((await search({ ...access })).kind, "invalid-input");
  assert.equal((await panel.readNativeAdminAuthoredPosts(access, "2", { beforeForumDate: "2099-01-01" })).kind, "refused");
  assert.equal(requests().length, start);
  const inventory = await search();
  assert.equal(inventory.kind, "native-admin-authored-posts", JSON.stringify({ inventory, trace: requests().slice(start) }));
  assert.deepEqual([inventory.memberId, inventory.username, inventory.beforeForumDate], ["2", "labmember", cutoff]);
  assert.deepEqual(inventory.tables.map(table => table.posts.length), [21, 3, 0]);
  assert.deepEqual(positions(inventory.tables), exact(before));
  assert.deepEqual(requests().slice(start).map(row => row.authored).filter(Boolean).map(row => [row.kind, row.tableId ?? null, row.page ?? null]),
    [["member",null,null],["tables",null,null],["offered",null,null],["search","0",1],["search","0",2],["search","1",1],["search","2",1]]);
  assert.deepEqual(observe(), before);

  const chosen = ["12102","12202"];
  start = requests().length;
  assert.equal((await panel.verifyNativeAdminAuthoredPostRemoval({ ...inventory }, chosen)).kind, "invalid-input");
  assert.equal((await panel.verifyNativeAdminAuthoredPostRemoval(inventory, ["12130"])).kind, "invalid-input");
  assert.equal(requests().length, start);
  assert.equal((await panel.verifyNativeAdminAuthoredPostRemoval(inventory, chosen)).kind, "uncertain");
  state("recycle-native-authored-post-fixture");
  const recycled = observe();
  assert.equal(recycled[0].posts.find(row => row.pid === 12102).invisible, -5);
  assert.equal((await panel.verifyNativeAdminAuthoredPostRemoval(inventory, chosen)).kind, "uncertain");
  assert.deepEqual(observe(), recycled);

  state("remove-native-authored-post-fixture");
  const after = observe();
  const result = await panel.verifyNativeAdminAuthoredPostRemoval(inventory, chosen);
  assert.equal(result.kind, "native-admin-authored-post-removal-observed", JSON.stringify({ result, trace: requests().slice(-9) }));
  assert.deepEqual(result.removed, chosen);
  assert.deepEqual(positions(result.remaining.tables), exact(after));
  assert.deepEqual(after, before.map(({ tableId, posts }) => ({ tableId, posts: posts.filter(row => !chosen.includes(String(row.pid))) })));
  assert.deepEqual(observe(), after);
  return { before, after, chosen, recycledStillInStorage: true, tables: inventory.tables.map(table => table.tableId),
    scanSizes: inventory.tables.map(table => table.posts.length), remainingSizes: result.remaining.tables.map(table => table.posts.length) };
}
