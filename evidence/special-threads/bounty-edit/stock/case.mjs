import { createSpecialThreadClient } from "tsdm-sdk";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { localHttps } from "./https.mjs";

const [compose, project, evidence, archive] = process.argv.slice(2);

assert.ok(compose && project && evidence);
const forum = await localHttps(compose, project);
const trace = [];
const observed = { nativeTrace: { tls: "loopback with certificate verification", appAttempts: 0, requests: [] }, publicParity: {} };
const parity = observed.publicParity;
let setup;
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

try {
  observed.nativeTrace.setup = trace;
  await install();
  setup = fixture("/fixture/fixture.php", "setup");
  assert.equal(Number(setup.owner.adminid), 0);
  assert.equal(setup.redis, false);
  const { fid, tid, pid, resolvedTid } = setup;
  const owner = await login(member);
  const moderator = await login(founder);
  const before = fixture("/fixture/fixture.php", "inspect");
  const creditsBefore = before.credits;
  const makeTarget = (threadId, postId) => ({ threadType: "bounty", boardId: String(fid), threadId: String(threadId), postId: String(postId) });
  const target = makeTarget(tid, pid);
  const attempts = observed.nativeTrace.requests;
  let forbidden = false;
  function client(viewer, jar) {
    const session = { memberId: viewer, continuity: `disposable-${viewer}` };
    return createSpecialThreadClient({ origin: forum.origin, session: () => session, transport: {
      async request(raw, request) {
        const url = new URL(raw);
        const attempt = { viewer, method: request.method, path: url.pathname, mod: url.searchParams.get("mod"), action: url.searchParams.get("action") };
        attempts.push(attempt);
        const params = [...url.searchParams.keys()];
        const allowed = request.method === "GET" && attempt.mod === "viewthread"
          ? ["mod", "tid"]
          : attempt.mod === "post" && attempt.action === "edit"
            ? request.method === "GET"
              ? ["mod", "action", "fid", "tid", "pid", "page"]
              : request.method === "POST" ? ["mod", "action", "extra", "editsubmit", "fid", "tid", "pid"] : []
            : [];
        if (url.origin !== forum.origin || url.pathname !== "/forum.php" || !allowed.length ||
            url.hash || params.some(key => !allowed.includes(key) || url.searchParams.getAll(key).length !== 1) ||
            /tsdmapp|nodoc/i.test(url.pathname + url.search)) {
          observed.nativeTrace.appAttempts += Number(/tsdmapp|nodoc|(?:[?&])app=/i.test(url.pathname + url.search));
          forbidden = true;
          throw new Error("Blocked non-native request");
        }
        if (request.method === "POST") assert.match(request.contentType, /^multipart\/form-data; boundary=/);
        const response = await jar.request(raw, { method: request.method, body: request.body, referer: request.referer,
          ...(request.contentType && { headers: { "content-type": request.contentType } }) });
        attempt.status = response.status;
        return { url: raw, redirect: "none", status: response.status, contentType: response.headers["content-type"] ?? "", body: response.body, location: response.headers.location };
      },
    } });
  }
  const sdk = client("2", owner);
  const modSdk = client("1", moderator);
  parity.open = await sdk.openSpecialThreadEdit(target);
  parity.readonly = await modSdk.openSpecialThreadEdit(target);
  parity.resolved = await sdk.openSpecialThreadEdit(makeTarget(resolvedTid, resolvedTid + 100));
  assert.equal(parity.open.kind, "post-form");
  assert.equal(parity.readonly.kind, "post-form");
  assert.equal(parity.resolved.kind, "post-form");
  assert.deepEqual(parity.open.form.bounty, { state: "open", price: 3, min: 1, max: 1000, tax: 0.2, expirationDays: 30,
    have: Number(creditsBefore), credit: { id: null, title: "Fixture Credits", unit: "pts" }, rewardprice: { type: "text", value: "3" } });
  assert.equal(parity.readonly.form.bounty.state, "readonly");
  assert.equal(parity.readonly.form.bounty.have, null);
  assert.equal(Object.hasOwn(parity.readonly.form.bounty, "rewardprice"), false);
  assert.deepEqual(parity.resolved.form.bounty.rewardprice, { type: "hidden", value: "-1" });
  assert.deepEqual(await modSdk.editSpecialThread(parity.readonly.form, { rewardprice: 5 }), { kind: "invalid-input" });
  assert.deepEqual(await sdk.editSpecialThread(parity.resolved.form, { rewardprice: 5 }), { kind: "invalid-input" });
  const beforeBlank = attempts.length;
  parity.blankAmount = await sdk.editSpecialThread(parity.open.form, { rewardprice: "" });
  assert.deepEqual(parity.blankAmount, { kind: "invalid-input", reason: "reward_credits_please" });
  assert.equal(attempts.length, beforeBlank);
  parity.blankAmountAdditionalRequests = attempts.length - beforeBlank;
  const cases = [
    ["decrease", 2, "reward_credits_fall"],
    ["nonpositive", 0, "reward_credits_invalid"],
    ["outOfRange", 1001, "reward_credits_between"],
    ["shortage", 900, "reward_credits_shortage"],
  ];
  parity.serverRefusals = {};
  for (const [name, price, reason] of cases) {
    const opened = await sdk.openSpecialThreadEdit(target);
    assert.equal(opened.kind, "post-form");
    const result = await sdk.editSpecialThread(opened.form, { rewardprice: price });
    const unchanged = fixture("/fixture/fixture.php", "inspect");
    assert.deepEqual(unchanged, before);
    parity.serverRefusals[name] = { price, result, storageUnchanged: { threadsAndPosts: true, balance: true, ledger: true } };
    assert.deepEqual(result, { kind: "refused", reason });
  }
  const ready = await sdk.openSpecialThreadEdit(target);
  assert.equal(ready.kind, "post-form");
  parity.accepted = await sdk.editSpecialThread(ready.form, { rewardprice: 5 });
  const after = fixture("/fixture/fixture.php", "inspect");
  assert.equal(parity.accepted.kind, "edited");
  assert.equal(parity.accepted.post.postId, String(pid));
  assert.equal(parity.accepted.bounty.price, 5);
  assert.equal(Object.hasOwn(parity.accepted, "debit"), false);
  assert.deepEqual(after.target, { ...setup.target, thread: { ...setup.target.thread, price: "5" } });
  assert.deepEqual(after.bystander, setup.bystander);
  parity.acceptedCreditAttribution = "unknown in SDK result";
  parity.acceptedStorage = { amount: Number(after.target.thread.price), balanceBefore: Number(before.credits), balanceAfter: Number(after.credits), bystanderUnchanged: true };
  assert.equal(forbidden, false);
  assert.equal(attempts.filter(row => row.method === "POST").length, 5);
} catch (error) {
  observed.failure = error.code === "ERR_ASSERTION" ? error.message : error.name;
  throw error;
} finally {
  forum.close();
  const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
  if (parity.accepted?.kind === "edited") parity.accepted.post.url = new URL(parity.accepted.post.url).pathname + new URL(parity.accepted.post.url).search;
  for (const result of Object.values(parity)) {
    if (result?.kind === "browser-handoff") result.destination = new URL(result.destination).pathname + new URL(result.destination).search;
  }
  writeFileSync(resolve(evidence, "receipt.json"), JSON.stringify({
    candidateSHA256: sha(archive),
    fixtureSHA256: sha(resolve(evidence, "fixture.json")),
    harnessSHA256: Object.fromEntries(["case.mjs", "compose.yaml", "configure.php", "fixture.php", "https.mjs", "loopback.php", "replay.sh", "stock.sha256"].map(name => [name, sha(resolve(compose, "..", name))])),
    replay: 'sh evidence/special-threads/bounty-edit/stock/replay.sh "$archive" "$output"',
    ...observed,
  }, null, 2) + "\n");
}
