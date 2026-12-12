import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createModeratorPanelClient } from "tsdm-sdk";

const origin = "https://native-modcp.test";
const modcp = `${origin}/forum.php?mod=modcp`;
const home = `${modcp}&action=home`;
const login = `${modcp}&action=login`;
const moderator = { memberId: "31", continuity: "fixture-moderator" };
const token = "abcdef12";
const password = "fixture-panel-password";
const native = { representation: "native" };
const queueURL = (kind, forumId, page = 1) => `${modcp}&action=moderate&op=${kind}${kind === "members" ? "" : `&fid=${forumId}`}&filter=0${page === 1 ? "" : `&page=${page}`}`;
const href = (url) => url.replaceAll("&", "&amp;");
const html = (view, viewer = "31") => `<html><head><script>var STYLEID = '2', discuz_uid = '${viewer}';</script></head><body>${view}</body></html>`;
const homeHeading = `<h1 class="mt">Internal Message</h1><form method="post" id="list_adminnote" action="${href(home)}">
<input type="hidden" name="formhash" value="${token}"><input type="hidden" name="op" value="addnote">
<textarea name="newmessage"></textarea></form><h2 class="bbs pbm ptm">Message List</h2>`;
const noNotes = '<p class="emp">No messages currently</p>';
const noteRows = `<form method="post" id="notelist" action="${href(home)}">
<input type="hidden" name="formhash" value="${token}"><input type="hidden" name="op" value="delete">
<input type="hidden" name="notlistsubmit" value="yes">
<div class="um"><p class="pbn"><span class="y">(Validity Period: 9 Days)</span><input type="checkbox" name="delete[]" value="51"><span class="xi2"><a href="home.php?mod=space&amp;username=operator">Fictitious Moderator</a></span><span class="xg1">2026-12-01</span></p><p>First line<br>Second line</p></div>
<div class="um"><p class="pbn"><span class="y">(Validity Period: 10 Days)</span><input type="checkbox" name="delete[]" disabled><span class="xi2">Fictitious Administrator</span><span class="xg1">2026-12-02</span></p><p>A note from a different role</p></div>
<div class="um bw0 cl"><input type="checkbox" id="ncheck" name="ncheck"><button type="submit" name="submit">Delete</button></div></form>`;
const dashboard = (notes = noNotes, count = 0, viewer = "31") => html(`<div id="ct"><div class="mn"><div class="bm bw0 mdcp">${homeHeading}${notes}</div></div>
<div class="appl"><div class="tbn"><ul><li class="a cl"><span class="y mtn">${count}</span><a href="${href(home)}">Internal Message</a></li>
<li class="cl"><span class="y mtn">2</span><a href="${href(`${modcp}&action=moderate&op=threads&fid=10`)}">Forum Moderation</a></li>
<li><a href="${href(`${modcp}&action=logout`)}">Logout</a></li></ul></div></div></div>`, viewer);
const loginPage = (forumId = "0", action = login, viewer = "31") => html(`<div class="mdcp"><form method="post" action="${href(action)}" class="exfm">
<input type="hidden" name="formhash" value="${token}"><input type="hidden" name="fid" value="${forumId}">
<input type="hidden" name="submit" value="yes"><input type="hidden" name="login_panel" value="yes">
<input type="password" name="cppwd" id="cppwd"><button type="submit" name="submit" value="true">Submit</button></form></div>`, viewer);
const reads = (url, body, extra) => ({ method: "GET", url, body, ...extra });
const writes = (url, fields, body, extra) => ({ method: "POST", url, fields, body, ...extra });
const loginPost = (forumId = "0", reply = "", extra) => writes(login,
  { formhash: token, fid: forumId, submit: "yes", login_panel: "yes", cppwd: password }, reply, extra);
const outcome = (kind) => (result) => assert.equal(result.kind, kind);
const results = [];
async function scenario(name, steps, exercise) {
  const requests = [];
  const faults = [];
  let owner = moderator;
  const client = createModeratorPanelClient({ origin, session: () => owner, transport: {
    async request(url, request) {
      const step = steps[requests.length];
      requests.push({ method: request.method, url, effect: request.effect });
      try {
        assert.ok(step, "unexpected request");
        assert.equal(url, step.url);
        assert.equal(request.method, step.method);
        assert.equal(request.effect, step.method === "POST");
        assert.equal(request.fresh, true);
        assert.deepEqual(request.session, moderator);
        const body = request.body && new URLSearchParams(request.body);
        assert.deepEqual(body && Object.fromEntries(body), step.fields);
        if (body) assert.equal(body.size, Object.keys(step.fields).length);
      } catch (error) { faults.push(error); throw error; }
      if (step.changeSession) owner = { ...moderator, continuity: "other-login" };
      if (step.drop) throw new Error("Controlled loss");
      return { status: 200, url, contentType: "text/html", redirect: "none", ...step.response, body: step.body };
    },
  } });
  try {
    await exercise(client, () => { owner = { ...moderator, continuity: "other-login" }; });
  } catch (error) {
    throw faults[0] ?? error;
  }
  if (faults.length) throw faults[0];
  assert.deepEqual(requests, steps.map(({method,url}) => ({method,url,effect:method === "POST"})), name);
  results.push({ name, requests });
}

await scenario("dashboard displays the served status and scope", [reads(home, dashboard())], async (client) => {
  const result = await client.readDashboard(native);
  assert.equal(result.kind, "dashboard");
  assert.deepEqual(result.page.counts, { notes: 0, moderate: 2 });
  assert.deepEqual(result.page.notes, []);
  assert.deepEqual(result.page.native, { forumCoverage: "not-listed", navigation: [
    { action: "home", url: home, label: "Internal Message" },
    { action: "moderate", url: `${modcp}&action=moderate&op=threads&fid=10`, label: "Forum Moderation" },
  ] });
});
await scenario("dashboard displays note text with real IDs only", [reads(home, dashboard(noteRows, 2))], async (client) => {
  const result = await client.readDashboard(native);
  assert.equal(result.kind, "dashboard");
  assert.equal(result.page.notes.length, 2);
  assert.deepEqual(result.page.notes[0], { id: "51", admin: "Fictitious Moderator", dateline: "2026-12-01", expiration: 9, message: "First line Second line", can_delete: true });
  assert.equal(result.page.notes[1].id, null);
  assert.equal(result.page.notes[1].can_delete, false);
});
await scenario("login verifies a fresh native dashboard and uses the form once", [reads(home, loginPage()), loginPost("0", "", { response: { status: 302 } }), reads(home, dashboard())], async (client) => {
  const offered = await client.readDashboard(native);
  assert.equal(offered.kind, "panel-login");
  assert.deepEqual(offered.form, { forumId: "0" });
  outcome("not-confirmed")(await client.login(offered.form, password, false));
  outcome("dashboard")(await client.login(offered.form, password, true));
  outcome("stale")(await client.login(offered.form, password, true));
});
await scenario("login native inline home still receives an independent read", [reads(home, loginPage()), loginPost("0", dashboard()), reads(home, dashboard())], async (client) => {
  const offered = await client.readDashboard(native);
  outcome("dashboard")(await client.login(offered.form, password, true));
});
for (const [name, step, expected] of [
  ["redrawn login", loginPost("0", loginPage()), "refused"],
  ["lost response", loginPost("0", "", { drop: true }), "uncertain"],
  ["other member after password", loginPost("0", dashboard(noNotes, 0, "32")), "uncertain"],
]) await scenario(name, [reads(home, loginPage()), step], async (client) => {
  const offered = await client.readDashboard(native);
  outcome(expected)(await client.login(offered.form, password, true));
  outcome("stale")(await client.login(offered.form, password, true));
});
await scenario("changing the member session discards the form", [reads(home, loginPage())], async (client, changeSession) => {
  const offered = await client.readDashboard(native);
  changeSession();
  outcome("session-changed")(await client.login(offered.form, password, true));
});
for (const [name, body, expected, response] of [
  ["unlisted internal messages", dashboard(""), "invalid-response"],
  ["wrong active sidebar", dashboard().replace('class="a cl"', 'class="cl"'), "invalid-response"],
  ["incorrect login fid", loginPage("10"), "invalid-response"],
  ["off-origin form action", loginPage("0", "https://off-origin.test/forum.php?mod=modcp&action=login"), "invalid-response"],
  ["prepopulated password", loginPage().replace('id="cppwd"', 'id="cppwd" value="prepopulated"'), "invalid-response"],
  ["different owner", dashboard(noNotes, 0, "32"), "session-changed"],
  ["JSON response", JSON.stringify({ ok: 1, uid: 31, document: dashboard() }), "invalid-response", { contentType: "application/json" }],
]) await scenario(name, [reads(home, body, { response })], async (client) => outcome(expected)(await client.readDashboard(native)));

const queuePage = ({ kind = "threads", fid = "10", target = "101", number = 1, next = false, filter = "0" } = {}) => {
  const route = `${modcp}&action=moderate&op=${kind}`;
  const rowLink = (action) => `${route}${kind !== "members" ? `&posttableid=${kind === "replies" ? "0" : ""}` : ""}&moderate%5B%5D=${target}&modact=${action}&filter=0&dosubmit=1`;
  const links = `<a href="${href(rowLink("validate"))}" onclick="showWindow('mods', this.href)">Pass</a><a href="${href(rowLink("ignore"))}" onclick="showWindow('mods', this.href)">Ignore</a>`;
  const check = `<input type="checkbox" id="pidcheck_${target}" name="moderate[]" value="${target}">`;
  const row = kind === "members"
    ? `<table><tr id="pid_${target}"><td>${check}</td><td><h5>Fictitious Member</h5>${links}</td><td>Fictitious application</td><td>Fictitious metadata</td></tr></table>`
    : `<div class="um" id="pid_${target}"><p>${check}<a class="xw1" href="forum.php?mod=forumdisplay&amp;fid=${fid}">Fictitious Board</a><span class="xw1">Fictitious Title</span>${links}</p><p><span class="xi2">Fictitious Author</span></p><div id="list_note_${target}">Fictitious message</div></div>`;
  return html(`<div id="ct"><div class="mn"><div class="mdcp"><ul class="tb cl"><li class="a"><a href="${href(route)}">Active queue</a></li></ul>
  <form method="post" action="${href(route)}"><input type="hidden" name="formhash" value="${token}">
  ${kind === "members" ? "" : `<select name="fid"><option value="${fid}" selected>Board</option></select>`}
  <select name="filter" id="filter"><option value="0"${filter === "0" ? " selected" : ""}>Pending</option><option value="1"${filter === "1" ? " selected" : ""}>Other</option></select></form>
  ${target ? `<form id="moderate" method="post" action="${href(route)}">
  ${kind === "members" ? "" : `<input type="hidden" name="formhash" value="${token}"><input type="hidden" name="fid" value="${fid}"><input type="hidden" name="posttableid" value="${kind === "replies" ? "0" : ""}">`}
  <input type="hidden" name="filter" value="${filter}">${row}</form>` : '<p class="emp">Sorry, no matching results found</p>'}
  ${number > 1 || next ? `<div class="pg"><strong>${number}</strong>${next ? `<a class="nxt" href="${href(queueURL(kind, fid, number+1))}">Next</a>` : ""}</div>` : ""}
  </div></div></div>`);
};
for (const kind of ["threads", "replies", "members"]) {
  const fid = kind === "members" ? "0" : "10";
  await scenario(`native ${kind} goes directly to its queue`, [reads(queueURL(kind, fid), queuePage({ kind, fid }))], async (client) => {
    const result = await client.readQueue(kind, fid, 1, native);
    outcome("queue")(result);
    assert.equal(result.page.items[0].id, "101");
    assert.deepEqual(result.page.items[0].actions, ["validate", "ignore"]);
  });
}
await scenario("absent delete control cannot dispatch", [reads(queueURL("members", "0"), queuePage({ kind: "members", fid: "0" }))], async (client) => {
  const result = await client.readQueue("members", "0", 1, native);
  outcome("queue")(result);
  assert.deepEqual(await client.moderateQueue(result.page, "101", "delete", "Reviewed", true), { kind: "refused", code: "queue-action-unavailable" });
});
await scenario("qualified empty pending queue", [reads(queueURL("threads", "10"), queuePage({ target: "" }))], async (client) => {
  const result = await client.readQueue("threads", "10", 1, native);
  outcome("queue")(result);
  assert.deepEqual(result.page.items, []);
});
await scenario("second queue page identifies its active page and served continuation", [reads(queueURL("threads", "10", 2), queuePage({ number: 2, next: true }))], async (client) => {
  const result = await client.readQueue("threads", "10", 2, native);
  outcome("queue")(result);
  assert.equal(result.page.number, 2);
  assert.equal(result.page.hasNext, true);
});
for (const [name, body, page = 1] of [
  ["wrong returned forum", queuePage({ fid: "11" })],
  ["out-of-board row", queuePage().replace("forumdisplay&amp;fid=10", "forumdisplay&amp;fid=11")],
  ["wrong pending filter", queuePage({ filter: "1", target: "" })],
  ["unestablished page number", queuePage({}), 2],
  ["unrelated continuation", queuePage({ next: true }).replace('page=2', 'page=3')],
  ["ambiguous empty state", queuePage({ target: "" }).replace("Sorry, no matching results found", "Other page")],
]) await scenario(name, [reads(queueURL("threads", "10", page), body)], async (client) => {
  outcome("invalid-response")(await client.readQueue("threads", "10", page, native));
});
await scenario("a queue login preserves native mode into the dashboard", [reads(queueURL("threads", "10"), loginPage("10")), loginPost("10", "", { response: { status: 302 } }), reads(home, dashboard())], async (client) => {
  const offered = await client.readQueue("threads", "10", 1, native);
  outcome("panel-login")(offered);
  outcome("dashboard")(await client.login(offered.form, password, true));
});
const xml = (fragment) => `<?xml version="1.0"?><root><![CDATA[${fragment}]]></root>`;
const xmlResponse = { response: { contentType: "text/xml" } };
const dialogURL = (kind, fid, decision, id = "101") => `${modcp}&action=moderate&op=${kind}${kind === "members" ? "" : `&posttableid=${kind === "replies" ? "0" : ""}`}&moderate%5B%5D=${id}&modact=${decision}&filter=0&dosubmit=1${kind === "members" ? "" : `&fid=${fid}`}&infloat=yes&handlekey=mods&inajax=1&ajaxtarget=fwin_content_mods`;
const submitURL = (kind, fid) => `${modcp}&action=moderate&op=${kind}&infloat=yes${kind === "members" ? "" : `&fid=${fid}`}&inajax=1`;
const queueAction = (kind) => `${modcp}&action=moderate&op=${kind}&infloat=yes`;
const freshToken = "feedbeef";
const confirmation = (kind, decision, id = "101", target = queueAction(kind)) => xml(`<div class="f_c"><h3 class="flb"><em id="return_mods">Review (1)</em></h3>
<form id="moderateform" method="post" action="${href(target)}" onsubmit="ajaxpost('moderateform', 'return_mods', 'return_mods', 'onerror');return false;">
<input type="hidden" name="formhash" value="${freshToken}"><input type="hidden" name="filter" value="0">
<input type="hidden" name="modact" value="${decision}"><input type="hidden" name="modsubmit" value="1">
${kind === "replies" ? '<input type="hidden" name="posttableid" value="0">' : ""}
<input type="hidden" name="handlekey" value="mods"><input type="hidden" name="moderate[]" value="${id}">
<textarea name="reason" id="reason"></textarea>
${kind === "members" ? '<input type="checkbox" name="sendemail" value="1">' : ""}
${decision === "delete" && kind !== "members" ? '<input type="checkbox" name="banuser"><input type="checkbox" name="userdelpost"><input type="checkbox" name="crimerecord">' : ""}
<button type="submit" name="modsubmit" id="modsubmit" value="true">Submit</button></form></div>`);
const receipt = (url, message = "Moderation processing completed") => xml(`<script type="text/javascript" reload="1">if(typeof succeedhandle_mods=='function') {succeedhandle_mods('${url}', '${message}', {});}</script>`);
const actionFields = (kind, decision, reason, id = "101") => ({ formhash: freshToken, filter: "0", modact: decision,
  modsubmit: "1", handlekey: "mods", "moderate[]": id, reason, ...(kind === "replies" && { posttableid: "0" }) });
const queue = queueURL("threads", "10");
const inspect = reads(dialogURL("threads", "10", "validate"), confirmation("threads", "validate"), xmlResponse);
const posted = writes(submitURL("threads", "10"), actionFields("threads", "validate", "Reviewed"), receipt(queue), xmlResponse);
const open = reads(queue, queuePage());
const emptyQueue = reads(queue, queuePage({ target: "" }));
const changedQueue = reads(queue, queuePage().replace("Fictitious message", "Edited message"));
async function verifyDecision(client, kind, fid, decision, expected) {
  const shown = await client.readQueue(kind, fid, 1, native);
  outcome("queue")(shown);
  outcome("not-confirmed")(await client.moderateQueue(shown.page, "101", decision, "Reviewed", false));
  const decided = await client.moderateQueue(shown.page, "101", decision, "Reviewed", true);
  assert.deepEqual(decided, expected);
  outcome("stale")(await client.moderateQueue(shown.page, "101", decision, "Reviewed", true));
}
const complete = { kind: "completed", confirmedIds: ["101"], remainingIds: [], unknownIds: [] };
for (const [label, refreshed] of [["the row changed", changedQueue], ["the row left the queue", emptyQueue]]) {
  await scenario(`${label} before the dialog sends no POST`, [open, refreshed],
    (client) => verifyDecision(client, "threads", "10", "validate", { kind: "refused", code: "queue-item-changed" }));
}
await scenario("thread verdict uses the native confirmation then one POST and readback", [open, open, inspect, posted, emptyQueue],
  (client) => verifyDecision(client, "threads", "10", "validate", complete));
for (const [kind, fid, decision] of [["replies", "10", "delete"], ["members", "0", "ignore"]]) {
  const url = queueURL(kind, fid);
  const scope = kind === "members" ? url : url.replace(`&fid=${fid}&filter=0`, `&filter=0&fid=${fid}`);
  const body = queuePage({ kind, fid }).replace("modact=validate", `modact=${decision === "delete" ? "delete" : "validate"}`);
  await scenario(`native ${kind} preserve scope and omit optional extra actions`, [reads(url, body), reads(url, body),
    reads(dialogURL(kind, fid, decision), confirmation(kind, decision), xmlResponse),
    writes(submitURL(kind, fid), actionFields(kind, decision, "Reviewed"), receipt(scope), xmlResponse),
    reads(url, queuePage({ kind, fid, target: "" }))],
    (client) => verifyDecision(client, kind, fid, decision, complete));
}
for (const [name, markup] of [
  ["another item", confirmation("threads", "validate", "102")],
  ["another decision", confirmation("threads", "ignore")],
  ["a different board", confirmation("threads", "validate", "101", `${queueAction("threads")}&fid=11`)],
  ["a checked side effect", confirmation("threads", "validate").replace('<textarea', '<input type="checkbox" checked name="banuser"><textarea')],
]) await scenario(`changed confirmation ${name} sends no POST`, [open, open, { ...inspect, body: markup }],
  (client) => verifyDecision(client, "threads", "10", "validate", { kind: "invalid-response" }));
for (const [name, effect] of [
  ["wrong forum receipt", { ...posted, body: receipt(queue.replace("fid=10", "fid=11")) }],
  ["wrong localized acknowledgement", { ...posted, body: receipt(queue, "Some other message") }],
  ["lost POST answer", { ...posted, drop: true }],
]) await scenario(`${name} is uncertain without retry`, [open, open, inspect, effect],
  (client) => verifyDecision(client, "threads", "10", "validate", { kind: "uncertain" }));
await scenario("item still pending is reported as remaining", [open, open, inspect, posted, open],
  (client) => verifyDecision(client, "threads", "10", "validate", { kind: "redrawn", confirmedIds: [], remainingIds: ["101"], unknownIds: [] }));
await scenario("remaining pages prevent an absence claim", [open, open, inspect, posted, reads(queue, queuePage({ target: "102", next: true }))],
  (client) => verifyDecision(client, "threads", "10", "validate", { kind: "uncertain", confirmedIds: [], remainingIds: [], unknownIds: ["101"] }));
const recycle = `${modcp}&action=recyclebinpost&fid=10`;
await scenario("native recycle-bin login keeps its mode through the follow-up", [reads(recycle, loginPage("10")), loginPost("10", "", { response: { status: 302 } }), reads(home, dashboard())], async (client) => {
  const offered = await client.readRecycleBin("posts", "10", 1, "native");
  outcome("panel-login")(offered);
  outcome("dashboard")(await client.login(offered.form, password, true));
});
const upstream = process.env.TSDM_MODCP_UPSTREAM;
if (upstream) {
  const hashes = {
    "modcp/menu_moderator.html": "e40d1ccce4d09fc81a7b3e5d3b6bbd6f7ebdc1a039d83ca87d3c2f02328418fd",
    "modcp/menu_supermod.html": "c7303f02729a29ab2936f200e1a9667a0614e9f33968e686bf23cb50d201c259",
    "modcp/review_list.html": "e7f6743cde5acfd184b8d668e37087156a636860189edcb7f02f3f019a17cb5c",
    "moderate/queue_login.html": "8b6b012205f91fc3ab5a881d2085f8379411af3aab5f168b1894c43df4d6f5ec",
    "moderate/queue_replies_empty.html": "a0c57ead5a1d3560ec90e78581287411cb501f18be72ec49d65ac0c9bd7c5222",
    "moderate/queue_result_succeed_ajax.xml": "605663969c2fc18efd3b54259195517de396e9c22f437f5ce37ca224e60ac467",
    "moderate/queue_threads.html": "f99518c1c36feca51f051b7afe058a5369094f4f5aab177e5fd58e70061494b9"
  };
  const pinned = (name) => {
    const bytes = readFileSync(join(upstream, "test/data", name));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), hashes[name], name);
    return bytes.toString("utf8");
  };
  await scenario("pinned TSDM Chinese dashboard exposes an empty note list", [reads(home, pinned("modcp/menu_moderator.html"))], async (client) => {
    const result = await client.readDashboard(native);
    outcome("dashboard")(result);
    assert.deepEqual(result.page.counts, { notes: 0, moderate: null });
    assert.deepEqual(result.page.notes, []);
  });
  await scenario("pinned TSDM dashboard records a privileged navigation variant", [reads(home, pinned("modcp/menu_supermod.html"))], async (client) => {
    const result = await client.readDashboard(native);
    outcome("dashboard")(result);
    assert.ok(result.page.native.navigation.some(({action}) => action === "announcement"));
  });
  await scenario("pinned TSDM queue scopes its login form to the board", [reads(queueURL("replies", "10"), pinned("moderate/queue_login.html"))], async (client) => {
    const result = await client.readQueue("replies", "10", 1, native);
    outcome("panel-login")(result);
    assert.equal(result.form.forumId, "10");
  });
  await scenario("pinned TSDM pending registrations expose the served deletion controls", [reads(queueURL("members", "0"), pinned("modcp/review_list.html"))], async (client) => {
    const result = await client.readQueue("members", "0", 1, native);
    outcome("queue")(result);
    assert.equal(result.page.items.length, 5);
    assert.ok(result.page.items.every((item) => item.actions.includes("delete")));
  });
  await scenario("pinned empty TSDM replies qualify in Chinese", [reads(queueURL("replies", "10"), pinned("moderate/queue_replies_empty.html"))], async (client) => {
    const result = await client.readQueue("replies", "10", 1, native);
    outcome("queue")(result);
    assert.deepEqual(result.page.items, []);
  });
  const id = "1234572";
  await scenario("pinned queue and native receipt support an exact thread journey", [reads(queue, pinned("moderate/queue_threads.html")), reads(queue, pinned("moderate/queue_threads.html")),
    reads(dialogURL("threads", "10", "validate", id), confirmation("threads", "validate", id), xmlResponse),
    writes(submitURL("threads", "10"), actionFields("threads", "validate", "Reviewed", id), pinned("moderate/queue_result_succeed_ajax.xml"), xmlResponse),
    reads(queue, queuePage({ target: "1234571" }))], async (client) => {
    const result = await client.readQueue("threads", "10", 1, native);
    outcome("queue")(result);
    assert.deepEqual(await client.moderateQueue(result.page, id, "validate", "Reviewed", true), { ...complete, confirmedIds: [id] });
  });
}
console.log(JSON.stringify({ cases: results.length, results }, null, 2));
