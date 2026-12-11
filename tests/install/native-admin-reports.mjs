import assert from "node:assert/strict";
import { createNativeAdminClient } from "tsdm-sdk";

const origin = "https://forum.test";
const operator = { memberId: "701", continuity: "authorized-report-acp" };
const root = `${origin}/?app=admin&platform=system`;
const route = (query) => `${root}?${query}`;
const listURL = (scope, page = null) => route(`action=report${scope === "resolved" ? "&operation=resolved" : ""}${page === null ? "" : `&lpp=20&page=${page}`}`);
const formURL = (scope) => route(`action=report&operation=${scope === "pending" ? "newreport" : "resolved"}`);
const pending = listURL("pending");
const resolved = listURL("resolved");
const escape = (literal) => literal.replaceAll("&", "&amp;");
const invalid = { kind: "invalid-input" };
const malformed = { kind: "invalid-response" };
const stale = { kind: "stale" };
const uncertain = (operation) => ({ kind: "uncertain", operation: `native-report-${operation}` });
const target = "forum.php?mod=redirect&goto=findpost&ptid=0&pid=55";
const filed = "2026-12-10 19:45";
const processed = "26-12-11 20:05";
const caption = {
  en: { detail: "Report Details", reporter: "Reporter", operator: "Handler", processed: "Processing Time", url: "Page URL:", time: "Report Time:", note: "Message", reason: "Report Reason:", preview: "Report Preview:", result: "Processing Result:", none: "No Reward/Punishment" },
  zh: { detail: "举报详情", reporter: "举报人", operator: "处理人", processed: "处理时间", url: "页面地址：", time: "举报时间：", note: "留言", reason: "举报理由：", preview: "report_newreport_view", result: "处理结果：", none: "不奖惩" },
};
function adminPage(uid = "701") {
  return `<html><body><ul id="leftmenu"></ul><div id="frameuinfo"><p class="greet"><em>Operator</em></p>
  <img class="_avt avt user_avatar" data-uid="${uid}" data-size="middle"></div>
  <div id="frameuinfo_menu" style="display:none"><a class="dzlogout y" target="_top" href="${escape(route("action=logout"))}">Logout</a></div>
  <iframe id="main" name="main" class="mainframe" src="${escape(route("action=index&blank"))}"></iframe></body></html>`;
}
const shell = (markup) => `<html><body><div class="container" id="cpcontainer">${markup}</div></body></html>`;
const refusal = () => shell('<div class="infobox"><h4 class="infotitle3">Sorry, you do not have permission to use this feature</h4></div>');
const ack = ({ status = "Processed successfully, now returning to list page", next = pending } = {}) =>
  shell(`<div class="infobox"><h4 class="infotitle2">${status}</h4><p><a class="lightlink" href="${escape(next)}">Continue</a></p></div>`);
function reportRow(scope, text, { id = "901", to = target, reason = "Synthetic reason", reporterId = "702", hiddenReporter = reporterId,
  fileTime = filed, outcome = text.none, handledBy = "Operator", preview = "Displayed excerpt", rewardTitle = "Coins", rewardValues = [5, 0, -5] } = {}) {
  const detail = `<b>${text.url}</b><a href="${escape(to)}" target="_blank">${escape(to)}</a><br><b>${text.time}</b>${fileTime}`;
  const checkbox = `<input type="checkbox" class="checkbox" name="reportids[]" value="${id}">`;
  return scope === "pending" ? `<tr class="hover"><td>${checkbox}</td><td>${detail}${preview ? `<br><b>${text.preview}</b><br>${preview}` : ""}
    <br><b>${text.reason}</b><br>${reason}</td><td><a href="home.php?mod=space&amp;uid=${reporterId}">Reporter user</a><input type="hidden" name="reportuids[${id}]" value="${hiddenReporter}"></td>
    <td>${rewardValues ? `${rewardTitle}:&nbsp;<select name="creditsvalue[${id}]">${rewardValues.map((value) => `<option value="${value}"${value === 0 ? " selected" : ""}>${value === 0 ? text.none : value > 0 ? `+${value}` : value}</option>`).join("")}</select><br><br>${text.note}: <input type="text" name="msg[${id}]" value="">` : ""}</td></tr>`
    : `<tr class="hover"><td>${checkbox}</td><td>${detail}<br><b>${text.reason}</b>: ${reason}<br><b>${text.result}</b>${outcome}</td><td>${handledBy}</td><td>${processed}</td></tr>`;
}
function reportPage(scope, { entries = [{}], current = 1, total = null, next = listURL(scope, current + 1), active = scope,
  action = formURL(scope), formhash = "fixture_hash", locale = "en", outer = "", extra = "" } = {}) {
  const text = caption[locale];
  const tabs = `<div class="floattop"><div class="itemtitle"><ul class="tab1">
  <li${active === "pending" ? ' class="current"' : ""}><a href="${escape(pending)}"><span>Pending</span></a></li>
  <li${active === "resolved" ? ' class="current"' : ""}><a href="${escape(resolved)}"><span>Resolved</span></a></li>
  <li><a href="${escape(route("action=report&operation=receiveuser"))}">Receivers</a></li></ul></div></div>`;
  const pager = total === null ? "" : `<div class="cuspages right"><div class="pg"><em>${total}</em>
    ${current === 1 ? `<strong>1</strong><a href="${escape(next)}">2</a><a href="${escape(next)}" class="nxt">››</a>` : `<a href="${escape(listURL(scope, 1))}" class="prev">‹‹</a><a href="${escape(listURL(scope, 1))}">1</a><strong>${current}</strong>`}
    </div></div>`;
  return `<html><body><div id="cpcontainer">${tabs}</div><div class="cpcontainer">
  <form id="cpform" method="post" action="${escape(action)}"><input type="hidden" name="formhash" value="${formhash}">
  <input type="hidden" name="scrolltop" value=""><input type="hidden" name="anchor" value="">
  <table class="tb tb2"><tr class="header"><th></th><th>${text.detail}</th><th>${scope === "pending" ? text.reporter : text.operator}</th><th>${scope === "pending" ? "" : text.processed}</th></tr>
  ${entries.map((entry) => reportRow(scope, text, entry)).join("")}
  <tr><td colspan="15">${pager}<div class="fixsel"><input type="checkbox" name="chkall" id="chkall" class="checkbox"><label for="chkall">All</label>
  <input type="submit" name="delsubmit" value="Delete">${scope === "pending" ? '<input type="submit" name="resolvesubmit" value="Resolve">' : ""}</div></td></tr></table>${extra}</form></div>${outer}</body></html>`;
}
const get = (url, body, options = {}) => ({ url, body, status: 200, ...options });
const acp = (uid) => get(root, adminPage(uid));
const list = (scope = "pending", shape, url = listURL(scope)) => get(url, reportPage(scope, shape));
const opened = [acp(), list()];
const refreshed = [acp(), list("pending", { formhash: "current_hash" })];
const selected = [{ reportId: "901", reward: 5, message: "Reviewed & synthetic" }];
const apply = (client, page, decision = selected) => client.resolveNativeAdminReports(page, decision, true);
const remove = (client, page, ids = ["901"]) => client.deleteNativeAdminReports(page, ids, true);
const standardFields = [["formhash", "current_hash"], ["scrolltop", ""], ["anchor", ""], ["reportids[]", "901"]];
const resolutionFields = [...standardFields, ["resolvesubmit", "Resolve"], ["reportuids[901]", "702"], ["creditsvalue[901]", "5"], ["msg[901]", "Reviewed & synthetic"]];
const resolvePost = (body = ack(), fields = resolutionFields, options = {}) => get(formURL("pending"), body, { method: "POST", fields, ...options });
const deletePost = (scope = "pending", body = reportPage(scope, { entries: [] })) => get(formURL(scope), body, { method: "POST", fields: [...standardFields, ["delsubmit", "Delete"]] });
const resolvedMatch = { outcome: "Coins&nbsp;+5" };
const older = Array.from({ length: 20 }, (_, i) => ({ id: String(1000 + i) }));
const byField = (left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right));
const tests = [];
async function replay(description, steps, verify, { bound = true } = {}) {
  let session = operator;
  let fault;
  const requests = [];
  const client = createNativeAdminClient({ origin, session: () => session,
    separateAdminCookieBound: (active) => bound && active.memberId === operator.memberId && active.continuity === operator.continuity, transport: { async request(url, spec) {
    const step = steps[requests.length];
    requests.push({ url, method: spec.method, effect: spec.effect });
    try {
      assert.ok(step);
      assert.equal(url, step.url);
      assert.equal(spec.method, step.method ?? "GET");
      assert.equal(spec.effect, true);
      assert.equal(new URL(url).origin, origin);
      assert.doesNotMatch(url, /tsdmapp/i);
      assert.equal(spec.fresh, true);
      assert.deepEqual(spec.session, operator);
      assert.deepEqual(spec.headers, spec.method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {});
      if (step.fields) assert.deepEqual([...new URLSearchParams(spec.body)].sort(byField), [...step.fields].sort(byField));
      else assert.equal(spec.body, undefined);
    } catch (error) { fault = error; throw error; }
    if (step.drop) throw new Error("Synthetic loss");
    return { status: step.status, url: step.responseURL ?? url, redirect: step.redirect ?? "none", contentType: "text/html", body: step.body };
  } } });
  try { await verify(client, () => { session = { ...operator, continuity: "changed" }; }); }
  catch (error) { throw fault ?? error; }
  if (fault) throw fault;
  assert.equal(requests.length, steps.length, description);
  tests.push({ description, requests });
}
async function read(client, scope = "pending") {
  const access = await client.readNativeAdminAccess(root);
  assert.equal(access.kind, "native-admin-access");
  return client.readNativeAdminReports(access, scope);
}
async function source(client, scope) {
  const page = await read(client, scope);
  assert.equal(page.kind, "native-admin-reports");
  return page;
}
await replay("an unbound host jar cannot access the report panel", [], async client => {
  assert.deepEqual(await client.readNativeAdminAccess(root), { kind: "refused", code: "admin_identity_unverified" });
}, { bound: false });
await replay("native ACP pending read returns stable identity and exact reward choices", opened, async (client) => {
  const page = await source(client);
  assert.deepEqual({ scope: page.scope, page: page.page, pages: page.pages, total: page.total, nextURL: page.nextURL }, { scope: "pending", page: 1, pages: 1, total: 1, nextURL: null });
  assert.deepEqual(page.reports, [{ id: "901", target, reportedAt: filed, reason: "Synthetic reason", excerpt: "Displayed excerpt",
    reporter: { memberId: "702", name: "Reporter user" }, reward: { title: "Coins", values: [5, 0, -5] }, resolution: null }]);
});
await replay("resolved Chinese markup finishes the same native display contract", [acp(), list("resolved", { locale: "zh", entries: [resolvedMatch] })], async (client) => {
  const page = await source(client, "resolved");
  assert.equal(page.reports[0].reason, "Synthetic reason");
  assert.equal(page.reports[0].reporter, null);
  assert.deepEqual(page.reports[0].resolution, { operator: "Operator", processedAt: processed, value: 5, creditTitle: "Coins" });
});
await replay("the pinned Chinese language fallback preserves a pending preview and aggregated reason", [
  acp(), list("pending", { locale: "zh", entries: [{ reason: "Reporter&nbsp;:&nbsp;First &lt;b&gt;claim&lt;/b&gt;<br>Other&nbsp;:&nbsp;Second" }] }),
], async (client) => {
  const page = await source(client);
  assert.equal(page.reports[0].excerpt, "Displayed excerpt");
  assert.equal(page.reports[0].reason, "Reporter : First <b>claim</b>\nOther : Second");
});
await replay("a source-qualified first empty ACP page establishes an empty current list", [acp(), list("resolved", { entries: [] })], async (client) => {
  const page = await source(client, "resolved");
  assert.equal(page.total, 0);
  assert.deepEqual(page.reports, []);
  assert.deepEqual(await client.openNextNativeAdminReports(page), invalid);
});
await replay("native report pagination follows the exact offered continuation", [
  acp(), list("pending", { entries: older, total: 21 }), list("pending", { current: 2, total: 21 }, listURL("pending", 2)),
], async (client) => {
  const page = await source(client);
  assert.equal(page.nextURL, listURL("pending", 2));
  assert.deepEqual(await client.openNextNativeAdminReports({ ...page }), invalid);
  const next = await client.openNextNativeAdminReports(page);
  assert.equal(next.page, 2);
  assert.equal(next.reports[0].id, "901");
  assert.equal(next.nextURL, null);
});
for (const [label, shape] of [
  ["wrong active tab", { active: "resolved" }],
  ["wrong form action", { action: formURL("resolved") }],
  ["duplicate report ID", { entries: [{}, {}] }],
  ["contradictory reporter ID", { entries: [{ hiddenReporter: "703" }] }],
  ["non-native continuation", { entries: older, total: 21, next: "https://elsewhere.test/" }],
  ["unknown enabled form control", { extra: '<input name="delsubmit[]" value="true">' }],
  ["external associated form control", { outer: '<input name="delsubmit" form="cpform" value="Delete">' }],
]) await replay(`native report pages reject ${label}`, [acp(), list("pending", shape)], async (client) => {
  assert.deepEqual(await read(client), malformed);
});
await replay("native report reader rejects an ordinary permission refusal", [acp(), get(pending, refusal())], async (client) => {
  assert.deepEqual(await read(client), { kind: "refused", code: "admin_noperm" });
});
await replay("native report resolution sends one selected decision and observes the exact stored resolved row", [
  ...opened, ...refreshed, resolvePost(), acp(), list("resolved", { entries: [resolvedMatch] }),
], async (client) => {
  const page = await source(client);
  assert.deepEqual(await client.resolveNativeAdminReports(page, selected, false), { kind: "not-confirmed" });
  assert.deepEqual(await apply(client, { ...page }), invalid);
  const result = await apply(client, page);
  assert.deepEqual(result, { kind: "native-reports-observed", operation: "resolve", reportIds: ["901"] });
  assert.deepEqual(await apply(client, page), invalid);
});
const otherReport = { id: "902", reporterId: "703", reason: "Second synthetic reason", to: "forum.php?mod=viewthread&tid=81" };
const batchDecision = [...selected, { reportId: "902", reward: -5 }];
const batchFields = [...resolutionFields, ["reportids[]", "902"], ["reportuids[902]", "703"], ["creditsvalue[902]", "-5"], ["msg[902]", ""]];
for (const complete of [true, false]) await replay(`native report batch resolves with ${complete ? "complete" : "partial"} readback`, [
  acp(), list("pending", { entries: [{}, otherReport] }), acp(), list("pending", { entries: [{}, otherReport], formhash: "current_hash" }),
  resolvePost(ack(), batchFields), acp(), list("resolved", { entries: complete ? [{ ...otherReport, outcome: "Coins&nbsp;-5" }, resolvedMatch] : [resolvedMatch] }),
], async (client) => {
  const result = await apply(client, await source(client), batchDecision);
  assert.deepEqual(result, complete ? { kind: "native-reports-observed", operation: "resolve", reportIds: ["901", "902"] } : uncertain("resolve"));
});
await replay("resolved history verifies an exact selected ID through the offered next page", [
  ...opened, ...refreshed, resolvePost(ack({ status: "处理成功，现在返回列表页" })), acp(),
  list("resolved", { entries: older, total: 21 }), list("resolved", { current: 2, total: 21, entries: [resolvedMatch] }, listURL("resolved", 2)),
], async (client) => {
  assert.deepEqual(await apply(client, await source(client)), { kind: "native-reports-observed", operation: "resolve", reportIds: ["901"] });
});
await replay("native report resolution uses no reward or note fields when the forum disabled them", [
  acp(), list("pending", { entries: [{ rewardValues: null }] }), acp(), list("pending", { entries: [{ rewardValues: null }], formhash: "current_hash" }),
  resolvePost(ack(), [...standardFields, ["resolvesubmit", "Resolve"], ["reportuids[901]", "702"]]), acp(), list("resolved"),
], async (client) => {
  assert.deepEqual(await apply(client, await source(client), [{ reportId: "901" }]), { kind: "native-reports-observed", operation: "resolve", reportIds: ["901"] });
});
await replay("native report resolution requires one exact decision and rejects unoffered credit terms", opened, async (client) => {
  const page = await source(client);
  for (const bad of [[], [selected[0], selected[0]], [{ reportId: "902", reward: 5 }], [{ reportId: "901", reward: 1 }], [{ reportId: "901", message: "x\0y" }]])
    assert.deepEqual(await apply(client, page, bad), invalid);
});
await replay("native report resolution never defaults to a nonzero browser selection", [acp(), list("pending", { entries: [{ rewardValues: [5, -5] }] })], async (client) => {
  assert.deepEqual(await apply(client, await source(client), [{ reportId: "901" }]), invalid);
});
await replay("a renewed login invalidates a native report effect", opened, async (client, renew) => {
  const page = await source(client);
  renew();
  assert.deepEqual(await apply(client, page), { kind: "session-changed" });
});
for (const [label, fresh] of [
  ["the selected report moved", [acp(), list("pending", { entries: [] })]],
  ["the offered credit terms changed", [acp(), list("pending", { entries: [{ rewardTitle: "Stars" }] })]],
  ["the signed ACP operator changed", [acp("704")]],
]) await replay(`native report write stays unsent when ${label}`, [...opened, ...fresh], async (client) => {
  assert.deepEqual(await apply(client, await source(client)), stale);
});
for (const [label, delivery] of [
  ["no matching resolved ID", [resolvePost(), acp(), list("resolved", { entries: [{ ...resolvedMatch, id: "902" }] })]],
  ["the resolved operator differs", [resolvePost(), acp(), list("resolved", { entries: [{ ...resolvedMatch, handledBy: "Someone else" }] })]],
  ["the resolved credit differs", [resolvePost(), acp(), list("resolved", { entries: [{ outcome: "Coins&nbsp;-5" }] })]],
  ["the resolved reason differs", [resolvePost(), acp(), list("resolved", { entries: [{ ...resolvedMatch, reason: "Different" }] })]],
  ["the response redirects away", [resolvePost(ack({ next: "https://elsewhere.test/" }))]],
  ["the response was lost", [resolvePost(ack(), resolutionFields, { drop: true })]],
]) await replay(`native report resolution is uncertain with ${label}`, [...opened, ...refreshed, ...delivery], async (client) => {
  const page = await source(client);
  assert.deepEqual(await apply(client, page), uncertain("resolve"));
  assert.deepEqual(await apply(client, page), invalid);
});
await replay("native effects keep ACP POST permission refusals distinct from a readable form", [...opened, ...refreshed, resolvePost(refusal())], async (client) => {
  assert.deepEqual(await apply(client, await source(client)), { kind: "refused", code: "admin_noperm" });
});
for (const scope of ["pending", "resolved"]) await replay(`native ${scope} report deletion observes absence across both complete scopes`, [
  acp(), list(scope), acp(), list(scope, { formhash: "current_hash" }), deletePost(scope), acp(),
  list("pending", { entries: [] }), list("resolved", { entries: [] }),
], async (client) => {
  assert.deepEqual(await remove(client, await source(client, scope)), { kind: "native-reports-observed", operation: "delete", reportIds: ["901"] });
});
await replay("native deletion does not report absence when a record moved to a later resolved page", [
  ...opened, ...refreshed, deletePost(), acp(), list("pending", { entries: [] }),
  list("resolved", { entries: older, total: 21 }), list("resolved", { current: 2, total: 21 }, listURL("resolved", 2)),
], async (client) => {
  assert.deepEqual(await remove(client, await source(client)), uncertain("delete"));
});
await replay("native deletion does not report absence if the observed page count changes during the scan", [
  ...opened, ...refreshed, deletePost(), acp(), list("pending", { entries: [] }),
  list("resolved", { entries: older, total: 21 }), list("resolved", { current: 2, total: 22, entries: [{ id: "908" }, { id: "909" }] }, listURL("resolved", 2)),
], async (client) => {
  assert.deepEqual(await remove(client, await source(client)), uncertain("delete"));
});
await replay("native deletion does not report absence if two observed pages repeat an unselected ID", [
  ...opened, ...refreshed, deletePost(), acp(), list("pending", { entries: [] }),
  list("resolved", { entries: older, total: 21 }), list("resolved", { current: 2, total: 21, entries: [older[0]] }, listURL("resolved", 2)),
], async (client) => {
  assert.deepEqual(await remove(client, await source(client)), uncertain("delete"));
});
await replay("native deletion requires a qualified returned list and never follows an unsolicited action", [...opened, ...refreshed, deletePost("pending", ack())], async (client) => {
  assert.deepEqual(await remove(client, await source(client)), uncertain("delete"));
});
console.log(JSON.stringify({ cases: tests.length, results: tests }));
