import { createSpecialThreadClient } from "tsdm-sdk";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { localForum } from "./loopback.mjs";

const [compose, project, evidence, archive] = process.argv.slice(2);

assert.ok(compose && project && evidence && archive);
const forum = localForum(compose, project);
const trace = [];
const observed = {};
let setup;
let appAttempts = 0;
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const field = "pass" + "word";
const founder = { name: "labfounder", key: `Lab_1!${randomBytes(12).toString("base64url")}` };
const member = { name: "labmember", key: `Lab_2!${randomBytes(12).toString("base64url")}` };

function fixture(file, command, ...args) {
  const raw = execFileSync("docker", ["compose", "-f", compose, "-p", project, "exec", "-T", "-e", "TSDM_STOCK_MEMBER_KEY", "forum", "php", file, ...(command ? [command, ...args] : [])], {
    env: { ...process.env, TSDM_STOCK_MEMBER_KEY: member.key }, encoding: "utf8", timeout: 30000,
  });
  return JSON.parse(raw);
}

async function install() {
  const session = tracedSession("installer");
  const form = await session.request("/install/index.php?method=db_init&lang=EN&install_ucenter=standalone", { method: "POST", body: new URLSearchParams({
    "dbinfo[dbhost]": "database", "dbinfo[dbname]": "forum_sync_stock", "dbinfo[dbuser]": "forum_sync_stock",
    "dbinfo[dbpw]": process.env.TSDM_STOCK_DB_KEY, "dbinfo[tablepre]": "pre_", "dbinfo[adminemail]": "founder@example.invalid", "dbinfo[forceinstall]": "1",
    "admininfo[username]": founder.name, [`admininfo[${field}]`]: founder.key, [`admininfo[${field}2]`]: founder.key, "admininfo[email]": "founder@example.invalid",
  }).toString() });
  const step = form.body.match(/sse_start\('(index\.php\?method=do_db_init&allinfo=[^']+)'/);
  assert.ok(step);
  assert.match((await session.request(`/install/${step[1]}`)).headers["content-type"] ?? "", /^text\/event-stream/);
  assert.equal((await session.request("/misc.php?mod=initsys")).body.trim(), "data:Done");
  assert.equal((await session.request("/install/index.php?method=ext_info")).status, 200);
  const configured = fixture("/fixture/configure.php", "debate");
  assert.equal(configured.secondMemberId, 2);

}

async function login(account) {
  const session = tracedSession(account.name);
  const page = await session.request("/member.php?mod=logging&action=login");
  const form = page.body.match(/<form[^>]*name="login"[^>]*action="([^"]+)"/);
  const hash = page.body.match(/name="formhash" value="([a-f0-9]{8})"/);
  assert.ok(form && hash);
  const action = new URL(form[1].replaceAll("&amp;", "&"), forum.origin);
  assert.equal(action.pathname, "/member.php");
  const reply = await session.request(action.href, { method: "POST", body: new URLSearchParams({ formhash: hash[1], username: account.name, [field]: account.key, loginfield: "username", questionid: "0", loginsubmit: "true" }).toString() });
  const auth = (reply.headers["set-cookie"] ?? []).find(cookie => /^[^=]+_auth=.+?;/i.test(cookie));
  assert.ok(auth && /;\s*HttpOnly(?:;|$)/i.test(auth) && /;\s*Secure(?:;|$)/i.test(auth));
  return session;
}

function tracedSession(actor) {
  const session = forum.session();
  return {
    async request(path, options = {}) {
      const url = new URL(path, forum.origin);
      assert.equal(url.origin, forum.origin);
      assert.ok(["/install/index.php", "/misc.php", "/member.php", "/forum.php"].includes(url.pathname));
      assert.ok(![...url.searchParams.keys()].some(key => /tsdm|app|nodoc/i.test(key)));
      const method = options.method ?? "GET";
      const operation = { actor, method, path: url.pathname, mod: url.searchParams.get("mod"), action: url.searchParams.get("action") };
      trace.push(operation);
      const page = await session.request(url.href, options);
      operation.status = page.status;
      return page;
    },
  };
}

function saveReceipt(name, data) {
  writeFileSync(resolve(evidence, name), JSON.stringify(data, null, 2) + "\n");
}

try {
  await install();
  setup = fixture("/fixture/stock-fixture.php", "setup");
  saveReceipt("storage-before.json", setup);
  assert.equal(Number(setup.owner.adminid), 0);
  assert.equal(setup.redis, false);
  const { fid, tid, pid, blankTid } = setup;
  const owner = await login(member);
  const targetFor = (threadId, postId) => ({ threadType: "activity", boardId: String(fid), threadId: String(threadId), postId: String(postId) });
  const target = targetFor(tid, pid);
  const attempts = [];
  observed.sdkAttempts = attempts;
  let forbidden = false;
  let selectedProfileFields = ["mobile", "realname"];
  const sdk = createSpecialThreadClient({ origin: forum.origin, session: () => ({ memberId: "2", continuity: "disposable-owner" }), transport: {
    async request(raw, request) {
      const url = new URL(raw);
      const attempt = { method: request.method, path: url.pathname, mod: url.searchParams.get("mod"), action: url.searchParams.get("action") };
      attempts.push(attempt);
      if (url.origin !== forum.origin || url.pathname !== "/forum.php" || !["viewthread", "post"].includes(attempt.mod) ||
          [...url.searchParams.keys()].some((key) => /tsdm|app|nodoc/i.test(key))) {
        forbidden = true;
        appAttempts += 1;
        throw new Error("Blocked non-native request");
      }
      if (request.method === "POST") {
        assert.match(request.contentType, /^multipart\/form-data; boundary=/);
        const form = await new Response(request.body, { headers: { "Content-Type": request.contentType } }).formData();
        assert.deepEqual(form.getAll("activityaid"), ["9"]);
        assert.deepEqual(form.getAll("activityaid_url"), [""]);
        assert.deepEqual(form.getAll("userfield[]"), selectedProfileFields);
      }
      const response = await owner.request(raw, { method: request.method, body: request.body, referer: request.referer,
        ...(request.contentType && { headers: { "content-type": request.contentType } }) });
      attempt.status = response.status;
      return { url: raw, redirect: "none", status: response.status, contentType: response.headers["content-type"] ?? "", body: response.body, location: response.headers.location };
    },
  } });
  observed.open = await sdk.openSpecialThreadEdit(target);
  observed.blank = await sdk.openSpecialThreadEdit(targetFor(blankTid, blankTid + 100));
  assert.equal(observed.open.kind, "post-form");
  assert.equal(observed.open.form.activity.canSubmit, true);
  assert.deepEqual(observed.open.form.activity.image, { state: "verified", activityaid: "9", url: `${forum.origin}/data/attachment/forum/fixture/activity.png` });
  assert.equal(observed.open.form.activity.time.mode, "range");
  assert.equal(observed.open.form.activity.credit.amount.value, "7");
  assert.equal(observed.blank.kind, "post-form");
  assert.equal(observed.blank.form.activity.time.mode, "single");
  assert.equal(observed.blank.form.activity.image.state, "blank");
  assert.deepEqual(await sdk.editSpecialThread(observed.blank.form, { place: "Unknown image" }), { kind: "unsupported", reason: "unqualified-activity-fields" });
  observed.refused = await sdk.editSpecialThread(observed.open.form, { category: "" });
  assert.deepEqual(observed.refused, { kind: "refused", reason: "activity_sort_please" });
  const unchanged = fixture("/fixture/stock-fixture.php", "inspect");
  assert.deepEqual(unchanged.target, setup.target);
  assert.deepEqual(unchanged.attachment, setup.attachment);
  assert.equal(unchanged.fileSHA256, setup.fileSHA256);
  const next = await sdk.openSpecialThreadEdit(target);
  assert.equal(next.kind, "post-form");
  selectedProfileFields = ["mobile", "qq"];
  observed.accepted = await sdk.editSpecialThread(next.form, {
    category: "Outdoors", place: "Revised room & hall", capacity: 8,
    credit: 9, requiredProfileFields: ["qq", "mobile"],
  });
  const after = fixture("/fixture/stock-fixture.php", "inspect");
  saveReceipt("storage-after.json", after);
  assert.equal(observed.accepted.kind, "edited");
  assert.equal(observed.accepted.post.postId, String(pid));
  const serializedFields = 'a:2:{s:9:"userfield";a:2:{i:0;s:6:"mobile";i:1;s:2:"qq";}s:8:"extfield";a:0:{}}';
  assert.deepEqual(after.target, { ...setup.target, activity: {
    ...setup.target.activity, place: "Revised room &amp; hall", class: "Outdoors",
    number: "8", credit: "9", ufield: serializedFields,
  } });
  assert.deepEqual(after.bystander, setup.bystander);
  assert.deepEqual(after.attachment, setup.attachment);
  assert.ok(setup.fileSHA256);
  assert.equal(after.fileSHA256, setup.fileSHA256);
  assert.equal(forbidden, false);
  assert.equal(attempts.filter(row => row.method === "POST").length, 2);
  observed.storageAssertions = {
    unchangedAfterRefusal: true, unchangedBystander: true,
    unchangedAttachmentRows: true, storedActivity: after.target.activity,
  };
  observed.preservedAttachmentSHA256 = after.fileSHA256;
  observed.verified = true;
} catch (error) {
  observed.failure = error.name;
  throw error;
} finally {
  saveReceipt("receipt.json", { discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c", candidateSHA256: sha(archive), fixtureSHA256: sha(new URL("stock-fixture.php", import.meta.url)), appAttempts, ...observed, trace });
}
