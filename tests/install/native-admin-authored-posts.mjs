import assert from "node:assert/strict";
import { createNativeAdminClient } from "tsdm-sdk";

const origin = "https://forum.test";
const root = `${origin}/?app=admin&platform=system`;
const route = (query) => `${root}?${query}`;
const uid = "702";
const username = "Member";
const cutoff = "2026-12-10";
const operator = Object.freeze({ memberId: "701", continuity: "founder-acp" });
const memberURL = route(`action=members&operation=edit&uid=${uid}`);
const tablesURL = route("action=postsplit&operation=manage");
const searchURL = route("action=prune");
const resultsURL = route("action=prune&frame=no");
const entryURL = route(`action=prune&detail=1&users=${username}&searchsubmit=1&perpage=50&fromumanage=1`);
const escape = (literal) => literal.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const input = (name, value, type = "text") => `<input type="${type}" name="${name}" value="${escape(value)}">`;
const hidden = (hash = "fixture_hash") =>
  input("formhash", hash, "hidden") + input("scrolltop", "", "hidden") + input("anchor", "", "hidden");
const html = (inside) => `<html><body>${inside}</body></html>`;
const get = (url, body, extra = {}) => ({ url, body, ...extra });
const acp = () => get(root, html(`<ul id="leftmenu"></ul><div id="frameuinfo"><p class="greet"><em>Operator</em></p>
  <img class="_avt avt user_avatar" data-uid="${operator.memberId}" data-size="middle"></div>
  <div id="frameuinfo_menu" style="display:none"><a class="dzlogout y" target="_top" href="${escape(route("action=logout"))}">Logout</a></div>
  <iframe id="main" name="main" class="mainframe" src="${escape(route("action=index&blank"))}"></iframe>`));
const member = ({ memberId = uid, name = username, href = entryURL } = {}) => get(memberURL, html(`<div class="container" id="cpcontainer">
  <h3><a href="${escape(route("action=members&operation=list"))}" class="parent">Members</a><em>»</em> ${name}</h3>
  <ul class="tab1"><li class="current"><a href="${escape(memberURL)}"><span>Member Information</span></a></li></ul>
  </div><div class="cpcontainer"><form id="cpform" name="cpform" method="post" enctype="multipart/form-data"
    action="${escape(route(`action=members&operation=edit&uid=${memberId}`))}">${hidden()}
  <table class="tb tb2"><tr><td class="td27" colspan="2">User UID:</td></tr>
  <tr class="noborder"><td class="vtop rowform">${memberId}</td></tr>
  <tr><td class="td27" colspan="2">Username:</td></tr><tr class="noborder"><td class="vtop rowform">${name}</td></tr>
  <tr><td class="td27" colspan="2">Statistics:</td></tr><tr class="noborder"><td class="vtop rowform"><a class="act" href="${escape(href)}">Posts(21)</a></td></tr>
  </table></form></div>`));
const tables = (ids = ["0", "7"], locale = "en") => get(tablesURL, html(`<div id="cpcontainer" class="container"><h3>Split Table Management</h3></div><div class="cpcontainer">
  <form method="post" id="cpform" name="cpform" action="${escape(tablesURL)}">${hidden()}
  <table class="tb tb2"><tr class="header">${captions[locale].tables.map((label) => `<th>${label}</th>`).join("")}</tr>
  ${ids.map((id) => `<tr class="hover"><td>pre_hds_forum_post${id === "0" ? "" : `_${id}`}</td><td>512288</td>
  <td>${input(`memo[${id}]`, `fixture-${id}`)}</td><td class="td25"><a href="${escape(route(`action=postsplit&operation=split&tableid=${id}`))}">Split</a></td></tr>`).join("")}
  <tr><td colspan="15"><input type="submit" name="postsplit_manage" value="Update Remarks"></td></tr></table></form></div>`));
const post = (id, extra = {}) => ({ postId: id, threadId: "87", forumId: "8", memberId: uid,
  username, subject: "Example", preview: "Short <span>preview</span>", displayedAt: "2026-12-09 07:07", ...extra });
const firstPage = Array.from({ length: 20 }, (_, i) => post(String(100 + i)));

const captions = {
  en: { tables: ["Split Table Name", "Data Size", "Remarks", ""], result: "Number of Eligible Posts",
    headings: ["", "Subject", "Content", "Forum", "Author", "Time"], empty: "No posts matching the criteria" },
  zh: { tables: ["分表名称", "数据大小", "备注信息", ""], result: "符合条件的帖子数",
    headings: ["", "标题", "内容", "版块", "作者", "时间"], empty: "没有与条件匹配的帖子" },
};
function searchForm({
  table = "0", ids = ["0", "7"], page = 1, size = 20, from = "1", user = username,
  end = cutoff, forums = "", hash = "result_hash", perpageOverride, dates = {}, submit = "Submit",
} = {}) {
  return `<div id="searchposts" style="display:none"><form id="pruneforum" name="pruneforum" method="post" action="${escape(searchURL)}">
  ${hidden(hash)}${input("page", String(page), "hidden")}${input("pp", String(perpageOverride ?? size), "hidden")}
  ${input("fromumanage", from, "hidden")}<table class="tb tb2">
  <tr><td><input type="radio" name="detail" value="1" checked><input type="radio" name="detail" value="0"></td></tr>
  <tr><td>${ids ? `<select name="posttableid" id="posttableid" class="ps">${ids.map((id) => `<option value="${id}"${id === table ? " selected" : ""}>Archive ${id}</option>`).join("")}</select>` : ""}
  <select name="forums"><option value="">All</option><option value=""${!forums ? " selected" : ""}>&nbsp;</option><option value="8"${forums ? " selected" : ""}>Forum 8</option></select>
  <select name="perpage"><option value="20">20</option><option value="50">50</option><option value="100">100</option></select></td></tr>
  <tr><td>${input("starttime", dates.start ?? "")}${input("endtime", end)}${input("users", user)}${input("useip", "")}${input("keywords", "")}${input("lengthlimit", "")}</td></tr>
  <tr><td><input type="submit" name="searchsubmit" value="${submit}"></td></tr></table></form></div>`;
}
function resultPage({
  rows = [], total = rows.length, table = "0", ids = ["0", "7"], page = 1, size = 20,
  form = {}, resultTable = table, locale = "en", error = captions[locale].empty, next = page + 1,
  action = resultsURL,
} = {}) {
  const record = (item) => `<tr class="hover"><td><input class="checkbox" type="checkbox" name="pidarray[]" value="${item.postId}" checked></td>
    <td><a href="forum.php?mod=redirect&amp;goto=findpost&amp;pid=${item.postId}&amp;ptid=${item.threadId}" target="_blank">${item.subject}</a></td><td>${item.preview}</td>
    <td><a href="forum.php?mod=forumdisplay&amp;fid=${item.forumId}" target="_blank">Forum</a></td>
    <td><a href="home.php?mod=space&amp;uid=${item.memberId}" target="_blank">${item.username}</a></td><td>${item.displayedAt}</td></tr>`;
  const pager = total > size ? `<div class="cuspages right"><div class="pg"><em>${total}</em><strong>${page}</strong>
  ${page * size < total ? `<a href="javascript:page(${next})" class="nxt">Next</a>` : ""}</div></div>` : "";
  const heading = `<tr class="header">${captions[locale].headings.map((label) => `<th>${label}</th>`).join("")}</tr>`;
  return html(`<div class="container" id="cpcontainer"><h3>Prune Posts</h3></div><div class="cpcontainer">${searchForm({ table, ids, page, size, ...form })}<div id="postlist">
  <form id="cpform" name="cpform" method="post" target="pruneframe" action="${escape(action)}">
  ${hidden("delete_unused")}${input("pids", "opaque_unused", "hidden")}${input("posttableid", resultTable, "hidden")}
  <table class="tb tb2 fixpadding"><tr><th class="partition" colspan="15">${captions[locale].result} ${total} <a href="###">Search Again</a></th></tr>
  ${total ? heading + rows.map(record).join("") : ""}
  ${total ? `<tr><td colspan="15">${pager}<input type="submit" name="prunesubmit" value="Submit"></td></tr>`
    : `<div class="infobox"><h3>Discuz! Message</h3><h4 class="infotitle3">${error}</h4></div>`}</table></form>
  <iframe name="pruneframe" style="display:none"></iframe></div></div>`);
}
const entry = (shape = {}) => get(entryURL, resultPage({
  size: 50, resultTable: "", ...shape, form: { end: "", submit: shape.locale === "zh" ? "提交" : "Submit", ...shape.form },
}));
function search(table, page, shape = {}) {
  const submit = shape.locale === "zh" ? "提交" : "Submit";
  return get(searchURL, resultPage({ table, page, ...shape, form: { submit, ...shape.form } }), {
    method: "POST",
    fields: Object.entries({ formhash: "result_hash", scrolltop: "", anchor: "", page: String(page),
      pp: "20", fromumanage: "1", detail: "1", perpage: "20", ...(shape.ids !== null && { posttableid: table }),
      forums: "", users: username, useip: "", keywords: "", lengthlimit: "", starttime: "",
      endtime: cutoff, searchsubmit: submit }),
  });
}
const malformed = { kind: "invalid-response" };
const invalid = { kind: "invalid-input" };
const permission = { kind: "refused", code: "admin_noperm" };
const initial = [acp(), member(), tables(), entry({ rows: [post("100")] })];
const results = [];
async function replay(description, steps, verify) {
  let session = operator;
  let fault;
  const requests = [];
  const client = createNativeAdminClient({
    origin, session: () => session, now: () => Date.parse("2026-12-11T14:00:00Z"),
    separateAdminCookieBound: (active) => active.memberId === operator.memberId && active.continuity === operator.continuity,
    transport: { async request(url, spec) {
      const step = steps[requests.length];
      requests.push({ url, method: spec.method, effect: spec.effect });
      try {
        assert.ok(step);
        assert.equal(url, step.url);
        assert.equal(spec.method, step.method ?? "GET");
        assert.equal(spec.effect, spec.method === "GET");
        assert.equal(spec.fresh, true);
        assert.deepEqual(spec.session, operator);
        assert.deepEqual(spec.headers, spec.method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {});
        if (step.fields) assert.deepEqual([...new URLSearchParams(spec.body)].sort(), [...step.fields].sort());
        else assert.equal(spec.body, undefined);
      } catch (error) { fault = error; throw error; }
      if (step.drop) throw Error("Controlled lost author search");
      return { status: step.status ?? 200, body: step.body, url, redirect: step.redirect ?? "none", contentType: "text/html" };
    } },
  });
  const grant = await client.readNativeAdminAccess(root);
  if (fault) throw fault;
  assert.equal(grant.kind, "native-admin-access");
  try { await verify(client, grant, () => { session = { ...operator, continuity: "changed" }; }); }
  catch (error) { throw fault ?? error; }
  if (fault) throw fault;
  assert.equal(requests.length, steps.length, description);
  results.push({ description, requests });
}
const read = (client, access, date = cutoff) => client.readNativeAdminAuthoredPosts(access, uid, { beforeForumDate: date });
const observedPost = ({ postId, threadId, forumId, subject, displayedAt }) =>
  ({ postId, threadId, forumId, subject, preview: "Short preview", displayedAt });

await replay("author inventory independently covers the base and split table with a fixed forum-date cutoff", [
  ...initial, search("0", 1, { rows: firstPage, total: 21 }), search("0", 2, { rows: [post("120")], total: 21 }),
  search("7", 1, { rows: [post("129", { forumId: "6" })] }),
], async (client, access) => {
  const result = await read(client, access);
  assert.deepEqual(result, {
    kind: "native-admin-authored-posts",
    memberId: uid, username, beforeForumDate: cutoff,
    tables: [
      { tableId: "0", posts: [...firstPage, post("120")].map(observedPost) },
      { tableId: "7", posts: [observedPost(post("129", { forumId: "6" }))] },
    ],
  });
});
await replay("both qualified empty results prove no matching posts before the reviewed cutoff", [
  ...initial, search("0", 1), search("7", 1),
], async (client, access) => {
  const result = await read(client, access);
  assert.equal(result.kind, "native-admin-authored-posts");
  assert.deepEqual(result.tables.map(({ posts }) => posts), [[], []]);
});
await replay("a copied grant or invalid date produces no author requests", [acp()], async (client, access) => {
  assert.deepEqual(await read(client, { ...access }), invalid);
  assert.deepEqual(await read(client, access, "2026-02-31"), invalid);
  assert.deepEqual(await read(client, access, "2026-2-8"), invalid);
});
await replay("a padded day is preserved in the served form without falling into the moving today shortcut", [
  ...initial, ...["0", "7"].map((table) => {
    const response = search(table, 1, { form: { end: "2026-11-02" } });
    response.fields = response.fields.map(([key, value]) => [key, key === "endtime" ? "2026-11-02" : value]);
    return response;
  }),
], async (client, access) => {
  const result = await read(client, access, "2026-11-02");
  assert.equal(result.kind, "native-admin-authored-posts");
  assert.equal(result.beforeForumDate, "2026-11-02");
});
await replay("recent or future cutoffs cannot silently fall back to the moving server clock", [acp()], async (client, access) => {
  for (const date of ["2026-12-11", "2026-12-15"]) {
    assert.deepEqual(await read(client, access, date), { kind: "refused", code: "prune_cutoff_unqualified" });
  }
});
await replay("a switched session cannot use the original ACP grant", [acp()], async (client, access, change) => {
  change();
  assert.deepEqual(await read(client, access), { kind: "session-changed" });
});
await replay("a denied founder inventory establishes no table coverage", [
  acp(), member(), get(tablesURL, html('<div id="cpcontainer"><div class="infobox"><h4 class="infotitle3">Sorry, you do not have permission to use this feature</h4></div></div>')),
], async (client, access) => { assert.deepEqual(await read(client, access), permission); });
await replay("a physical split omitted by the offered search prevents a completeness claim", [
  acp(), member(), tables(["0", "7", "8"]), entry({ rows: [post("100")] }),
], async (client, access) => { assert.deepEqual(await read(client, access), malformed); });
await replay("a single physical base table can use the implicit stock table selector", [
  acp(), member(), tables(["0"]), entry({ ids: null }), search("0", 1, { ids: null, resultTable: "" }),
], async (client, access) => {
  // The implicit layout omits posttableid from the actual form body.
  const result = await read(client, access);
  assert.deepEqual(result.tables, [{ tableId: "0", posts: [] }]);
});
await replay("the pinned Simplified Chinese layout establishes an exact empty archive", [
  acp(), member(), tables(["0", "7"], "zh"), entry({ locale: "zh" }),
  search("0", 1, { locale: "zh" }), search("7", 1, { locale: "zh" }),
], async (client, access) => {
  const result = await read(client, access);
  assert.equal(result.kind, "native-admin-authored-posts");
  assert.deepEqual(result.tables.map(({ tableId }) => tableId), ["0", "7"]);
});
await replay("a member editor needs the exact target UID and offered author link", [
  acp(), member({ memberId: "709" }),
], async (client, access) => { assert.deepEqual(await read(client, access), malformed); });
await replay("an App URL in the author's member statistics is refused", [
  acp(), member({ href: `${entryURL}&tsdmapp=json` }),
], async (client, access) => { assert.deepEqual(await read(client, access), malformed); });
for (const [label, shape] of [
  ["the server silently fell back to the base table", { resultTable: "0", table: "7" }],
  ["an unrelated author appears in the exact author search", { rows: [post("100", { memberId: "709" })] }],
  ["the requested end date changes", { form: { end: "2026-12-11" } }],
  ["the echoed search is scoped to one forum", { form: { forums: "8" } }],
  ["a repeated search result changed its post table inventory", { ids: ["0"] }],
  ["an unrelated result form was returned", { action: `${resultsURL}&tsdmapp=json` }],
  ["a result count does not match the number of rows", { rows: [post("100")], total: 2 }],
  ["the advertised next page skips a page", { rows: firstPage, total: 21, next: 3 }],
  ["the result lacks a qualified empty-state caption", { error: "No access" }],
]) {
  const table = shape.table ?? "0";
  await replay(`the inventory is unqualified when ${label}`, [
    ...initial,
    ...(table === "7" ? [search("0", 1)] : []),
    search(table, 1, shape),
  ], async (client, access) => { assert.deepEqual(await read(client, access), malformed); });
}
await replay("an offset scan refuses a repeated post from a preceding page", [
  ...initial, search("0", 1, { total: 21, rows: firstPage }),
  search("0", 2, { total: 21, rows: [post("100")] }),
], async (client, access) => { assert.deepEqual(await read(client, access), malformed); });
await replay("an offset scan refuses a count change while paging", [
  ...initial, search("0", 1, { total: 21, rows: firstPage }),
  search("0", 2, { total: 22, rows: [post("120"), post("121")] }),
], async (client, access) => { assert.deepEqual(await read(client, access), { kind: "stale" }); });
await replay("one post ID across two table slots leaves the combined inventory ambiguous", [
  ...initial, search("0", 1, { rows: [post("100")] }), search("7", 1, { rows: [post("100")] }),
], async (client, access) => { assert.deepEqual(await read(client, access), malformed); });
await replay("the ACP date-range refusal is distinct from an empty result", [
  ...initial, search("0", 1, { error: "The time range you specified exceeds the limit" }),
], async (client, access) => {
  assert.deepEqual(await read(client, access), { kind: "refused", code: "prune_scope" });
});
async function openInventory(client, access) {
  const view = await read(client, access);
  assert.equal(view.kind, "native-admin-authored-posts");
  return view;
}
await replay("a fresh inventory and confirmed removal list verify the exact expected archive transition", [
  ...initial, search("0", 1, { rows: [post("100"), post("102")] }), search("7", 1, { rows: [post("129")] }),
  ...initial.slice(1), search("0", 1, { rows: [post("102")] }), search("7", 1),
], async (client, access) => {
  const view = await openInventory(client, access);
  const result = await client.verifyNativeAdminAuthoredPostRemoval(view, ["129", "100"]);
  assert.equal(result.kind, "native-admin-authored-post-removal-observed");
  assert.deepEqual(result.removed, ["129", "100"]);
  assert.deepEqual(result.remaining.tables.map((table) => table.posts.map(({ postId }) => postId)), [["102"], []]);
});
for (const [label, rows] of [
  ["the selected post is still present in storage", [post("100"), post("102")]],
  ["another old post also disappeared", []],
  ["an unrelated old post appeared", [post("102"), post("103")]],
  ["a stable post ID moved to a different thread", [post("102", { threadId: "88" })]],
]) await replay(`post-removal reconciliation stays uncertain when ${label}`, [
  ...initial, search("0", 1, { rows: [post("100"), post("102")] }), search("7", 1),
  ...initial.slice(1), search("0", 1, { rows }), search("7", 1),
], async (client, access) => {
  const view = await openInventory(client, access);
  assert.deepEqual(await client.verifyNativeAdminAuthoredPostRemoval(view, ["100"]), {
    kind: "uncertain", operation: "native-authored-post-readback",
  });
});
await replay("an unbound inventory and an unrelated or repeated ID cannot start readback", [
  ...initial, search("0", 1, { rows: [post("100")] }), search("7", 1),
], async (client, access) => {
  const view = await openInventory(client, access);
  assert.deepEqual(await client.verifyNativeAdminAuthoredPostRemoval({ ...view }, ["100"]), invalid);
  for (const ids of [[], ["100", "100"], ["102"]]) {
    assert.deepEqual(await client.verifyNativeAdminAuthoredPostRemoval(view, ids), invalid);
  }
});
await replay("a changed ACP login cannot verify an old snapshot", [
  ...initial, search("0", 1, { rows: [post("100")] }), search("7", 1),
], async (client, access, change) => {
  const view = await openInventory(client, access);
  change();
  assert.deepEqual(await client.verifyNativeAdminAuthoredPostRemoval(view, ["100"]), { kind: "session-changed" });
});
console.log(JSON.stringify({ cases: results.length, results }));
