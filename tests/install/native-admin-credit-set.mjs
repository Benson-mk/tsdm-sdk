import assert from "node:assert/strict";
import { createNativeAdminClient } from "tsdm-sdk";

const origin = "https://forum.test";
const operator = { memberId: "701", continuity: "authorized-acp-1" };
const root = `${origin}/?app=admin&platform=system`;
const legacy = `${origin}/admin.php`;
const route = (action, entry = root) => `${entry}?${action}`;
const memberRoute = (operation, memberId = "702", entry = root) => route(`action=members&operation=${operation}&uid=${memberId}`, entry);
const editor = memberRoute("credit");
const escape = (literal) => literal.replaceAll("&", "&amp;");
const englishReceipt = "User credits edited successfully ";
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
function receipt({ entry = root, href = memberRoute("credit", "702", entry), caption = englishReceipt } = {}) {
  return shell(`<div class="infobox"><h4 class="infotitle2">${caption}</h4><p class="marginbot"><a class="lightlink" href="${escape(href)}">Proceed</a></p></div>`);
}
const get = (url, body, options = {}) => ({ url, body, status: 200, ...options });
const acp = (shape) => get(root, adminPage(shape));
const read = (shape) => get(editor, creditPage(shape));
const lookup = (name, shape = {}) => get(route(`action=members&operation=credit&${new URLSearchParams({ username: name })}`),
  creditPage({ action: memberRoute("credit", ""), log: route("action=logs&operation=credit&srch_uid=&frame=yes"), ...shape }));
const post = (body = receipt(), params = {}, url = editor) => ({
  url, method: "POST", body, status: 200,
  values: { formhash: "current_hash", scrolltop: "", anchor: "", "extcreditsnew[1]": "52", reason: "QA & review", reasonnotify: "1", creditsubmit: "Submit" }, ...params,
});
const start = [acp(), read()];
const fresh = [acp(), read({ hash: "current_hash" })];
const verified = [acp(), read({ balance: "52" })];
const intent = { balances: { 1: 52 }, reason: "QA & review", notify: true };
const results = [];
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
async function credits(client, grant = null) {
  const page = await client.readNativeAdminCredits(grant ?? await access(client), "702");
  assert.deepEqual(page, { kind: "native-admin-credits", memberId: "702", username: "Recipient", balances: { 1: 46, 2: -5 }, creditTypes: [
    { id: "1", title: "Coins", unit: "coins" }, { id: "2", title: "Stars", unit: "pts" },
  ] });
  return page;
}
await replay("native ACP reads targets and sets only the reviewed absolute balance with exact readback", [...start, ...fresh, post(), ...verified], async (client) => {
  const page = await credits(client);
  assert.deepEqual(await client.setNativeAdminCredits(page, intent, false), declined);
  assert.deepEqual(await client.setNativeAdminCredits({ ...page }, intent, true), invalid);
  const outcome = await client.setNativeAdminCredits(page, intent, true);
  assert.equal(outcome.kind, "native-credits-verified");
  assert.deepEqual(outcome.changed, ["1"]);
  assert.deepEqual(outcome.page.balances, { 1: 52, 2: -5 });
  assert.deepEqual(await client.setNativeAdminCredits(page, intent, true), invalid);
});
await replay("a username-bound credit change opens the exact UID editor before review and posts only there", [
  acp(), lookup("recipient", { balance: "8" }), read(), ...fresh, post(), ...verified,
], async (client) => {
  const page = await client.readNativeAdminCredits(await access(client), { username: "recipient" });
  assert.equal(page.memberId, "702");
  assert.equal(page.username, "Recipient");
  assert.equal(page.balances[1], 46);
  const result = await client.setNativeAdminCredits(page, intent, true);
  assert.equal(result.kind, "native-credits-verified");
  assert.equal(result.page.balances[1], 52);
});
await replay("an encoded username stays one native lookup parameter", [
  acp(), lookup("片翼 & 秋", { username: "片翼 &amp; 秋" }), read({ username: "片翼 &amp; 秋" }),
], async (client) => {
  const page = await client.readNativeAdminCredits(await access(client), { username: "片翼 & 秋" });
  assert.equal(page.username, "片翼 & 秋");
  assert.equal(page.memberId, "702");
});
await replay("a mismatched credit lookup username opens no exact editor", [acp(), lookup("Other")], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), { username: "Other" }), malformed);
});
await replay("a credit lookup with conflicting member identities opens no exact editor", [
  acp(), { ...lookup("Recipient"), body: lookup("Recipient").body.replace(
    " Edit Credits</h3>", ` Edit Credits <a class="parent" href="${escape(memberRoute("edit", "704"))}">Recipient</a></h3>`),
  },
], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), { username: "Recipient" }), malformed);
});
await replay("a different operation cannot provide the credit lookup identity", [
  acp(), lookup("Recipient", { action: memberRoute("group") }),
], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), { username: "Recipient" }), malformed);
});
await replay("invalid credit lookup shapes make no target request and the UID object uses the original path", [
  acp(), read(),
], async (client) => {
  const grant = await access(client);
  for (const target of [null, 702, { username: "" }, { username: "Recipient\n" }, { memberId: "702", username: "Recipient" }])
    assert.deepEqual(await client.readNativeAdminCredits(grant, target), invalid);
  assert.equal((await client.readNativeAdminCredits(grant, { memberId: "702" })).memberId, "702");
});
await replay("a credit lookup uses the stock missing-member refusal under the original grant", [
  acp(), { ...lookup("Missing"), body: shell('<div class="infobox"><h4 class="infotitle3">Specified user does not exist</h4></div>') },
], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), { username: "Missing" }), { kind: "refused", code: "member" });
});
await replay("the pinned Chinese ACP receipt supports a signed credit value", [
  ...start, ...fresh, post(receipt({ caption: "用户积分编辑成功 " }), { values: {
    formhash: "current_hash", scrolltop: "", anchor: "", "extcreditsnew[2]": "-9", reason: "", reasonnotify: "0", creditsubmit: "Submit",
  } }), acp(), read({ otherBalance: "-9" }),
], async (client) => {
  const result = await client.setNativeAdminCredits(await credits(client), { balances: { 2: -9 } }, true);
  assert.equal(result.kind, "native-credits-verified");
  assert.deepEqual(result.changed, ["2"]);
  assert.deepEqual(result.page.balances, { 1: 46, 2: -9 });
});
await replay("the legacy ACP action shape discovered from the served frame supports the same credit workflow", [
  get(legacy, adminPage({ entry: legacy })), get(memberRoute("credit", "702", legacy), creditPage({ entry: legacy })),
], async (client) => {
  const grant = await access(client, legacy);
  await credits(client, grant);
});
await replay("ACP entry accepts the stock post-login URL and a same-origin avatar UID", [
  get(`${root}?`, adminPage({ avatar: '<img class="avt user_avatar" src="/avatar.php?uid=701&amp;size=middle">' })), read(),
], async (client) => {
  const grant = await access(client, `${root}?`);
  await credits(client, grant);
});
await replay("the editor submits multiple changed currencies together and verifies the whole balance vector", [
  ...start, ...fresh, post(receipt(), { values: {
    formhash: "current_hash", scrolltop: "", anchor: "", "extcreditsnew[1]": "52", "extcreditsnew[2]": "-9", reason: "", reasonnotify: "0", creditsubmit: "Submit",
  } }), acp(), read({ balance: "52", otherBalance: "-9" }),
], async (client) => {
  const outcome = await client.setNativeAdminCredits(await credits(client), { balances: { 1: 52, 2: -9 } }, true);
  assert.equal(outcome.kind, "native-credits-verified");
  assert.deepEqual(outcome.changed, ["1", "2"]);
  assert.deepEqual(outcome.page.balances, { 1: 52, 2: -9 });
});
await replay("an already current balance results in a verified no-op without a POST", [...start, ...fresh], async (client) => {
  const page = await credits(client);
  const outcome = await client.setNativeAdminCredits(page, { balances: { 1: 46 } }, true);
  assert.equal(outcome.kind, "native-credits-verified");
  assert.deepEqual(outcome.changed, []);
  assert.deepEqual(outcome.page.balances, page.balances);
});
await replay("access rejects an off-origin location or an effectful panel URL before a request", [], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess("https://elsewhere.test/admin.php"), invalid);
  assert.deepEqual(await client.readNativeAdminAccess(`${root}&action=logout`), invalid);
  assert.deepEqual(await client.readNativeAdminAccess(`${origin}:444/admin.php`), invalid);
});
await replay("an unbound host jar cannot issue an ACP request", [], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(root), { kind: "refused", code: "admin_identity_unverified" });
}, { bound: false });
await replay("access reports an ACP login form", [get(root, '<form id="loginform"><input name="password" type="password"></form>')], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(root), { kind: "refused", code: "admin_login" });
});
for (const [label, html] of [
  ["a different operator UID", adminPage({ uid: "711" })],
  ["a frame without a qualified UID", adminPage({ avatar: '<img class="avt user_avatar" src="noavatar.svg">' })],
  ["an off-origin dispatch link", adminPage({ logout: "https://elsewhere.test/admin.php?action=logout" })],
  ["ordinary authenticated forum markup", '<div id="um"><strong>Operator</strong></div>'],
]) await replay(`access rejects ${label}`, [get(root, html)], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(root), malformed);
});
for (const [label, shape] of [
  ["a conflicting action UID", { action: memberRoute("credit", "703") }],
  ["an unrelated member heading", { identity: memberRoute("edit", "703") }],
  ["a conflicting member credit log", { log: route("action=logs&operation=credit&srch_uid=703&frame=yes") }],
  ["a mismatched platform action", { action: editor.replace("system?action=members", "plugin?action=members") }],
  ["a duplicate target UID", { action: `${editor}&uid=702` }],
  ["an invalid signed credit", { balance: "1.5" }],
  ["an unsolicited form field", { extra: '<input type="hidden" name="uid" value="703">' }],
  ["an external associated field", { outside: '<input form="cpform" name="uid" value="703">' }],
  ["a disabled advertised currency", { disabled: true }],
]) await replay(`credit editor rejects ${label}`, [acp(), read(shape)], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), "702"), malformed);
});
await replay("credit reads require a genuine ACP session and a canonical UID", [acp()], async (client) => {
  const grant = await access(client);
  assert.deepEqual(await client.readNativeAdminCredits({ ...grant }, "702"), invalid);
  assert.deepEqual(await client.readNativeAdminCredits(grant, "702,703"), invalid);
});
await replay("the exact editor refuses a session that lost ACP access", [acp(), get(editor, '<form id="loginform"></form>')], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), "702"), { kind: "refused", code: "admin_login" });
});
await replay("credit reads preserve an explicit localized ACP permission refusal", [
  acp(), get(editor, shell('<div class="infobox"><h4 class="infotitle3">抱歉，您无权使用此功能</h4></div>')),
], async (client) => {
  assert.deepEqual(await client.readNativeAdminCredits(await access(client), "702"), { kind: "refused", code: "admin_noperm" });
});
await replay("native credit writes respect the forum refusal even when the editor offered a submit control", [
  ...start, ...fresh, post(shell('<div class="infobox"><h4 class="infotitle3">Sorry, you do not have permission to use this feature</h4></div>')),
], async (client) => {
  assert.deepEqual(await client.setNativeAdminCredits(await credits(client), intent, true), { kind: "refused", code: "admin_noperm" });
});
await replay("a credit write rejects invalid IDs, bounds and notice options before preflight", start, async (client) => {
  const page = await credits(client);
  for (const bad of [{balances:{3:1}}, {balances:{1:2147483648}}, {balances:{1:1.5}}, {balances:{}}, {balances:{1:52},notify:1}])
    assert.deepEqual(await client.setNativeAdminCredits(page, bad, true), invalid);
});
await replay("a renewed login invalidates a prior ACP credit view", start, async (client, renew) => {
  const page = await credits(client);
  renew();
  assert.deepEqual(await client.setNativeAdminCredits(page, intent, true), { kind: "session-changed" });
});
for (const [label, preflight] of [
  ["the account changed", [acp({ uid: "703" })]],
  ["the stored balance changed", [acp(), read({ balance: "47" })]],
  ["an unselected currency changed", [acp(), read({ otherBalance: "-6" })]],
  ["the currency terms changed", [acp(), read({ unit: "other" })]],
  ["the member display identity changed", [acp(), read({ username: "Renamed" })]],
]) await replay(`no credit POST when ${label}`, [...start, ...preflight], async (client) => {
  assert.deepEqual(await client.setNativeAdminCredits(await credits(client), intent, true), stale);
});
for (const [label, delivery] of [
  ["a no-op despite the success caption", [post(), acp(), read()]],
  ["an unselected balance changed", [post(), acp(), read({ balance: "52", otherBalance: "-4" })]],
  ["a different readback UID", [post(), acp(), read({ identity: memberRoute("edit", "703") })]],
  ["post-dispatch ACP view leading to login", [post(), get(root, '<form id="loginform"></form>')]],
  ["a different next action", [post(receipt({ href: memberRoute("credit", "703") }))]],
  ["an off-origin continuation", [post(receipt({ href: "https://elsewhere.test/admin.php" }))]],
  ["a generic HTML page", [post(shell("OK"))]],
  ["a followed redirect", [post(receipt(), { responseURL: root, redirect: "followed" })]],
  ["transport loss", [post(receipt(), { drop: true })]],
]) await replay(`credit POST is uncertain with ${label}`, [...start, ...fresh, ...delivery], async (client) => {
  const page = await credits(client);
  assert.deepEqual(await client.setNativeAdminCredits(page, intent, true), uncertain);
  assert.deepEqual(await client.setNativeAdminCredits(page, intent, true), invalid);
});
console.log(JSON.stringify({ cases: results.length, results }));
