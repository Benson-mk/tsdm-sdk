import assert from "node:assert/strict";
import * as sdk from "tsdm-sdk";
const { createNativeAdminClient } = sdk;
for (const internal of ["createNativeAdminCreditRewards", "readRewardLedger", "nativeCreditInteger", "sameCreditEditor"])
  assert.equal(Object.hasOwn(sdk, internal), false);

const origin = "https://forum.test";
const operator = { memberId: "701", continuity: "authorized-acp-1" };
const root = `${origin}/?app=admin&platform=system`;
const route = (action, entry = root) => `${entry}?${action}`;
const memberRoute = (operation, memberId = "702", entry = root) => route(`action=members&operation=${operation}&uid=${memberId}`, entry);
const editor = memberRoute("credit");
const escape = (literal) => literal.replaceAll("&", "&amp;");
const declined = { kind: "not-confirmed" };
const invalid = { kind: "invalid-input" };
const malformed = { kind: "invalid-response" };
const stale = { kind: "stale" };
const uncertain = { kind: "uncertain", operation: "native-credit-set" };

function adminPage({ entry = root, uid = "701", label = "Operator", avatar = `<img class="_avt avt user_avatar" data-uid="${uid}" data-size="middle">`, logout = route("action=logout", entry) } = {}) {
  return `<html><body><nav><ul id="leftmenu"></ul></nav><div id="frameuinfo">
    <p class="greet"><em>${label}</em><br>Administrator</p>${avatar}</div>
    <div id="frameuinfo_menu" style="display:none"><a class="dzlogout y" target="_top" href="${escape(logout)}">Logout</a></div>
    <iframe id="main" name="main" class="mainframe" src="${escape(route("action=index&blank", entry))}"></iframe></body></html>`;
}
const shell = (markup) => `<html><body><div class="container" id="cpcontainer">${markup}</div></body></html>`;
function creditPage({ entry = root, memberId = "702", username = "Recipient", balance = "46", otherBalance = "-5", title = "Stars", unit = "pts", hash = "fixture_hash", action = memberRoute("credit", memberId, entry), identity = memberRoute("edit", memberId, entry), extra = "", outside = "", disabled = false, log = route(`action=logs&operation=credit&srch_uid=${memberId}&frame=yes`, entry) } = {}) {
  const titles = ["User group credit range", "Credits", "Coins", title, ...Array.from({ length: 6 }, (_, index) => `extcredits${index + 3}`)];
  const cells = ["0~100", '<input type="text" name="jscredits" id="jscredits" value="90" disabled>',
    `<input type="text" name="extcreditsnew[1]" id="extcreditsnew[1]" value="${balance}"${disabled ? " disabled" : ""}> coins`,
    `<input type="text" name="extcreditsnew[2]" id="extcreditsnew[2]" value="${otherBalance}"> ${unit}`,
    ...Array(6).fill('<input type="text" value="N/A" disabled>')];
  return shell(`<div class="itemtitle"><div class="titlerow"><h3> <a class="parent" href="${escape(route("action=members&operation=list", entry))}">Members</a>
    <em>»</em> <a class="parent" href="${escape(identity)}">${username}</a> <em>»</em> Edit Credits</h3></div></div>
    <div class="cpcontainer"><form id="cpform" name="cpform" method="post" action="${escape(action)}">
    <input type="hidden" name="formhash" value="${hash}"><input type="hidden" name="scrolltop" value=""><input type="hidden" name="anchor" value="">
    <div class="dbox"><div class="boxheader"><em class="right"><a href="${escape(log)}" target="_blank">Credit logs</a></em>User Group: Member</div>
    <div class="boxbody"><table class="tb tb2"><tr class="header">${titles.map((caption) => `<th>${caption}</th>`).join("")}</tr>
    <tr class="hover">${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr></table></div></div>
    <table class="tb tb2"><tr><td><textarea name="reason" id="reason"></textarea></td></tr>
    <tr><td><ul><li><input type="radio" name="reasonnotify" value="1"> Yes</li><li class="checked"><input type="radio" name="reasonnotify" value="0" checked> No</li></ul></td></tr>
    <tr><td><div class="fixsel"><input type="submit" name="creditsubmit" id="submit_creditsubmit_abcd" value="Submit"></div></td></tr></table>${extra}</form></div>${outside}`);
}
const get = (url, body, options = {}) => ({ url, body, status: 200, ...options });
const acp = (shape) => get(root, adminPage(shape));
const read = (shape) => get(editor, creditPage(shape));
const rewardUncertain = { kind: "uncertain", operation: "native-credit-reward" };
const rewardDeltas = Object.freeze({ 1: 6, 2: -4 });
const rewardQuery = "action=members&operation=reward&uid=702%2C703&tablename=master";
const second = (shape) => get(memberRoute("credit", "703"), creditPage({ memberId: "703", username: "Second", balance: "8", ...shape }));
const rewardFields = (hash) => `<input type="hidden" name="formhash" value="${hash}">
<input type="hidden" name="scrolltop" value=""><input type="hidden" name="anchor" value="">`;
function rewardPreview({ count = 2, action = route(rewardQuery), hash = "review_hash", extra = "", reset = false } = {}) {
  const columns = ["Coins", "Stars", ...Array.from({ length: 6 }, (_, index) => `extcredits${index + 3}`)];
  const additions = columns.map((_, index) => index < 2
    ? `<td><input type="text" name="addextcredits[${index + 1}]" value="0"> ${index === 0 ? "coins" : "pts"}</td>`
    : '<td><input type="text" value="N/A" disabled></td>').join("");
  const resets = columns.map((_, index) => index < 2
    ? `<td><input type="checkbox" name="resetextcredits[${index + 1}]" value="1" disabled></td>`
    : '<td><input type="checkbox" disabled></td>').join("");
  return get(route(`${rewardQuery}&submit=yes`), shell(`<div id="searchmembers" style="display: none"><form id="cpform" name="cpform" method="post" action="${escape(route("action=members&operation=reward"))}">${rewardFields(hash)}<input type="text" name="uid" value="702,703"></form></div>
  <div id="reward"><form id="cpform" name="cpform" method="post" action="${escape(action)}">${rewardFields(hash)}
  <div class="dbox"><div class="boxbody"><div class="drow"><div class="dcol">Reward/Punish Members</div><div class="dcol">A total of <strong>${count}</strong> eligible users were found<a href="###" class="act">Search Again</a></div></div></div></div>
  <div class="dbox"><div class="boxbody"><table class="tb tb2"><tr class="header"><th>Credit Name</th>${columns.map((title) => `<th>${title}</th>`).join("")}</tr>
  <tr class="hover"><td><input type="radio" name="updatecredittype" id="updatecredittype0" value="0"${reset ? "" : " checked"}><label for="updatecredittype0">Reward/Punishment Value</label></td>${additions}</tr>
  <tr class="hover"><td><input type="radio" name="updatecredittype" id="updatecredittype1" value="1"${reset ? " checked" : ""}><label for="updatecredittype1">Credit Reset</label></td>${resets}</tr></table></div></div>
  <div id="messagebody" style="display: none"><table class="tb tb2"><tr><td><input type="text" name="subject" value=""></td></tr><tr><td><textarea name="message"></textarea></td></tr>
  <tr><td><input type="radio" name="notifymembers" value="email"><input type="radio" name="notifymembers" value="notice"><input type="radio" name="notifymembers" value="pm" checked></td></tr>
  <tr><td><input type="radio" name="posttype" value="0" checked><input type="radio" name="posttype" value="1"></td></tr><tr><td><input type="radio" name="system" value="1"><input type="radio" name="system" value="0" checked></td></tr>
  <tr><td><input type="text" name="pertask" value="100"></td></tr></table></div>
  <table class="tb tb2"><tr><td><input type="submit" name="rewardsubmit" value="Submit"><input type="checkbox" name="notifymember" value="1"></td></tr></table>${extra}</form></div>`));
}
function rewardLog(memberId, { rows = [], visibleUid = memberId, selectedOperation = "RPR", paging = false } = {}) {
  const username = memberId === "702" ? "Recipient" : "Second";
  const action = route("action=logs&operation=credit");
  const data = rows.map(({ date = "2026-12-11 20:40:00", update, after, rowUid = memberId }) => `<tr class="hover">
  <td class="bold"><a href="home.php?mod=space&amp;uid=${rowUid}" target="_blank">${username}</td>
  <td>${date}</td><td>Backend Credit Reward/Penalty</td><td>${update}</td><td>${after}</td><td>Backend credit reward/penalty operation</td>
  <td><a href="home.php?mod=space&amp;uid=${rowUid}&amp;do=profile" target="_blank">User UID:${rowUid}</a>&nbsp;&nbsp;<a href="${escape(`${action}&srch_rtype=member&srch_rid=${rowUid}`)}" target="_blank">Same Info</a></td></tr>`).join("");
  return get(`${action}&srch_uid=${memberId}&frame=yes&srch_operation=RPR`, shell(`<form id="cpform" name="cpform" method="post" action="${escape(action)}">${rewardFields("log_hash")}
  <table class="tb tb2"><tr><td><input name="srch_uid" type="text" value="${visibleUid}"><input name="srch_username" type="text" value="">
  <select name="srch_operation"><option>All</option><option value="RPR"${selectedOperation === "RPR" ? " selected" : ""}>Admin CP Credit Reward/Penalty</option><option value="RPZ"${selectedOperation === "RPZ" ? " selected" : ""}>Reset</option></select>
  <input name="srch_starttime" type="text" value=""><input name="srch_endtime" type="text" value=""><input name="srch_rid" type="text" value="">
  <select name="srch_rtype"><option value="">All</option></select><select name="income"><option>All</option></select><select name="exttype"><option>All</option><option value="1">Coins</option><option value="2">Stars</option></select>
  <input name="perpage" type="text" value="50"><input name="srchlogbtn" type="submit" value="Search"></td></tr></table>
  <table class="tb tb2"><tr class="header hover">${["Username", "Time", "Type", "Credit Change", "After Change", "Detail", "Related ID"].map(title => `<td>${title}</td>`).join("")}</tr>${data}
  <tr><td colspan="15">${paging ? '<div class="cuspages right"><div class="pg"><a href="?page=2">2</a></div></div>' : ""}<div class="fixsel"></div></td></tr></form>`));
}
const oldLog = { date: "2026-12-11 18:20:00", update: "Coins+6coins&nbsp;Stars-4pts&nbsp;", after: "Coins 46coins&nbsp;Stars -5pts&nbsp;" };
const newLog = (coins) => ({ update: "Coins+6coins&nbsp;Stars-4pts&nbsp;", after: `Coins ${coins}coins&nbsp;Stars -9pts&nbsp;` });
const rewardRead = [acp(), read(), second()];
const rewardBasis = [rewardPreview(), rewardLog("702", { rows: [oldLog] }), rewardLog("703")];
const rewardRecheck = [acp(), rewardPreview({ hash: "reward_post_hash" }), read(), second(),
  rewardLog("702", { rows: [oldLog] }), rewardLog("703")];
const rewardPost = (params = {}) => ({
  ...get(route(rewardQuery), shell('<div class="infobox"><h3>Discuz Message</h3><h4 class="infotitle2">User credit reward/penalty executed successfully</h4></div>')),
  method: "POST",
  values: { formhash: "reward_post_hash", scrolltop: "", anchor: "", rewardsubmit: "Submit", updatecredittype: "0",
    "addextcredits[1]": "6", "addextcredits[2]": "-4" }, ...params,
});
const rewardReadback = [acp(), read({ balance: "52", otherBalance: "-9" }), second({ balance: "14", otherBalance: "-9" }),
  rewardLog("702", { rows: [newLog(52), oldLog] }), rewardLog("703", { rows: [newLog(14)] })];
const results = [];
async function replay(description, steps, verify) {
  let session = operator;
  let fault;
  const requests = [];
  const client = createNativeAdminClient({ origin, session: () => session,
    separateAdminCookieBound: (active) => active.memberId === operator.memberId && active.continuity === operator.continuity, transport: { async request(url, spec) {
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
      if (step.values) {
        const form = new URLSearchParams(spec.body);
        assert.equal(form.size, Object.keys(step.values).length);
        assert.deepEqual(Object.fromEntries(form), step.values);
      } else assert.equal(spec.body, undefined);
    } catch (error) { fault = error; throw error; }
    if (step.pause) await step.pause();
    if (step.drop) throw new Error("Synthetic loss");
    return { status: step.status, url: step.responseURL ?? url, redirect: step.redirect ?? "none", contentType: step.type ?? "text/html", body: step.body };
  } } });
  for (const internal of ["owns", "read", "matches", "isInteger"])
    assert.equal(Object.hasOwn(client, internal), false);
  try { await verify(client, () => { session = { ...operator, continuity: "different" }; }); }
  catch (error) { throw fault ?? error; }
  if (fault) throw fault;
  assert.equal(requests.length, steps.length, description);
  results.push({ description, requests });
}
async function access(client, url = root) {
  const grant = await client.readNativeAdminAccess(url);
  assert.deepEqual(grant, { kind: "native-admin-access", memberId: "701", username: "Operator" });
  return grant;
}
async function rewardInputs(client) {
  const grant = await access(client);
  const members = [await client.readNativeAdminCredits(grant, "702"), await client.readNativeAdminCredits(grant, "703")];
  assert.ok(members.every(({ kind }) => kind === "native-admin-credits"));
  return { grant, members };
}
async function prepareReward(client) {
  const { grant, members } = await rewardInputs(client);
  return client.prepareNativeAdminCreditReward(grant, members, rewardDeltas);
}
await replay("batch reward observes native signed increments for both reviewed members with one effect", [
  ...rewardRead, ...rewardBasis, ...rewardRecheck, rewardPost(), ...rewardReadback,
], async (client) => {
  const plan = await prepareReward(client);
  assert.equal(plan.kind, "native-admin-credit-reward");
  assert.deepEqual(plan.members.map(({ memberId }) => memberId), ["702", "703"]);
  assert.deepEqual(plan.deltas, rewardDeltas);
  assert.deepEqual(await client.applyNativeAdminCreditReward(plan, false), declined);
  assert.deepEqual(await client.applyNativeAdminCreditReward({ ...plan }, true), invalid);
  const outcome = await client.applyNativeAdminCreditReward(plan, true);
  assert.equal(outcome.kind, "native-credit-reward-observed");
  assert.deepEqual(outcome.members.map(({ balances }) => balances), [{ 1: 52, 2: -9 }, { 1: 14, 2: -9 }]);
  assert.deepEqual(await client.applyNativeAdminCreditReward(plan, true), invalid);
});
await replay("batch reward rejects forged or duplicate recipients and invalid or overflowing amounts", rewardRead, async (client) => {
  const { grant, members } = await rewardInputs(client);
  const prepare = (pages, amounts) => client.prepareNativeAdminCreditReward(grant, pages, amounts);
  assert.deepEqual(await prepare([{ ...members[0] }, members[1]], rewardDeltas), invalid);
  assert.deepEqual(await prepare([members[0], , members[1]], rewardDeltas), invalid);
  assert.deepEqual(await prepare([members[0], members[0]], rewardDeltas), invalid);
  assert.deepEqual(await prepare(members, { 1: 2147483647 }), invalid);
  assert.deepEqual(await prepare(members, { 1: 0 }), invalid);
  assert.deepEqual(await prepare(members, { 3: 1 }), invalid);
  assert.deepEqual(await prepare(members, { 1: 1.5 }), invalid);
});
for (const [description, step] of [
  ["wrong eligible count", rewardPreview({ count: 3 })],
  ["different UID set", rewardPreview({ action: route(rewardQuery.replace("703", "704")) })],
  ["broader filters", rewardPreview({ action: route(`${rewardQuery}&groupid=4`) })],
  ["alternate storage", rewardPreview({ action: route(rewardQuery.replace("master", "archive")) })],
  ["preselected reset mode", rewardPreview({ reset: true })],
  ["unknown successful control", rewardPreview({ extra: '<input type="hidden" name="conditions" value="opaque">' })],
]) await replay(`batch reward refuses a preview with ${description}`, [...rewardRead, step], async (client) => {
  assert.deepEqual(await prepareReward(client), malformed);
});
for (const [description, ledger] of [
  ["a different member", rewardLog("702", { visibleUid: "703" })],
  ["an unselected RPR filter", rewardLog("702", { selectedOperation: "RPZ" })],
  ["an incomplete first page", rewardLog("702", { paging: true })],
]) await replay(`batch reward leaves an unqualified baseline for ${description} unsent`, [
  ...rewardRead, rewardPreview(), ledger,
], async (client) => assert.deepEqual(await prepareReward(client), malformed));
await replay("batch reward refuses a changed recipient count during the preflight", [
  ...rewardRead, ...rewardBasis, acp(), rewardPreview({ count: 1 }),
], async (client) => assert.deepEqual(await client.applyNativeAdminCreditReward(await prepareReward(client), true), stale));
await replay("batch reward refuses changed displayed balances during the preflight", [
  ...rewardRead, ...rewardBasis, acp(), rewardPreview(), read({ balance: "47" }),
], async (client) => assert.deepEqual(await client.applyNativeAdminCreditReward(await prepareReward(client), true), stale));
await replay("batch reward refuses ledger activity that changed between review and preflight", [
  ...rewardRead, ...rewardBasis, ...rewardRecheck.slice(0, 4), rewardLog("702", { rows: [newLog(52), oldLog] }),
], async (client) => assert.deepEqual(await client.applyNativeAdminCreditReward(await prepareReward(client), true), stale));
await replay("batch reward binds the plan to the original operator session", [
  ...rewardRead, ...rewardBasis,
], async (client, changeSession) => {
  const plan = await prepareReward(client);
  changeSession();
  assert.deepEqual(await client.applyNativeAdminCreditReward(plan, true), { kind: "session-changed" });
});
await replay("batch reward marks a lost write response uncertain and never retries", [
  ...rewardRead, ...rewardBasis, ...rewardRecheck, rewardPost({ drop: true }),
], async (client) => {
  const plan = await prepareReward(client);
  assert.deepEqual(await client.applyNativeAdminCreditReward(plan, true), rewardUncertain);
  assert.deepEqual(await client.applyNativeAdminCreditReward(plan, true), invalid);
});
for (const [description, secondLog] of [
  ["no new ledger row", rewardLog("703")],
  ["two new matching rows", rewardLog("703", { rows: [newLog(14), newLog(14)] })],
  ["a mismatched signed delta", rewardLog("703", { rows: [{ ...newLog(14), update: "Coins+6coins&nbsp;Stars+4pts&nbsp;" }] })],
  ["a wrong ledger row UID", rewardLog("703", { rows: [{ ...newLog(14), rowUid: "704" }] })],
]) await replay(`batch reward reports uncertainty for ${description} after a successful receipt`, [
  ...rewardRead, ...rewardBasis, ...rewardRecheck, rewardPost(), ...rewardReadback.slice(0, -1), secondLog,
], async (client) => assert.deepEqual(await client.applyNativeAdminCreditReward(await prepareReward(client), true), rewardUncertain));
await replay("batch reward reports uncertainty if any member balance failed to change", [
  ...rewardRead, ...rewardBasis, ...rewardRecheck, rewardPost(), acp(), read({ balance: "52", otherBalance: "-9" }), second(),
], async (client) => assert.deepEqual(await client.applyNativeAdminCreditReward(await prepareReward(client), true), rewardUncertain));
console.log(JSON.stringify({ cases: results.length, results }));
