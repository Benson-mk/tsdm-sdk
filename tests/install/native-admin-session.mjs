import assert from "node:assert/strict";
import { createNativeAdminClient } from "tsdm-sdk";

const origin = "https://forum.test";
const entry = `${origin}/?app=admin`;
const explicit = `${origin}/index.php?app=admin&platform=system`;
const bridge = `${origin}/admin.php`;
const home = `${origin}/home.php?mod=spacecp`;
const owner = Object.freeze({ memberId: "701", continuity: "fixture-forum-session" });
const pass = "synthetic & test password";
const grant = { kind: "native-admin-access", memberId: "701", username: "Operator" };
const invalid = { kind: "invalid-input" };
const malformed = { kind: "invalid-response" };
const stale = { kind: "stale" };
const confirm = { kind: "not-confirmed" };
const signedOut = { kind: "native-admin-closed", memberId: "701" };
const uncertain = (effect) => ({ kind: "uncertain", operation: `native-admin-${effect}` });
const escape = (literal) => literal.replaceAll("&", "&amp;");
const loginAction = (url) => new URL(url).pathname === "/" ? `${origin}/?app=admin&platform=system?app=admin`
  : `${new URL(url).origin}${new URL(url).pathname}?app=admin&platform=system?`;
const dispatch = (url, action) => `${new URL(url).origin}${new URL(url).pathname}?app=admin&platform=system?action=${action}`;
const logout = (url = entry) => dispatch(url, "logout");
const questions = ["Mother's Name", "Grandfather's Name", "Father's Birth City", "Name of One of Your Teachers",
  "Your Personal Computer Model", "Your Favorite Restaurant Name", "Last 4 Digits of Driver License"];

function loginPage(url, { uid = "701", username = "Operator", alternate = false, hint = "No Security Question",
  action = loginAction(url), sid = "first_sid", formhash = "first_hash", qr = false, extra = "", outside = "", password = "" } = {}) {
  const displayedAccount = alternate
    ? `<select name="admin_type" onchange="showUsername()"><option value="${uid}">${username}</option><option value="0">Other User Login</option></select>`
    : `<h1>${username}</h1>`;
  const hidden = `<input type="hidden" name="sid" value="${sid}"><input type="hidden" name="frames" value="yes">
    <input type="hidden" name="formhash" value="${formhash}"><input type="hidden" name="qrcodeReturnCode" value="" id="qrcodeReturnCode">`;
  const passwordControls = `${displayedAccount}<input type="text" id="admin_username" name="admin_username" style="display: none">
    <input type="password" name="admin_password" autocomplete="off" ${password}>
    <p>Security Question</p><select id="questionid" name="admin_questionid" class="loginqa">
    <option value="0">${hint}</option>${questions.map((title, index) => `<option value="${index + 1}">${title}</option>`).join("")}</select>
    <input type="text" name="admin_answer" class="loginqa" autocomplete="off"><button type="submit">Submit</button>`;
  return `<html><head><title>Login to Admin CP</title></head><body><div class="container"><div class="intro"><h3>Fixture Admin CP</h3></div>
    <form method="post" name="login" autocomplete="off" id="loginform" class="loginbox" action="${escape(action)}">
    ${hidden}${qr ? "" : passwordControls}${extra}</form></div>${qr ? '<div id="qrcodebox">Scan</div>' : ""}${outside}</body></html>`;
}
function adminPage(url, { uid = "701", username = "Operator", destination = logout(url), avatar } = {}) {
  return `<html><body><ul id="leftmenu"></ul><div id="frameuinfo"><p class="greet"><em>${username}</em></p>
  ${avatar ?? `<img class="_avt avt user_avatar" data-uid="${uid}" data-size="middle">`}</div>
  <div id="frameuinfo_menu" style="display:none"><a class="dzlogout y" target="_top" href="${escape(destination)}">Logout</a></div>
  <iframe id="main" name="main" class="mainframe" src="${escape(dispatch(url, "index"))}&blank"></iframe></body></html>`;
}
function sitePage({ uid = "701", username = "Operator", scriptUid = uid } = {}) {
  return `<html><head><script>var discuz_uid = '${scriptUid}';</script></head><body><div id="um">
  <p><strong class="vwmy"><a href="home.php?mod=space&amp;uid=${uid}">${username}</a></strong></p></div></body></html>`;
}
const get = (url, body, options = {}) => ({ url, body, status: 200, ...options });
const prompt = (url = entry, shape = {}) => get(url, loginPage(url, shape));
const acp = (url = entry, shape = {}) => get(url, adminPage(url, shape));
const forum = (shape) => get(home, sitePage(shape));
const expired = (url = entry) => get(url, '<html><body><div class="container loginbox"><span><b>Admin CP (or this operation) is not available for the current account</b><br><br>Please log in again with an account that has permission</span></div></body></html>');
const denied = (url) => get(url, '<html><div id="cpcontainer"><div class="infobox"><h4 class="infotitle3">Sorry, you do not have permission to use this feature</h4></div></div></html>');
const credentialFields = (question = ["0", ""], alternate = false) => [
  ["sid", "next_sid"], ["frames", "yes"], ["formhash", "next_hash"], ["qrcodeReturnCode", ""],
  ...(alternate ? [["admin_type", "701"]] : []), ["admin_username", ""], ["admin_password", pass],
  ["admin_questionid", question[0]], ["admin_answer", question[1]],
];
const post = (url = entry, options = {}) => get(loginAction(url), "", { method: "POST", status: 302,
  headers: { Location: `?app=admin&platform=system?${new URL(url).pathname === "/" ? "app=admin&" : ""}frames=yes` }, fields: credentialFields(), ...options });
const end = (url = entry, options = {}) => get(logout(url), "", { status: 302, effect: true, headers: { Location: "./index.php" }, ...options });
const preparing = (url = entry, shape = {}) => [prompt(url, shape), forum()];
const preflight = (url = entry, shape = {}) => [prompt(url, { sid: "next_sid", formhash: "next_hash", ...shape }), forum()];
const sorted = (entries) => [...entries].sort((a, b) => a[0].localeCompare(b[0]));
const results = [];
async function replay(description, steps, verify, { initial = owner, separateCookie = true } = {}) {
  let session = initial;
  let bound = separateCookie;
  let mismatch;
  const requests = [];
  const client = createNativeAdminClient({ origin, session: () => session,
    ...(separateCookie && { separateAdminCookieBound: (binding) => { assert.deepEqual(binding, owner); return bound; } }),
    transport: { async request(url, spec) {
    const step = steps[requests.length];
    requests.push({ url, method: spec.method, effect: spec.effect });
    try {
      assert.ok(step, "Unexpected request");
      assert.equal(url, step.url);
      assert.equal(spec.method, step.method ?? "GET");
      assert.equal(spec.effect, step.effect ?? (new URL(url).pathname !== "/home.php"));
      assert.equal(spec.fresh, true);
      assert.deepEqual(spec.session, owner);
      assert.deepEqual(spec.headers, spec.method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {});
      if (step.fields) assert.deepEqual(sorted(new URLSearchParams(spec.body)), sorted(step.fields));
      else assert.equal(spec.body, undefined);
    } catch (error) { mismatch = error; throw error; }
    if (step.unbind) bound = false;
    if (step.switchSession) session = { memberId: "704", continuity: "other-session" };
    await step.pending;
    if (step.drop) throw new Error("Synthetic network loss");
    return { status: step.status, url: step.responseURL ?? url, redirect: step.redirect ?? "none", contentType: "text/html", body: step.body, headers: step.headers };
  } } });
  try { await verify(client, () => { session = { ...owner, continuity: "different-session" }; }); }
  catch (error) { throw mismatch ?? error; }
  if (mismatch) throw mismatch;
  assert.equal(requests.length, steps.length, description);
  results.push({ description, requests });
}
async function prepare(client, url = entry) {
  const offer = await client.readNativeAdminSession(url);
  assert.equal(offer.kind, "native-admin-login");
  return offer;
}
const open = (client, offer, credentials = { password: pass }) => client.openNativeAdminSession(offer, credentials, true);
const close = (client, access) => client.closeNativeAdminSession(access, true);

await replay("native ACP session discovery returns existing grants without a second request", [acp()], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), grant);
});
await replay("a stock X5 same-member login uses the fresh offered form and separately verifies the native grant", [
  ...preparing(), ...preflight(), post(), acp(), acp(),
], async (client) => {
  const offer = await prepare(client);
  assert.deepEqual(offer, { kind: "native-admin-login", memberId: "701", username: "Operator", securityQuestion: "optional",
    questions: questions.map((label, index) => ({ id: index + 1, label })) });
  assert.ok(Object.isFrozen(offer) && Object.isFrozen(offer.questions) && Object.isFrozen(offer.questions[0]));
  assert.deepEqual(await client.openNativeAdminSession(offer, { password: pass }, false), confirm);
  assert.deepEqual(await open(client, { ...offer }), invalid);
  const access = await open(client, offer);
  assert.deepEqual(access, grant);
  assert.deepEqual(await open(client, offer), stale);
  assert.deepEqual(await client.readNativeAdminAccess(entry), grant);
});
await replay("an explicit X5 platform uses the default account and its required security question", [
  ...preparing(explicit, { alternate: true, hint: "Required" }), ...preflight(explicit, { alternate: true, hint: "Required" }),
  post(explicit, { fields: credentialFields(["2", "synthetic + answer"], true) }), acp(explicit),
], async (client) => {
  const offer = await prepare(client, explicit);
  assert.equal(offer.securityQuestion, "required");
  assert.deepEqual(await open(client, offer), invalid);
  assert.deepEqual(await open(client, offer, { password: pass, question: { id: 8, answer: "outside" } }), invalid);
  assert.deepEqual(await open(client, offer, { password: pass, question: { id: 2, answer: "synthetic + answer" } }), grant);
}, { separateCookie: true });
await replay("the displayed forum account cannot attest a separate ACP cookie", [], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), { kind: "refused", code: "admin_identity_unverified" });
}, { separateCookie: false });
await replay("native login rechecks the separate cookie binding before dispatch", [
  ...preparing(entry, { alternate: true }), preflight(entry, { alternate: true })[0], get(home, sitePage(), { unbind: true }),
], async (client) => {
  assert.deepEqual(await open(client, await prepare(client)), { kind: "refused", code: "admin_identity_unverified" });
}, { separateCookie: true });
await replay("an X5 admin.php entry uses its exact shim route and a manual redirect receipt", [
  ...preparing(bridge), ...preflight(bridge), post(bridge, { headers: { location: ["?platform=system?frames=yes"] } }), acp(bridge),
], async (client) => { assert.deepEqual(await open(client, await prepare(client, bridge)), grant); });
await replay("an unrecognized question caption requires the operator to provide an offered question", [
  ...preparing(entry, { hint: "Optionalité inconnue" }), ...preflight(entry, { hint: "Optionalité inconnue" }),
  post(entry, { status: 0, redirect: "opaque", headers: undefined, fields: credentialFields(["1", "synthetic answer"]) }), acp(),
], async (client) => {
  const offer = await prepare(client);
  assert.equal(offer.securityQuestion, "unknown");
  assert.deepEqual(await open(client, offer), invalid);
  assert.deepEqual(await open(client, offer, { password: pass, question: { id: 1, answer: "synthetic answer" } }), grant);
});
for (const [description, shape, expected] of [
  ["foreign action", { action: "https://elsewhere.test/" }, malformed],
  ["same-origin non-ACP action", { action: `${origin}/plugin.php?id=tsdmapp:api` }, malformed],
  ["different default UID", { alternate: true, uid: "704" }, malformed],
  ["submit URL override", { password: 'formaction="https://elsewhere.test/"' }, malformed],
  ["external form-associated control", { outside: '<input form="loginform" name="admin_password" value="outside">' }, malformed],
  ["additional editable field", { extra: '<input name="unsupported" value="other">' }, malformed],
  ["duplicate hidden field", { extra: '<input type="hidden" name="frames" value="yes">' }, malformed],
  ["QR-only challenge", { qr: true }, { kind: "refused", code: "admin_challenge" }],
]) await replay(`native login preparations decline a ${description}`, [prompt(entry, shape)], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), expected);
});
for (const [description, shape] of [
  ["a different member", { uid: "704" }], ["a different name", { username: "Different" }],
  ["a contradictory page UID", { scriptUid: "704" }],
]) await replay(`native login binds the offer to the ordinary forum viewer and declines ${description}`, [prompt(), forum(shape)], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), malformed);
});
await replay("native login rejects an ACP permission refusal", [expired()], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), { kind: "refused", code: "admin_noperm" });
});
await replay("native login reports the lockout supplied by the stock login page", [
  get(entry, '<html><body><div class="container loginbox"><span>Your admin panel has been locked!<br>Please revisit the admin CP after <b> 97 </b> seconds.</span></div></body></html>'),
], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), { kind: "refused", code: "admin_locked", retryAfter: 97 });
});
await replay("native login rejects a guest and an unsafe ACP entry before preparation", [], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession("https://elsewhere.test/?app=admin"), invalid);
  assert.deepEqual(await client.readNativeAdminSession(`${entry}&action=logout`), invalid);
  assert.deepEqual(await client.readNativeAdminSession(entry), { kind: "refused", code: "admin_login" });
}, { initial: null });
await replay("a changed forum session prevents sending credentials from a prepared ACP offer", preparing(), async (client, renew) => {
  const offer = await prepare(client);
  renew();
  assert.deepEqual(await open(client, offer), { kind: "session-changed" });
});
await replay("a required question change invalidates the displayed login terms", [...preparing(), prompt(entry, { hint: "Required" })], async (client) => {
  assert.deepEqual(await open(client, await prepare(client)), stale);
});
await replay("changed ordinary viewer prevents submission after ACP recheck", [...preparing(), preflight()[0], forum({ username: "Changed" })], async (client) => {
  assert.deepEqual(await open(client, await prepare(client)), stale);
});
for (const [name, changedReceipt] of [
  ["a followed redirect", [post(entry, { redirect: "followed" })]],
  ["an off-origin Location", [post(entry, { headers: { Location: "https://elsewhere.test/" } })]],
  ["an ambiguous redirect", [post(entry, { headers: { Location: ["?app=admin", "?app=admin"] } })]],
  ["a lost response", [post(entry, { drop: true })]],
  ["a guest change after the POST", [post(entry, { switchSession: true })]],
  ["a different member in the new frame", [post(), acp(entry, { uid: "704" })]],
  ["a different resolved username", [post(), acp(entry, { username: "Other" })]],
  ["an ACP login form on readback", [post(), prompt()]],
]) await replay(`native login stays uncertain with ${name}`, [...preparing(), ...preflight(), ...changedReceipt], async (client) => {
  const offer = await prepare(client);
  assert.deepEqual(await open(client, offer), uncertain("login"));
  assert.deepEqual(await open(client, offer), stale);
});
await replay("native login treats a returned same-account prompt as a refusal without a second attempt", [
  ...preparing(), ...preflight(), post(entry, { status: 200, headers: undefined, body: loginPage(entry) }),
], async (client) => {
  const offer = await prepare(client);
  assert.deepEqual(await open(client, offer), { kind: "refused", code: "admin_login" });
  assert.deepEqual(await open(client, offer), stale);
});
await replay("native logout sends the served effectful GET and checks ACP and the retained forum identity", [
  acp(), acp(), end(), prompt(), forum(), acp(),
], async (client) => {
  const access = await client.readNativeAdminAccess(entry);
  assert.deepEqual(access, grant);
  assert.deepEqual(await client.closeNativeAdminSession(access, false), confirm);
  assert.deepEqual(await close(client, { ...access }), invalid);
  assert.deepEqual(await close(client, access), signedOut);
  assert.deepEqual(await close(client, access), invalid);
  assert.deepEqual(await close(client, access), invalid);
  assert.deepEqual(await client.readNativeAdminAccess(entry), grant);
});
await replay("a valid QR-only ACP challenge establishes that the active frame closed", [
  acp(), acp(), end(), prompt(entry, { qr: true }), forum(),
], async (client) => {
  assert.deepEqual(await close(client, await client.readNativeAdminAccess(entry)), signedOut);
});
await replay("native logout revalidates the operator before sending the effectful GET", [acp(), acp(entry, { uid: "704" })], async (client) => {
  assert.deepEqual(await close(client, await client.readNativeAdminAccess(entry)), stale);
});
for (const [name, changedReceipt] of [
  ["a lost GET response", [end(entry, { drop: true })]],
  ["an arbitrary redirect", [end(entry, { headers: { Location: "/member.php?mod=logging&action=logout" } })]],
  ["still-authorized ACP", [end(), acp()]],
  ["an unrelated login prompt", [end(), prompt(entry, { username: "Different" })]],
  ["the forum login was lost", [end(), prompt(), forum({ uid: "0", username: "Guest" })]],
]) await replay(`native logout stays uncertain after ${name}`, [acp(), acp(), ...changedReceipt], async (client) => {
  const access = await client.readNativeAdminAccess(entry);
  assert.deepEqual(await close(client, access), uncertain("logout"));
  assert.deepEqual(await close(client, access), invalid);
});
await replay("native session mutations share one write slot", [
  ...preparing(), acp(), ...preflight(), post(), acp(),
], async (client) => {
  const offer = await prepare(client);
  const previous = await client.readNativeAdminAccess(entry);
  assert.deepEqual(previous, grant);
  const opening = open(client, offer);
  assert.deepEqual(await close(client, previous), { kind: "in-flight" });
  assert.deepEqual(await opening, grant);
  assert.deepEqual(await close(client, previous), invalid);
});
// Failures: the generic avatar can obscure an unrelated ACP identity, the
// forum page can contradict the ACP greeting, and the binding can change
// during corroboration or before the next administration effect.
const generic = '<img class="_avt avt user_avatar" data-src="/data/avatar/noavatar.svg">';
const genericFrame = (url = entry, shape = {}) => acp(url, { avatar: generic, ...shape });
await replay("default avatar needs a bound ACP jar and fresh corroborating forum UID", [genericFrame(), forum()], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), grant);
}, { separateCookie: true });
await replay("an unbound default-avatar frame supplies no ACP grant", [], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), { kind: "refused", code: "admin_identity_unverified" });
}, { separateCookie: false });
for (const [name, shape] of [
  ["member mismatch", { uid: "704" }], ["name mismatch", { username: "operator" }],
  ["ambiguous visible name", { username: "Op  erator" }], ["contradictory UID", { scriptUid: "704" }],
]) await replay(`default-avatar discovery declines ${name}`, [genericFrame(), forum(shape)], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), malformed);
}, { separateCookie: true });
await replay("default-avatar discovery rejects a changed ACP binding during the forum read", [genericFrame(), get(home, sitePage(), { unbind: true })], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), malformed);
}, { separateCookie: true });
await replay("default-avatar discovery rejects a replaced forum session during the forum read", [genericFrame(), get(home, sitePage(), { switchSession: true })], async (client) => {
  assert.equal((await client.readNativeAdminAccess(entry)).kind, "session-changed");
}, { separateCookie: true });
await replay("a generic avatar cannot override an explicit different ACP UID", [genericFrame(entry, { avatar: generic.replace('data-src', 'data-uid="704" data-src') })], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), malformed);
}, { separateCookie: true });
await replay("inconsistent avatar source identifiers cannot authorize ACP", [genericFrame(entry, { avatar: '<img class="_avt avt user_avatar" data-uid="701" data-src="/uc_server/avatar.php?uid=704&amp;size=middle">' })], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), malformed);
}, { separateCookie: true });
await replay("a native ACP data-src resolves an exact same-origin avatar UID", [genericFrame(entry, { avatar: '<img class="_avt avt user_avatar" data-src="/uc_server/avatar.php?uid=701&amp;size=middle">' })], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), grant);
});
await replay("a normal ACP credential POST qualifies the default-avatar frame with a separate forum read", [
  ...preparing(bridge, { alternate: true }), ...preflight(bridge, { alternate: true }),
  post(bridge, { fields: credentialFields(["0", ""], true) }), genericFrame(bridge), forum(),
], async (client) => {
  assert.deepEqual(await open(client, await prepare(client, bridge)), grant);
}, { separateCookie: true });
await replay("logout revalidates the default-avatar grant and refuses a changed ACP identity", [
  genericFrame(), forum(), genericFrame(), forum({ uid: "704" }),
], async (client) => {
  assert.deepEqual(await close(client, await client.readNativeAdminAccess(entry)), stale);
}, { separateCookie: true });
// Before asking for credentials, preserve the exact decoded name and reject
// any loss of ownership at the shared transport boundary.
await replay("a UID-bearing frame with an unbound jar cannot dispatch", [], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), { kind: "refused", code: "admin_identity_unverified" });
}, { separateCookie: false });
await replay("a replaced binding after the ACP frame read stops qualification", [get(entry, adminPage(entry), { unbind: true })], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(entry), { kind: "refused", code: "admin_identity_unverified" });
});
await replay("a default avatar on a legacy frame supplies no identity qualification", [
  genericFrame(bridge, { destination: "/admin.php?action=logout" }),
], async (client) => {
  assert.deepEqual(await client.readNativeAdminAccess(bridge), malformed);
});
await replay("the login offer cannot match a different raw name by collapsing whitespace", [
  prompt(entry, { username: "Op  erator" }),
], async (client) => {
  assert.deepEqual(await client.readNativeAdminSession(entry), malformed);
});
console.log(JSON.stringify({ cases: results.length, results }));
