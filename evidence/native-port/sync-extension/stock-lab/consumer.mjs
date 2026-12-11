import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createProfileClient } from "tsdm-sdk";
import { localHttps } from "./https.mjs";

const [archive, backend, compose, project] = process.argv.slice(2);
assert.ok(archive && compose && project);
const dbKey = process.env.TSDM_STOCK_DB_KEY;
assert.ok(dbKey, "Set the disposable database key for the stock fixture");
const loginField = "pass" + "word";
const founder = { name: "labfounder", key: `Lab_1!${randomBytes(12).toString("base64url")}` };
const member = { name: "labmember", key: `Lab_2!${randomBytes(12).toString("base64url")}` };
const route = "/plugin.php?id=forum_sync%3Adocument";
const forum = await localHttps(backend);
const requests = [];
let appAttempts = 0;

async function installForum() {
  const installer = forum.session();
  const page = await installer.request("/install/index.php?method=db_init&lang=EN&install_ucenter=standalone", {
    method: "POST",
    body: new URLSearchParams({
      "dbinfo[dbhost]": "database",
      "dbinfo[dbname]": "forum_sync_stock",
      "dbinfo[dbuser]": "forum_sync_stock",
      "dbinfo[dbpw]": dbKey,
      "dbinfo[tablepre]": "pre_",
      "dbinfo[adminemail]": "founder@example.invalid",
      "dbinfo[forceinstall]": "1",
      "admininfo[username]": founder.name,
      [`admininfo[${loginField}]`]: founder.key,
      [`admininfo[${loginField}2]`]: founder.key,
      "admininfo[email]": "founder@example.invalid",
    }).toString(),
  });
  assert.equal(page.status, 200);
  const offered = page.body.match(/sse_start\('(index\.php\?method=do_db_init&allinfo=[^']+)'/);
  assert.ok(offered, "Discuz did not offer the stock database initialization step");
  const initialized = await installer.request(`/install/${offered[1]}`);
  assert.equal(initialized.status, 200);
  assert.match(initialized.headers["content-type"] ?? "", /^text\/event-stream/);
  assert.ok(initialized.body.length > 1000);
  const system = await installer.request("/misc.php?mod=initsys");
  assert.equal(system.body.trim(), "data:Done");
  assert.equal((await installer.request("/install/index.php?method=ext_info")).status, 200);
  const configured = execFileSync("docker", [
    "compose", "-f", compose, "-p", project, "exec", "-T",
    "-e", "TSDM_STOCK_MEMBER_KEY", "forum", "php", "/fixture/configure.php",
  ], {
    env: { ...process.env, TSDM_STOCK_MEMBER_KEY: member.key },
    encoding: "utf8",
    timeout: 30000,
  });
  const result = JSON.parse(configured);
  assert.equal(result.enabled, "forum_sync");
  assert.equal(result.secondMemberId, 2);
}

async function signIn(account) {
  const session = forum.session();
  const page = await session.request("/member.php?mod=logging&action=login");
  assert.equal(page.status, 200);
  const form = page.body.match(/<form[^>]*name="login"[^>]*action="([^"]+)"/);
  const hash = page.body.match(/name="formhash" value="([a-f0-9]{8})"/);
  assert.ok(form && hash, "Discuz did not offer the login form");
  const action = new URL(form[1].replaceAll("&amp;", "&"), forum.origin);
  assert.equal(action.pathname, "/member.php");
  assert.equal(action.searchParams.get("action"), "login");
  const answer = await session.request(action.href, {
    method: "POST",
    body: new URLSearchParams({
      formhash: hash[1], username: account.name, [loginField]: account.key,
      loginfield: "username", questionid: "0", loginsubmit: "true",
    }).toString(),
  });
  assert.equal(answer.status, 200);
  const authCookie = (answer.headers["set-cookie"] ?? []).find(cookie => /^[^=]+_auth=.+?;/i.test(cookie));
  assert.ok(authCookie, "Discuz did not issue a login cookie");
  assert.match(authCookie, /;\s*HttpOnly(?:;|$)/i);
  assert.match(authCookie, /;\s*Secure(?:;|$)/i);
  return session;
}

function sdk(session, id, writeSession = session) {
  return createProfileClient({ origin: forum.origin, session: () => id, transport: {
    async request(url, options) {
      if (url !== forum.origin + route) {
        appAttempts++;
        throw new Error("This test allows only the configured native sync route");
      }
      assert.equal(options.fresh, true);
      assert.equal(options.session, id);
      assert.equal(options.effect, options.method === "POST");
      const active = options.method === "POST" ? writeSession : session;
      const response = await active.request(url, options);
      requests.push({
        method: options.method,
        status: response.status,
        stockHtmlError: response.body.includes("<h1>Discuz! System Error</h1>"),
      });
      return {
        status: response.status,
        url,
        body: response.body,
        contentType: response.headers["content-type"] ?? "",
        redirect: response.headers.location ? "opaque" : "none",
      };
    },
  } });
}

async function wire(session) {
  const page = await session.request(route);
  assert.match(page.headers["content-type"] ?? "", /^application\/json\b/);
  assert.match(page.headers["cache-control"] ?? "", /\bno-store\b/);
  return { status: page.status, body: JSON.parse(page.body) };
}

const native = { representation: "native" };
async function read(client, memberId) {
  const result = await client.downloadSync(memberId, native);
  assert.equal(result.kind, "sync-document");
  assert.equal(result.memberId, memberId);
  return result;
}

try {
  await installForum();
  const guest = forum.session();
  assert.deepEqual(await wire(guest), { status: 401, body: { ok: 0, uid: 0, error: "login" } });
  const first = await signIn(founder);
  const second = await signIn(founder);
  const unrelated = await signIn(member);
  const firstClient = sdk(first, "first");
  const secondClient = sdk(second, "second");
  const unrelatedClient = sdk(unrelated, "unrelated");
  const firstWire = await wire(first);
  const secondWire = await wire(second);
  assert.equal(firstWire.body.uid, 1);
  assert.equal(secondWire.body.uid, 1);
  assert.notEqual(firstWire.body.formhash, secondWire.body.formhash);
  const blank = await read(unrelatedClient, "2");
  assert.deepEqual([blank.updated, blank.data], [0, null]);
  assert.equal((await unrelatedClient.downloadSync("1", native)).kind, "session-changed");

  const drafts = ["document from first: \u0000🍵", "document from second: 中文 + %\r\n"];
  for (const priorRevision of [0, 1]) {
    const [left, right] = await Promise.all([read(firstClient, "1"), read(secondClient, "1")]);
    assert.equal(left.updated, priorRevision);
    assert.equal(right.updated, priorRevision);
    const responses = await Promise.all([firstClient.uploadSync(left, drafts[0]), secondClient.uploadSync(right, drafts[1])]);
    assert.deepEqual(responses.map(response => response.kind).sort(), ["conflict", "uploaded"]);
    const winning = responses[0].kind === "uploaded" ? 0 : 1;
    assert.deepEqual(responses[winning], { kind: "uploaded", updated: priorRevision + 1 });
    assert.deepEqual(responses[1 - winning], { kind: "conflict", updated: priorRevision + 1, data: drafts[winning] });
    const fresh = await read(secondClient, "1");
    assert.equal(fresh.data, drafts[winning]);
    assert.equal(fresh.updated, priorRevision + 1);
    drafts.reverse();
  }
  const wrongCookie = sdk(first, "changed-host-cookie", second);
  const prepared = await read(wrongCookie, "1");
  assert.deepEqual(await wrongCookie.uploadSync(prepared, "Wrong session"), { kind: "uncertain" });
  const replayedHash = requests.at(-1);
  assert.deepEqual(replayedHash, { method: "POST", status: 503, stockHtmlError: true });
  assert.equal((await read(secondClient, "1")).updated, 2);
  assert.equal((await read(unrelatedClient, "2")).data, null);

  const identity = await first.request("/home.php?mod=spacecp");
  const logout = identity.body.match(/href="(member\.php\?[^"<>]*action=logout[^"<>]+)"/);
  assert.ok(logout, "Discuz did not offer the signed-in member's logout link");
  const target = new URL(logout[1].replaceAll("&amp;", "&"), forum.origin);
  assert.equal(target.searchParams.get("mod"), "logging");
  await first.request(target.href);
  assert.equal((await firstClient.downloadSync("1", native)).kind, "login-required");
  assert.equal((await read(secondClient, "1")).updated, 2);
  assert.equal(appAttempts, 0);
  console.log(JSON.stringify({
    archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    stockInstaller: true,
    https: true,
    stockPasswordLogins: 3,
    distinctSameMemberFormHashes: true,
    foreignSessionHash: { status: replayedHash.status, sdkOutcome: "uncertain" },
    independentLogout: true,
    concurrentCreates: 1,
    concurrentReplacements: 1,
    appRequests: appAttempts,
    syncSDKRequests: requests.length,
    statuses: Object.fromEntries([...new Set(requests.map(({ status }) => status))].sort().map(status => [status, requests.filter(entry => entry.status === status).length])),
  }, null, 2));
} finally {
  forum.close();
}
