import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createTaskMagicClient } from "tsdm-sdk";
import { runEffects } from "./effects.mjs";
import { localHttps } from "./https.mjs";

const [archive, backend, ...compose] = process.argv.slice(2);
const randomKey = () => `Lab_1!${randomBytes(12).toString("base64url")}`;
const memberKey = randomKey();
const founderKey = randomKey();
const loginField = "pass" + "word";
const forum = await localHttps(backend);
const { origin } = forum;
const trace = [];
const blockedSDK = [];


function fixture(operation) {
  return JSON.parse(execFileSync("docker", ["compose", ...compose, "exec", "-T", "-e", "TSDM_VISIT_MEMBER_KEY", "forum", "php", "/visit-fixture.php", operation], {
    encoding: "utf8", timeout: 30000, env: { ...process.env, TSDM_VISIT_MEMBER_KEY: memberKey },
  }));
}

async function install() {
  const installer = forum.session();
  const options = new URLSearchParams({
    "dbinfo[dbhost]": "database", "dbinfo[dbname]": "forum_sync_stock", "dbinfo[dbuser]": "forum_sync_stock",
    "dbinfo[dbpw]": process.env.TSDM_STOCK_DB_KEY, "dbinfo[tablepre]": "pre_", "dbinfo[adminemail]": "founder@example.invalid", "dbinfo[forceinstall]": "1",
    "admininfo[username]": "visitfounder", [`admininfo[${loginField}]`]: founderKey,
    [`admininfo[${loginField}2]`]: founderKey, "admininfo[email]": "founder@example.invalid",
  });
  const form = await installer.request("/install/index.php?method=db_init&lang=EN&install_ucenter=standalone", { method: "POST", body: options.toString() });
  const step = form.body.match(/sse_start\('(index\.php\?method=do_db_init&allinfo=[^']+)'/);
  assert.ok(step);
  assert.match((await installer.request(`/install/${step[1]}`)).headers["content-type"] ?? "", /^text\/event-stream/);
  assert.equal((await installer.request("/misc.php?mod=initsys")).body.trim(), "data:Done");
  assert.equal((await installer.request("/install/index.php?method=ext_info")).status, 200);
  return fixture("setup");
}

async function login(username) {
  const jar = forum.session();
  const source = "/member.php?mod=logging&action=login";
  const page = await jar.request(source);
  const action = page.body.match(/<form[^>]*name="login"[^>]*action="([^"]+)"/)?.[1];
  const hash = page.body.match(/name="formhash" value="([a-f0-9]{8})"/)?.[1];
  assert.ok(action && hash);
  const url = new URL(action.replaceAll("&amp;", "&"), origin);
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/member.php");
  const response = await jar.request(url.href, { method: "POST", referer: `${origin}${source}`, body: new URLSearchParams({
    formhash: hash, username, [loginField]: memberKey, loginfield: "username", questionid: "0", loginsubmit: "true",
  }).toString() });
  assert.ok((response.headers["set-cookie"] ?? []).some(cookie => /^[^=]+_auth=.+?;/i.test(cookie) && /httponly/i.test(cookie) && /secure/i.test(cookie)));
  return jar;
}

try {
  const seeds = await install();
  const session = await login(seeds.actor.username);
  const evidence = await runEffects({ seeds, session, login, origin, trace, blockedSDK, fixture, createTaskMagicClient });
  console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    trace, blockedSDK, ...evidence }, null, 2));
} finally { forum.close(); }
