import assert from "node:assert/strict";
import { exerciseCleanupOverlap } from "./account-cleanup-races.mjs";

const passwordField = "admin_" + "pass" + "word";
const attribute = (fragment, name) => fragment.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, "i"))?.[1];
const tags = (body, name) => [...body.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map(item => item[0]);
const input = (body, name) => tags(body, "input").find(tag => attribute(tag, "name") === name);
const findForm = (body, has) => [...body.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map(item => item[0]).find(has);

export async function accountCleanupBaseline({ origin, founder, member, observer, credentials, state, run, client, checkHeader, lab, scenario }) {
  const trace = [], snapshots = {};
  function actionName(url) {
    const platform = url.searchParams.get("platform");
    const embedded = platform?.split("?");
    if (embedded?.length === 2) {
      assert.equal(url.searchParams.get("app"), "admin");
      assert.equal(url.searchParams.has("action"), false);
      assert.match(embedded[0], /^[a-z0-9_]+$/);
      return new URLSearchParams(embedded[1]).get("action");
    }
    return url.searchParams.get("action");
  }
  async function admin(path, options = {}) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/admin.php");
    const response = await founder.request(url.href, options);
    trace.push({ method: options.method ?? "GET", path: url.pathname, action: actionName(url),
      operation: url.searchParams.get("operation"), status: response.status });
    assert.ok([200, 302, 503].includes(response.status));
    return response;
  }
  function action(form, operation) {
    const tag = tags(form, "form")[0];
    assert.equal(attribute(tag, "method")?.toLowerCase(), "post");
    const raw = attribute(tag, "action")?.replaceAll("&amp;", "&");
    assert.ok(raw);
    const url = new URL(raw, origin + "/admin.php");
    if (operation) {
      assert.equal(actionName(url), "members");
      assert.equal(url.searchParams.get("operation"), operation);
    }
    return url;
  }
  const hidden = form => new URLSearchParams(tags(form, "input").filter(tag => attribute(tag, "type") === "hidden")
    .map(tag => [attribute(tag, "name"), attribute(tag, "value") ?? ""]));
  async function verifyUnread(jar, uid, snapshot) {
    const found = await client(jar, String(uid)).pollUnreadNotices({ since: 0, coverage: "account", policy: "native-quiet-required" });
    const expected = snapshot.notices.filter(row => row.uid === uid && row.new === 1).map(row => row.id).sort();
    assert.equal(found.accountCoverage, "exhausted");
    assert.deepEqual(found.rows.map(row => row.id).sort(), expected);
    assert.equal(found.forumUnreadCount, expected.length);
    await checkHeader(jar, snapshot.prompts.find(row => row.uid === uid).newprompt);
    return { uid, sdkUnread: found.forumUnreadCount, aggregate: snapshot.prompts.find(row => row.uid === uid).newprompt };
  }
  const start = await admin("/admin.php");
  const login = findForm(start.body, form => Boolean(input(form, passwordField)));
  assert.ok(login, "Native ACP must serve a login form to the signed-in founder");
  const loginFields = hidden(login);
  assert.equal(loginFields.get("frames"), "yes");
  assert.match(loginFields.get("formhash"), /^[a-f0-9]{8}$/);
  loginFields.set("admin_type", "1");
  loginFields.set("admin_username", "");
  loginFields.set(passwordField, credentials.key);
  loginFields.set("admin_questionid", "0");
  loginFields.set("admin_answer", "");
  await admin(action(login), { method: "POST", body: loginFields.toString() });

  const banPath = "/admin.php?action=members&operation=ban&uid=2";
  const subjects = scenario === "deletion-two-subjects" ? [2, 3] : [2];
  const expected = before => before.notices.filter(row => !subjects.includes(row.uid) && !subjects.includes(row.authorid));
  function requireSuccess(response, path) {
    assert.equal(response.status, 200);
    assert.match(response.body, path === "ban" ? /User profile updated successfully/ : new RegExp(`${subjects.length} eligible users were successfully deleted`));
  }
  async function prepareBan() {
    const offeredBan = await admin(banPath);
    const banForm = findForm(offeredBan.body, form => Boolean(input(form, "clear[others]")));
    assert.ok(banForm, "The founder's native ban form must offer Others");
    assert.equal(attribute(input(banForm, "username"), "value"), "labmember");
    assert.equal(attribute(input(banForm, "clear[others]"), "value"), "others");
    const banFields = hidden(banForm);
    banFields.set("username", "labmember");
    banFields.set("bannew", "");
    banFields.set("reason", "Disposable native notice cleanup");
    banFields.set("clear[others]", "others");
    banFields.set("bansubmit", "true");
    return () => admin(action(banForm, "ban"), { method: "POST", body: banFields.toString() });
  }
  async function prepareDeletion() {
    const before = state("observe");
    const query = subjects.length === 1 ? "username=labmember" : "uid=2%2C3";
    const search = await admin("/admin.php?action=members&operation=search&submit=yes&" + query);
    const deletionForm = findForm(search.body, form => Boolean(input(form, "uidarray[]") && input(form, "deletesubmit")));
    assert.ok(deletionForm, "The exact-member result must offer a native delete control");
    const choices = tags(deletionForm, "input").filter(tag => attribute(tag, "name") === "uidarray[]");
    const subjectStrings = subjects.map(String);
    assert.deepEqual(choices.map(tag => attribute(tag, "value")).sort(), subjectStrings);
    const selected = hidden(deletionForm);
    for (const id of subjectStrings) selected.append("uidarray[]", id);
    selected.set("deletesubmit", attribute(input(deletionForm, "deletesubmit"), "value") ?? "true");
    const confirmation = await admin(action(deletionForm, "clean"), { method: "POST", body: selected.toString() });
    const confirmForm = findForm(confirmation.body, form => Boolean(input(form, "confirmed")));
    assert.ok(confirmForm, "Member deletion must show its separate confirmation");
    const confirmed = hidden(confirmForm);
    assert.deepEqual(confirmed.getAll("uidarray[]").sort(), subjectStrings);
    assert.deepEqual(state("observe"), before);
    confirmed.set("confirmed", attribute(input(confirmForm, "confirmed"), "value") ?? "yes");
    return () => admin(action(confirmForm, "clean"), { method: "POST", body: confirmed.toString() });
  }
  async function confirmMemberAbsent() {
    for (const subject of subjects) {
      const absent = await admin(banPath.replace(/uid=2$/, `uid=${subject}`));
      assert.equal(absent.status, 200);
      assert.doesNotMatch(absent.body, /name="clear\[others\]"/);
    }
  }
  async function readAll(snapshot) {
    const observations = [];
    for (const [jar, uid] of [[founder, 1], [member, 2], [observer, 3]]) {
      if (snapshot.prompts.some(row => row.uid === uid)) observations.push(await verifyUnread(jar, uid, snapshot));
    }
    return observations;
  }
  if (scenario !== "baseline") {
    const result = await exerciseCleanupOverlap({ scenario, lab, state, run, acker: client(founder, "1"),
      prepareBan, prepareDeletion, confirmMemberAbsent, requireSuccess, readAll, expected, subjects });
    return { trace, ...result };
  }
  state("seed-reply", "unread");
  snapshots.beforeBan = state("observe");
  requireSuccess(await (await prepareBan())(), "ban");
  snapshots.afterBan = state("observe");
  assert.deepEqual(snapshots.afterBan.notices, expected(snapshots.beforeBan));
  assert.deepEqual(snapshots.afterBan.prompts, snapshots.beforeBan.prompts);
  assert.deepEqual(snapshots.afterBan.maps, snapshots.beforeBan.maps);
  const keepsPoke = row => row.uid !== 2 && row.fromuid !== 2;
  assert.deepEqual(snapshots.afterBan.pending, snapshots.beforeBan.pending.filter(keepsPoke));
  assert.deepEqual(snapshots.afterBan.archive, snapshots.beforeBan.archive.filter(keepsPoke));
  const banReads = await readAll(snapshots.afterBan);

  state("seed-reply", "unread");
  snapshots.beforeDeletion = state("observe");
  requireSuccess(await (await prepareDeletion())(), "deletion");
  await confirmMemberAbsent();
  snapshots.afterDeletion = state("observe");
  assert.deepEqual(snapshots.afterDeletion.notices, expected(snapshots.beforeDeletion));
  assert.deepEqual(snapshots.afterDeletion.prompts, snapshots.beforeDeletion.prompts.filter(row => row.uid !== 2));
  assert.deepEqual(snapshots.afterDeletion.maps, snapshots.beforeDeletion.maps);
  assert.deepEqual(snapshots.afterDeletion.pending, snapshots.beforeDeletion.pending);
  assert.deepEqual(snapshots.afterDeletion.archive, snapshots.beforeDeletion.archive);
  const deletionReads = await readAll(snapshots.afterDeletion);
  return { trace, snapshots, banReads, deletionReads };
}
