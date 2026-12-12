import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

const origin = "https://forum.test";
const owner = { memberId: "31", continuity: "fixture-search" };
const native = { representation: "native" };
const types = {
  thread: ["users", "keywords", "starttime", "endtime", "viewsmore", "viewsless", "repliesmore", "repliesless", "noreplydays"],
  post: ["users", "keywords", "useip", "starttime", "endtime"],
};
const modcp = (op, fields = {}) => `${origin}/forum.php?${new URLSearchParams({ mod: "modcp", action: "thread", op, ...fields })}`;
const board = (fid) => `forum.php?mod=forumdisplay&fid=${fid}`;
const open = (op, fid = "10") => modcp(op, fid === "0" ? {} : { fid });
const find = (op, fields = {}, fid = "10", table = "0") => modcp(op, { do: "search", [op === "thread" ? "submit" : "searchsubmit"]: "true", fid,
  ...(op === "post" && { posttableid: table }), ...fields });
const page = (op, number, fid = "10", table = op === "thread" ? "" : "0", action = "list") =>
  modcp(op, { fid: fid === "0" ? "" : fid, do: action, posttableid: table, page: String(number) });
const e = (value) => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const token = "fixtureFormHash";
const profile = (author = "Fixture user", uid = "52") => `<a href="home.php?mod=space&amp;uid=${uid}">${author}</a>`;
const threadRow = (id = "61", href = `forum.php?mod=viewthread&tid=${id}`) => `<tbody id="random_${id}"><tr>
  <td class="icn"></td><td class="o"><input class="pc" type="checkbox" disabled></td>
  <th class="common"><span id="thread_${id}"><a href="${e(href)}">Thread ${id}</a></span></th>
  <td class="by"><cite>${profile()}</cite><em>Earlier today</em></td><td class="num">10</td><td class="by"><cite>Different user</cite></td></tr></tbody>`;
const postRow = (id = "941", tid = "61", fid = "10", extra = "", prune = false) => `<tr>${prune ? `<td><input type="checkbox" class="pc" name="delete[]" value="${id}"></td>` : ""}<th>Thread: <a href="forum.php?mod=redirect&amp;goto=findpost&amp;pid=${id}&amp;ptid=${tid}${e(extra)}">Thread ${tid}</a><br>
  <span class="xg1">Fictional excerpt</span></th><td class="frm"><a href="${e(board(fid))}">Forum ${fid}</a></td><td class="by"><cite>${profile()}</cite><em>Now</em></td></tr>`;
const select = (name, values, active) => `<select id="${name}" name="${name}">${values.map(([id, label]) =>
  `<option value="${id}"${active === id ? " selected" : ""}>${label}</option>`).join("")}</select>`;
const postDates = { starttime: "2026-12-05", endtime: "2026-12-11" };
function view(op, { fid = "10", table = "0", fids = ["10", "11"], query = {}, count = op === "thread" && fid !== "0" ? 1 : null,
  pager = "", rows, disabledEnd = true, viewer = "31", archive = true, error = "", formExtra = "", headingScope = fid, prune = false, hash = token } = {}) {
  const fields = { ...(op === "post" ? postDates : {}), ...query };
  const title = count === null ? "" : `<h2 class="${op === "thread" ? "pbm ptm" : "mtm mbm"}">Current Forum: <a class="xi2" href="${e(board(headingScope === "0" ? "" : headingScope))}">${headingScope === "0" ? "" : `Forum ${headingScope}`}</a>, Total search results: <strong>${count}</strong></h2>`;
  const rowMarkup = rows ?? (op === "thread" ? threadRow() : postRow());
  const results = count > 0 ? `<div id="threadlist" class="tl"><form id="moderate" method="post" action="${op === "thread" ? `forum.php?mod=topicadmin&amp;action=moderate&amp;fid=${fid}&amp;infloat=yes&amp;nopost=yes` : e(modcp(op))}">
  <input type="hidden" name="formhash" value="${hash}">${op === "thread" ? '<input type="hidden" name="frommodcp" value="1">' : `<input type="hidden" name="fid" value="${fid === "0" ? "" : fid}"><input type="hidden" name="do" value="delete"><input type="hidden" name="posttableid" value="${table}">`}
  <table><tbody class="th"><tr><td class="by">Author</td></tr></tbody>${rowMarkup}${op === "post" ? `<tr class="bw0_all"><td colspan="3">${pager}${prune ? '<label><input type="checkbox" id="chkall" name="chkall" value="1">All</label><button type="submit" id="deletesubmit" name="deletesubmit" value="true">Delete</button><label><input type="checkbox" id="nocredit" name="nocredit" value="1" checked>Keep credits</label>' : ""}</td></tr>` : ""}</table>${op === "thread" ? pager : ""}</form></div>` : "";
  return `<html><head><script>var STYLEID = '2', discuz_uid = '${viewer}';</script></head><body><div id="ct"><div class="mn"><div class="bm bw0 mdcp">
    <h1 class="mt">Thread Management</h1><ul class="tb cl"><li class="a"><a href="${e(modcp(op, fid === "0" ? {} : { fid }))}">Active search</a></li></ul>
    <form method="post" action="${e(modcp(op))}"><input type="hidden" name="do" value="search"><input type="hidden" name="formhash" value="${token}">
    <div class="exfm">${select("fid", [["", "Select a forum"], ...fids.map((id) => [id, `Forum ${id}`])], fid)}
    ${select("threadoption", (op === "thread" ? ["0", "1", "2", "3", "4", "5", "999", "888"] : ["0", "1", "2"]).map((value) => [value, `Choice ${value}`]), fields.threadoption)}
    ${types[op].map((name) => `<input type="text" name="${name}" value="${e(fields[name] ?? "")}"${op === "post" && name === "endtime" && disabledEnd ? " disabled readonly" : ""}>`).join("")}
    ${op === "thread" ? select("typeid", [["", "Select a type"], ["3", "Type Three"]], fields.typeid) : archive ? select("posttableid", [["0", "Current"], ["2", "Archive Two"]], table) : ""}
    ${formExtra}<button type="submit" id="searchsubmit" name="${op === "thread" ? "submit" : "searchsubmit"}" value="true">Search</button></div></form>
    ${error ? `<p class="xi1">${error}</p>` : `${title}${results}${op === "thread" && fid === "0" ? '<div class="xi1">Please select a forum to manage</div>' : ""}`}
    </div></div></div></body></html>`;
}
const pager = (current, links) => `<div class="pg"><strong>${current}</strong>${links.map(([href, num, cls = ""]) => `<a class="${cls}" href="${e(href)}">${num}</a>`).join("")}</div>`;
const result = (op, options) => view(op, { count: 1, ...options });
const completed = [];
async function scenario(name, steps, exercise) {
  let active = owner;
  const actual = [];
  const errors = [];
  const client = createModeratorPanelClient({ origin, session: () => active, transport: { async request(url, request) {
    const step = steps[actual.length];
    actual.push({ url, method: request.method, effect: request.effect, fresh: request.fresh });
    try {
      assert.ok(step, "unexpected request");
      assert.equal(url, step.url);
      assert.deepEqual(request.session, owner);
      const body = request.body === undefined ? undefined : new URLSearchParams(request.body);
      assert.deepEqual(body && Object.fromEntries([...new Set(body.keys())].map((key) => [key, body.getAll(key)])), step.fields);
      assert.equal(new URL(url).origin, origin);
      assert.equal(request.method, step.method ?? "GET");
      assert.equal(request.fresh, true);
      assert.equal(request.effect, Boolean(step.effect));
    } catch (error) { errors.push(error); throw error; }
    if (step.loss) throw new Error("Synthetic loss after dispatch");
    if (step.replace) active = { ...owner, continuity: "replacement-login" };
    step.dispatched?.();
    if (step.wait) await step.wait;
    return { status: 200, url, redirect: "none", contentType: "text/html", body: step.body, ...step.override };
  } } });
  try { await exercise(client); } catch (error) { throw errors[0] ?? error; }
  if (errors.length) throw errors[0];
  assert.equal(actual.length, steps.length, name);
  completed.push({ name, requests: actual });
}
const step = (url, body, props) => ({ url, body, ...props });
async function exposed(promise) {
  const reply = await promise;
  assert.equal(reply.kind, "search-page");
  return reply.page;
}
async function has(promise, kind, code) {
  const result = await promise;
  assert.equal(result.kind, kind);
  if (code) assert.equal(result.code, code);
}
const read = (client, kind = "threads", fid = "10") => client.readSearch(kind, fid, native);
const query = { keywords: "sample & test" };
const postQuery = { keywords: "archive", starttime: postDates.starttime };
await scenario("thread search from offered board through the exact page 2 link", [
  step(open("thread", "0"), view("thread", { fid: "0" })), step(open("thread"), view("thread")),
  step(find("thread", query), result("thread", { query, count: 32, pager: pager(1, [[page("thread", 2), 2], [page("thread", 2), "Next", "nxt"]]) }), { effect: true }),
  step(page("thread", 2), result("thread", { query, count: 32, pager: pager(2, [[page("thread", 1), 1]]), rows: threadRow("62") })),
], async (client) => {
  const chooser = await exposed(read(client, "threads", "0"));
  assert.equal(chooser.canSearch, false);
  assert.deepEqual(chooser.native.forums.map(({ id }) => id), ["10", "11"]);
  await has(client.search(chooser, query, true), "refused", "search-unavailable");
  const ready = await exposed(read(client));
  await has(client.search(ready, query, false), "not-confirmed");
  await has(client.search(ready, { threadoption: "0" }, true), "invalid-input");
  await has(client.search(ready, { typeid: "60" }, true), "invalid-input");
  assert.equal(ready.items[0].id, "61");
  await has(client.readSearchResults(ready, 2), "stale");
  const results = await exposed(client.search(ready, query, true));
  assert.equal(results.pages, 2);
  assert.deepEqual(results.items[0], { id: "61", forumId: "10", threadId: "61", subject: "Thread 61", message: "", author: "Fixture user", authorId: "52" });
  const second = await exposed(client.readSearchResults(results, 2));
  assert.equal(second.page, 2);
  assert.equal(second.items[0].id, "62");
});
await scenario("area moderator searches a chosen archive table with a fixed end date", [
  step(open("post", "0"), view("post", { fid: "0" })),
  step(find("post", postQuery, "0", "2"), result("post", { fid: "0", table: "2", query: postQuery, count: 31,
    pager: pager(1, [[page("post", 2, "0", "2"), 2]]), rows: postRow("941", "61", "11", "&modthreadkey=fixtureRowToken") }), { effect: true }),
  step(page("post", 2, "0", "2"), result("post", { fid: "0", table: "2", query: postQuery, count: 31,
    pager: pager(2, [[page("post", 1, "0", "2"), 1]]), rows: postRow("942", "62", "10") })),
], async (client) => {
  const ready = await exposed(read(client, "posts", "0"));
  assert.equal(ready.native.postTableId, "0");
  assert.deepEqual(ready.native.postTables.map(({ id }) => id), ["0", "2"]);
  await has(client.search(ready, { keywords: "archive", posttableid: "3" }, true), "invalid-input");
  await has(client.search(ready, { keywords: "archive", endtime: "2026-12-10" }, true), "invalid-input");
  const found = await exposed(client.search(ready, { keywords: "archive", posttableid: "2" }, true));
  assert.equal(found.native.postTableId, "2");
  assert.deepEqual(found.items[0], { id: "941", forumId: "11", threadId: "61", subject: "Thread 61", message: "Fictional excerpt", author: "Fixture user", authorId: "52" });
  assert.equal(found.canDelete, false);
  await has(client.deleteSelectedPosts(found, ["941"], true, true), "refused", "post-delete-unavailable");
  assert.equal((await exposed(client.readSearchResults(found, 2))).items[0].id, "942");
});
await scenario("a fresh confirmed zero-result response is tied to its exact filter", [step(open("thread"), view("thread")),
  step(find("thread", query), result("thread", { query, count: 0 }), { effect: true })], async (client) => {
  const empty = await exposed(client.search(await exposed(read(client)), query, true));
  assert.deepEqual(empty.items, []);
  await has(client.readSearchResults(empty, 2), "invalid-input");
});
await scenario("stock post-date refusal leaves the search as a single effectful GET", [step(open("post"), view("post")),
  step(find("post", postQuery), view("post", { error: "Time range error! Moderators can only delete posts from the past 1 week, super moderators can delete posts within 2 weeks, please reselect the start time" }), { effect: true })], async (client) => {
  const ready = await exposed(read(client, "posts"));
  await has(client.search(ready, { keywords: "archive" }, true), "refused", "search-date-range");
});
for (const [name, markup, override, expected = "invalid-response"] of [
  ["requested scope missing from offered boards", view("post", { fids: ["11"] })],
  ["another viewer", view("thread", { viewer: "32" }), {}, "session-changed"],
  ["same-origin non-panel page", '<script>var discuz_uid = 31;</script><div id="ct">Other page</div>'],
  ["projection at the native route", JSON.stringify({ ok: 1, uid: 31, document: view("thread") }), { contentType: "application/json" }],
  ["thread HTML with a conflicting identity anchor", view("thread", { rows: threadRow("61", "forum.php?mod=viewthread&tid=62") })],
  ["source form supplies a second routing field", view("thread", { formExtra: '<input type="hidden" name="fid" value="11">' })],
  ["redirected view", view("thread"), { redirect: "followed", status: 302, url: `${origin}/` }],
]) await scenario(name, [step(open(name.includes("offered boards") ? "post" : "thread"), markup, { override })], async (client) => {
  await has(read(client, name.includes("offered boards") ? "posts" : "threads"), expected);
});
for (const [name, markup] of [
  ["changed echoed filter", result("thread", { query: { keywords: "different" } })],
  ["ordinary board pager returned after confirmed search", result("thread", { query, count: 32, pager: pager(1, [[page("thread", 2, "10", "", ""), 2]]) })],
  ["wrong board heading", result("thread", { query, headingScope: "11" })],
  ["wrong-scope pager", result("thread", { query, count: 32, pager: pager(1, [[page("thread", 2, "11"), 2]]) })],
  ["unlisted cross-origin pager", result("thread", { query, count: 32, pager: pager(1, [[page("thread", 2).replace(origin, "https://elsewhere.test"), 2]]) })],
  ["unexpected active page", result("thread", { query, count: 32, pager: pager(2, [[page("thread", 1), 1]]) })],
]) await scenario(name, [step(open("thread"), view("thread")), step(find("thread", query), markup, { effect: true })], async (client) => {
  await has(client.search(await exposed(read(client)), query, true), "uncertain");
});
const initial = result("thread", { query, count: 32, pager: pager(1, [[page("thread", 2), 2]]) });
await scenario("another board and a lost search response invalidate the old thread slot", [step(open("thread"), view("thread")),
  step(find("thread", query), initial, { effect: true }), step(open("thread", "11"), view("thread", { fid: "11" })),
  step(find("thread", query, "11"), "", { effect: true, loss: true })], async (client) => {
  const previous = await exposed(client.search(await exposed(read(client)), query, true));
  const other = await exposed(read(client, "threads", "11"));
  await has(client.search(other, query, true), "uncertain");
  await has(client.readSearchResults(previous, 2), "stale");
});
for (const [name, markup, props = {}, expected = "invalid-response"] of [
  ["different search echoed after continuation", result("thread", { query: { keywords: "replacement" }, pager: pager(2, [[page("thread", 1), 1]]) })],
  ["expired stored search no longer echoes the reviewed filter", result("thread", { count: 0 })],
  ["local session replacement during paging", initial, { replace: true }, "session-changed"],
]) await scenario(name, [step(open("thread"), view("thread")), step(find("thread", query), initial, { effect: true }),
  step(page("thread", 2), markup, props)], async (client) => {
  const previous = await exposed(client.search(await exposed(read(client)), query, true));
  await has(client.readSearchResults(previous, 2), expected);
});
await scenario("a new archive search keeps the current table slot available", [step(open("post"), view("post")),
  step(find("post", postQuery), result("post", { query: postQuery, count: 31, pager: pager(1, [[page("post", 2), 2]]) }), { effect: true }),
  step(find("post", postQuery, "10", "2"), result("post", { query: postQuery, table: "2" }), { effect: true }),
  step(page("post", 2), result("post", { query: postQuery, count: 31, pager: pager(2, [[page("post", 1), 1]]) })),
], async (client) => {
  const ready = await exposed(read(client, "posts"));
  const current = await exposed(client.search(ready, { keywords: "archive" }, true));
  await exposed(client.search(ready, { keywords: "archive", posttableid: "2" }, true));
  assert.equal((await exposed(client.readSearchResults(current, 2))).native.postTableId, "0");
});
await scenario("a fixed end date must stay the same when paging a stored post search", [step(open("post"), view("post")),
  step(find("post", postQuery), result("post", { query: postQuery, count: 31, pager: pager(1, [[page("post", 2), 2]]) }), { effect: true }),
  step(page("post", 2), result("post", { query: { ...postQuery, endtime: "2026-12-12" }, count: 31, pager: pager(2, [[page("post", 1), 1]]) })),
], async (client) => {
  const first = await exposed(client.search(await exposed(read(client, "posts")), { keywords: "archive" }, true));
  await has(client.readSearchResults(first, 2), "invalid-response");
});
await scenario("a thread type selection can lose its echo on the stored result route", [step(open("thread"), view("thread")),
  step(find("thread", { typeid: "3" }), result("thread", { query: { typeid: "3" }, count: 31, pager: pager(1, [[page("thread", 2), 2]]) }), { effect: true }),
  step(page("thread", 2), result("thread", { count: 31, pager: pager(2, [[page("thread", 1), 1]]) })),
], async (client) => {
  const first = await exposed(client.search(await exposed(read(client)), { typeid: "3" }, true));
  assert.equal(first.native.filterValues.typeid, "3");
  assert.equal((await exposed(client.readSearchResults(first, 2))).page, 2);
});
await scenario("the current post table works even without an archive chooser", [step(open("post"), view("post", { archive: false })),
  step(find("post", postQuery), result("post", { query: postQuery, archive: false, count: 0 }), { effect: true }),
], async (client) => {
  const ready = await exposed(read(client, "posts"));
  assert.deepEqual(ready.native.postTables, []);
  assert.deepEqual((await exposed(client.search(ready, { keywords: "archive" }, true))).items, []);
});
const flight = Promise.withResolvers();
const dispatched = Promise.withResolvers();
await scenario("a local concurrent dispatch cannot replace search state", [step(open("thread"), view("thread")), step(open("post"), view("post")),
  step(find("thread", query), initial, { effect: true, wait: flight.promise, dispatched: dispatched.resolve }),
], async (client) => {
  const thread = await exposed(read(client));
  const post = await exposed(read(client, "posts"));
  const first = client.search(thread, query, true);
  await dispatched.promise;
  try { await has(client.search(post, { keywords: "archive" }, true), "stale"); }
  finally { flight.resolve(); }
  await exposed(first);
});
const login = `<html><head><script>var discuz_uid = '31';</script></head><body><div id="ct"><form method="post" action="forum.php?mod=modcp&amp;action=login">
<input type="hidden" name="formhash" value="${token}"><input type="hidden" name="fid" value="10"><input type="hidden" name="login_panel" value="yes">
<input type="hidden" name="submit" value="yes"><input name="cppwd" type="password"><button type="submit" name="submit" value="true">Submit</button></form></div></body></html>`;
await scenario("an offered ModCP password form stops the native search", [step(open("thread"), login)], async (client) => {
  await has(read(client), "panel-login");
});
const searchCases = completed.length;
const opening = { id: "941", tid: "61", fid: "10", role: "opening-post" };
const reply = { id: "942", tid: "61", fid: "10", role: "reply" };
const older = { id: "943", tid: "62", fid: "10", role: "reply" };
const postWeb = (item) => `${origin}/forum.php?mod=redirect&goto=findpost&pid=${item.id}&ptid=${item.tid}`;
const activeThread = (item, p = "1") => `${origin}/forum.php?mod=viewthread&tid=${item.tid}${p ? `&page=${p}` : ""}`;
const location = (url) => ({ status: 301, headers: { Location: url } });
const postMarkup = (item) => `<div id="post_${item.id}"><table class="plhin" id="pid${item.id}"><tr><td class="pls"><div class="authi"><a class="xw1" href="home.php?mod=space&amp;uid=${item.uid ?? "52"}">Member</a></div></td><td class="plc"><div class="pi"><strong>
  <a id="postnum${item.id}" href="${e(item.role === "opening-post" ? activeThread(item, null) : postWeb(item))}">${item.role === "opening-post" ? "1" : "2"}</a>
  </strong></div><div class="t_f" id="postmessage_${item.id}">Visible content</div></td></tr></table></div>`;
const live = (item, posts = [opening, item].filter((value, i, all) => all.findIndex((other) => other.id === value.id) === i), viewer = "31") =>
  `<html><head><script>var discuz_uid = '${viewer}';</script></head><body><script>var fid = parseInt('${item.fid}'), tid = parseInt('${item.tid}');</script>
  <div id="postlist">${posts.map(postMarkup).join("")}</div></body></html>`;
const locate = (item, body = live(item), p = "1") => [step(postWeb(item), "", { override: location(`${activeThread(item, p)}#pid${item.id}`) }),
  step(activeThread(item, p), body)];
const missingReply = (item) => [step(postWeb(item), "", { override: location(activeThread(item, null)) }),
  step(activeThread(item, null), live(item, [{ ...opening, tid: item.tid, id: item.tid === opening.tid ? opening.id : "900" }]))];
const well = (item) => `<html><head><script>var discuz_uid = '31';</script></head><body><div id="messagetext" class="alert_error">
  <p>Sorry, the specified thread does not exist, has been deleted, or is under moderation</p></div></body></html>`;
const missingThread = (item) => [step(activeThread(item, null), well(item), { override: { status: 404 } })];
const bin = (kind, fid = "10", table = "0") => `${origin}/forum.php?${new URLSearchParams({ mod: "modcp", action: kind === "posts" ? "recyclebinpost" : "recyclebin", fid,
  ...(kind === "posts" && { posttableid: table }) })}`;
const binView = (kind, item, { id = item.id, table = "0", authorId = "52" } = {}) => {
  const url = bin(kind, item.fid, table);
  const action = kind === "posts" ? "recyclebinpost" : "recyclebin";
  const value = kind === "posts" ? id : item.tid;
  return `<html><head><script>var discuz_uid = '31';</script></head><body><div id="ct"><div class="mdcp"><ul class="tb cl"><li class="a"><a href="${e(url)}">Bin</a></li></ul>
  <form method="post" action="${e(`${origin}/forum.php?mod=modcp&action=${action}&op=search`)}"><select name="fid"><option value="10" selected>Board</option></select></form>
  <div id="threadlist"><form id="moderate" method="post" action="${e(`${origin}/forum.php?mod=modcp&fid=${item.fid}&action=${action}`)}"><input type="hidden" name="formhash" value="binToken">
  <input type="hidden" name="oldop" value="list"><input type="hidden" name="dosubmit" value="submit">${kind === "posts" ? `<input type="hidden" name="posttableid" value="${table}">` : ""}
  <table><tbody><tr><td><input type="checkbox" name="moderate[]" value="${value}"></td><td><a href="${e(kind === "posts" ? postWeb(item) : activeThread(item, null))}">Exact target</a></td><td class="by"><a href="home.php?mod=space&amp;uid=${authorId}">Member</a></td></tr></tbody></table></form></div></div></div></body></html>`;
};
const pruneQuery = { ...postQuery, threadoption: "2" };
const mixedQuery = postQuery;
const pruneRows = (...items) => items.map((item) => postRow(item.id, item.tid, item.fid, "", true)).join("");
const prunable = (query = pruneQuery, changes = {}) => result("post", { query, prune: true, rows: pruneRows(reply), ...changes });
const readyForDelete = (query = pruneQuery, changes = {}, table = "0") => [
  step(open("post"), view("post")), step(find("post", query, "10", table), prunable(query, { ...changes, table }), { effect: true }),
];
const refreshDelete = (query = pruneQuery, changes = {}, table = "0") => step(page("post", 1, "10", table), prunable(query, { ...changes, table, hash: "freshToken" }));
function postDelete(ids, keepCredits = true, attrs = {}) {
  return step(modcp("post"), result("post", { query: pruneQuery, count: 0 }), { effect: true, method: "POST",
    fields: { formhash: ["freshToken"], fid: ["10"], do: ["delete"], posttableid: ["0"], deletesubmit: ["true"],
      "delete[]": ids, ...(keepCredits && { nocredit: ["1"] }) }, ...attrs });
}
async function deletePage(client, query = pruneQuery, table = "0") {
  const ready = await exposed(read(client, "posts"));
  return exposed(client.search(ready, { ...query, posttableid: table }, true));
}
async function prepare(client, search, items, keepCredits) {
  const result = await client.preparePostDeletion(search, items.map(({ id }) => id), keepCredits);
  assert.equal(result.kind, "post-deletion-plan");
  assert.equal(result.plan.keepCredits, keepCredits);
  assert.deepEqual(result.plan.targets.map(({ postId, threadId, forumId, role }) => ({ postId, threadId, forumId, role })),
    items.map(({ id, tid, fid, role }) => ({ postId: id, threadId: tid, forumId: fid, role })));
  return result.plan;
}
async function verifyOutcome(effect, kind, expected) {
  const actual = await effect;
  assert.equal(actual.kind, kind);
  assert.deepEqual(actual.confirmedIds, expected.confirmed);
  assert.deepEqual(actual.remainingIds, expected.remaining);
  assert.deepEqual(actual.unknownIds, expected.unknown);
  assert.deepEqual(actual.observations.map(({ state }) => state), expected.states);
}
await scenario("reply-only deletion uses the public entry point and confirms an independently missing post", [...readyForDelete(), ...locate(reply),
  refreshDelete(), postDelete([reply.id]), ...missingReply(reply)], async (client) => {
  const search = await deletePage(client);
  assert.equal(search.canDelete, true);
  await has(client.deleteSelectedPosts(search, [reply.id], true, false), "not-confirmed");
  await has(client.deleteSelectedPosts(search, ["999"], true, true), "invalid-input");
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "completed",
    { confirmed: [reply.id], remaining: [], unknown: [], states: ["post-missing"] });
  await has(client.deleteSelectedPosts(search, [reply.id], true, true), "stale");
});
await scenario("cache removal alone leaves a reply that is still rendered", [...readyForDelete(), ...locate(reply), refreshDelete(),
  postDelete([reply.id]), ...locate(reply)], async (client) => {
  const search = await deletePage(client);
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "redrawn",
    { confirmed: [], remaining: [reply.id], unknown: [], states: ["still-present"] });
});
await scenario("a fresh recycle row independently confirms a reply moved to the bin", [...readyForDelete(), ...locate(reply), refreshDelete(),
  postDelete([reply.id]), ...locate(reply, live(reply, [opening])), step(bin("posts"), binView("posts", reply))], async (client) => {
  const search = await deletePage(client);
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "completed",
    { confirmed: [reply.id], remaining: [], unknown: [], states: ["recycled"] });
});
await scenario("missing search rows and a mismatched recycle selection leave deletion uncertain", [...readyForDelete(), ...locate(reply), refreshDelete(),
  postDelete([reply.id]), ...locate(reply, live(reply, [opening])), step(bin("posts"), binView("posts", reply, { id: "999" }))], async (client) => {
  const search = await deletePage(client);
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "uncertain",
    { confirmed: [], remaining: [], unknown: [reply.id], states: ["unknown"] });
});
await scenario("the live reply needs the same author as its selected result", [...readyForDelete(), ...locate(reply, live({ ...reply, uid: "99" }))], async (client) => {
  const search = await deletePage(client);
  await has(client.preparePostDeletion(search, [reply.id], true), "refused", "post-delete-target-unverified");
});
await scenario("a recycle row from a different author stays uncertain", [...readyForDelete(), ...locate(reply), refreshDelete(),
  postDelete([reply.id]), ...locate(reply, live(reply, [opening])), step(bin("posts"), binView("posts", reply, { authorId: "99" }))], async (client) => {
  const search = await deletePage(client);
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "uncertain",
    { confirmed: [], remaining: [], unknown: [reply.id], states: ["unknown"] });
});
await scenario("another thread offered by a 302 cannot qualify the selected reply", [...readyForDelete(), locate(reply)[0],
  step(activeThread(reply), "", { override: { status: 302, headers: { Location: activeThread(older, null) } } })], async (client) => {
  const search = await deletePage(client);
  await has(client.preparePostDeletion(search, [reply.id], true), "refused", "post-delete-target-unverified");
});
await scenario("a changed checkbox after review stops dispatch", [...readyForDelete(), ...locate(reply),
  refreshDelete(pruneQuery, { rows: postRow(reply.id, reply.tid, reply.fid, "", true).replace(`value="${reply.id}"`, 'value="999"') })], async (client) => {
  const search = await deletePage(client);
  await has(client.deleteSelectedPosts(search, [reply.id], true, true), "refused", "post-delete-terms-changed");
});
await scenario("a target in the wrong board stops dispatch", [...readyForDelete(), ...locate(reply, live({ ...reply, fid: "11" }))], async (client) => {
  const search = await deletePage(client);
  await has(client.deleteSelectedPosts(search, [reply.id], true, true), "refused", "post-delete-target-unverified");
});
await scenario("a lost POST is reconciled once and can return mixed verified outcomes", [
  ...readyForDelete(pruneQuery, { rows: pruneRows(reply, older), count: 2 }), ...locate(reply), ...locate(older),
  refreshDelete(pruneQuery, { rows: pruneRows(reply, older), count: 2 }), postDelete([reply.id, older.id], false, { loss: true }),
  ...missingReply(reply), ...locate(older)], async (client) => {
  const search = await deletePage(client);
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id, older.id], false, true), "partial",
    { confirmed: [reply.id], remaining: [older.id], unknown: [], states: ["post-missing", "still-present"] });
});
await scenario("an explicit plan surfaces the opening post’s whole-thread scope", [
  ...readyForDelete(mixedQuery, { rows: pruneRows(opening) }), ...locate(opening), ...locate(opening),
  refreshDelete(mixedQuery, { rows: pruneRows(opening) }), postDelete([opening.id]), ...missingThread(opening), step(postWeb(opening), "", { override: { status: 403 } }), step(bin("threads"), binView("threads", opening)),
], async (client) => {
  const search = await deletePage(client, mixedQuery);
  await has(client.deleteSelectedPosts(search, [opening.id], true, true), "refused", "post-delete-review-required");
  const plan = await prepare(client, search, [opening], true);
  await has(client.submitPostDeletion(plan, false), "not-confirmed");
  await verifyOutcome(client.submitPostDeletion(plan, true), "completed",
    { confirmed: [opening.id], remaining: [], unknown: [], states: ["recycled"] });
  await has(client.submitPostDeletion(plan, true), "stale");
});
await scenario("ambiguity about an opening post remains explicit without a matching recycle row", [
  ...readyForDelete(mixedQuery, { rows: pruneRows(opening) }), ...locate(opening), ...locate(opening),
  refreshDelete(mixedQuery, { rows: pruneRows(opening) }), postDelete([opening.id]), ...missingThread(opening),
  step(postWeb(opening), "", { override: { status: 403 } }), step(bin("threads"), '<html><body>Unqualified view</body></html>'),
], async (client) => {
  const search = await deletePage(client, mixedQuery);
  const plan = await prepare(client, search, [opening], true);
  await verifyOutcome(client.submitPostDeletion(plan, true), "uncertain",
    { confirmed: [], remaining: [], unknown: [opening.id], states: ["thread-unavailable"] });
});
await scenario("the opening post is confirmed missing by both the thread and exact lookup routes", [
  ...readyForDelete(mixedQuery, { rows: pruneRows(opening) }), ...locate(opening), ...locate(opening),
  refreshDelete(mixedQuery, { rows: pruneRows(opening) }), postDelete([opening.id]), ...missingThread(opening),
  step(postWeb(opening), well(opening)),
], async (client) => {
  const search = await deletePage(client, mixedQuery);
  const plan = await prepare(client, search, [opening], true);
  await verifyOutcome(client.submitPostDeletion(plan, true), "completed",
    { confirmed: [opening.id], remaining: [], unknown: [], states: ["thread-missing"] });
});
await scenario("post role changes after review stop dispatch", [...readyForDelete(mixedQuery), ...locate(reply),
  ...locate(reply, live(reply, [{ ...reply, role: "opening-post" }]))], async (client) => {
  const search = await deletePage(client, mixedQuery);
  const plan = await prepare(client, search, [reply], true);
  await has(client.submitPostDeletion(plan, true), "refused", "post-delete-terms-changed");
});
await scenario("an off-origin target redirect is never followed during preparation", [...readyForDelete(),
  step(postWeb(reply), "", { override: location(`${activeThread(reply).replace(origin, "https://elsewhere.test")}#pid${reply.id}`) })], async (client) => {
  const search = await deletePage(client);
  await has(client.preparePostDeletion(search, [reply.id], true), "refused", "post-delete-target-unverified");
});
const auditFlag = "&modthreadkey=fixtureAuditKey";
const auditedLocate = (item) => [step(postWeb(item) + auditFlag, "", { override: location(`${activeThread(item)}${auditFlag}#pid${item.id}`) }),
  step(activeThread(item) + auditFlag, live(item))];
await scenario("an audit-only redirect cannot show a recycled reply is still live", [
  ...readyForDelete(pruneQuery, { rows: postRow(reply.id, reply.tid, reply.fid, auditFlag, true) }, "2"), ...auditedLocate(reply),
  refreshDelete(pruneQuery, { rows: postRow(reply.id, reply.tid, reply.fid, auditFlag, true) }, "2"),
  postDelete([reply.id], true, { fields: { formhash: ["freshToken"], fid: ["10"], do: ["delete"], posttableid: ["2"], deletesubmit: ["true"], "delete[]": [reply.id], nocredit: ["1"] } }),
  step(postWeb(reply), "", { override: location(`${activeThread(reply)}${auditFlag}#pid${reply.id}`) }),
  step(bin("posts", "10", "2"), binView("posts", reply, { table: "2" })),
], async (client) => {
  const search = await deletePage(client, pruneQuery, "2");
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "completed",
    { confirmed: [reply.id], remaining: [], unknown: [], states: ["recycled"] });
});
await scenario("a selected opening and its reply confirm through one whole-thread recycle observation", [
  ...readyForDelete(mixedQuery, { rows: pruneRows(reply, opening), count: 2 }), ...locate(reply), ...locate(opening),
  ...locate(reply), ...locate(opening), refreshDelete(mixedQuery, { rows: pruneRows(reply, opening), count: 2 }), postDelete([reply.id, opening.id]),
  ...missingThread(opening), step(postWeb(opening), "", { override: location(`${activeThread(opening)}#pid${opening.id}`) }),
  step(bin("threads"), binView("threads", opening)),
], async (client) => {
  const search = await deletePage(client, mixedQuery);
  const plan = await prepare(client, search, [reply, opening], true);
  await verifyOutcome(client.submitPostDeletion(plan, true), "completed",
    { confirmed: [reply.id, opening.id], remaining: [], unknown: [], states: ["thread-recycled", "recycled"] });
});
const submitted = Promise.withResolvers();
const resumeConfirm = Promise.withResolvers();
const [inspectReply, rolePage] = locate(reply);
await scenario("a prepared plan cannot dispatch twice while the fresh role check is pending", [
  ...readyForDelete(), ...locate(reply), { ...inspectReply, wait: resumeConfirm.promise, dispatched: submitted.resolve }, rolePage,
  refreshDelete(), postDelete([reply.id]), ...missingReply(reply),
], async (client) => {
  const search = await deletePage(client);
  const plan = await prepare(client, search, [reply], true);
  const write = client.submitPostDeletion(plan, true);
  await submitted.promise;
  try { await has(client.submitPostDeletion(plan, true), "stale"); }
  finally { resumeConfirm.resolve(); }
  await verifyOutcome(write, "completed", { confirmed: [reply.id], remaining: [], unknown: [], states: ["post-missing"] });
});
await scenario("replacing the login after dispatch leaves every observation unknown", [...readyForDelete(), ...locate(reply), refreshDelete(),
  postDelete([reply.id], true, { replace: true })], async (client) => {
  const search = await deletePage(client);
  await verifyOutcome(client.deleteSelectedPosts(search, [reply.id], true, true), "uncertain",
    { confirmed: [], remaining: [], unknown: [reply.id], states: ["unknown"] });
});
console.log(JSON.stringify({ cases: completed.length, searchCases, deleteCases: completed.length - searchCases, results: completed }, null, 2));
