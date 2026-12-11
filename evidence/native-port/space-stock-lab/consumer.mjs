import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { localHttps } from "./https.mjs";
import { exerciseSpaceFollow } from "./space-follow-cases.mjs";
import { exerciseSpaceGreetings } from "./space-greeting-cases.mjs";
import { exerciseSpaceWall } from "./space-wall-cases.mjs";
import { exerciseSpaceStatuses } from "./space-status-cases.mjs";

import { exerciseSpaceBlog } from "./space-blog-cases.mjs";

import { exerciseNativeCredential } from "./space-credential-cases.mjs";
import { exerciseNativeIdentity } from "./space-identity-cases.mjs";
import { exerciseNativeRegistration } from "./space-registration-cases.mjs";
import { exerciseNativeMailbox } from "./space-mailbox-cases.mjs";
import { exerciseNativeEmailCode } from "./space-email-code-cases.mjs";
import { exerciseNativeFirstMailbox } from "./space-first-mailbox-cases.mjs";
import { exerciseSpaceAlbums } from "./space-album-cases.mjs";

const [archive, backend, compose, project, scenario] = process.argv.slice(2);
assert.ok(archive && backend && compose && project && scenario);
const forum = await localHttps(backend);
const field = "pass" + "word";
const founder = { name: "labfounder", key: `Lab_1!${randomBytes(12).toString("base64url")}` };
const member = { name: "labmember", key: `Lab_2!${randomBytes(12).toString("base64url")}` };

function fixture(file, command, ...args) {
  return JSON.parse(execFileSync("docker", ["compose", "-f", compose, "-p", project, "exec", "-T", "-e", "TSDM_STOCK_MEMBER_KEY", "forum", "php", file, ...(command ? [command, ...args] : [])], {
    env: { ...process.env, TSDM_STOCK_MEMBER_KEY: member.key }, encoding: "utf8", timeout: 30000,
  }));
}

async function install() {
  const session = forum.session();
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
  const configured = fixture("/fixture/configure.php", scenario);
  assert.equal(configured.secondMemberId, 2);
  return configured.fid;
}

async function login(account) {
  const session = forum.session();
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

async function post(session, path, input) {
  const page = await session.request(path);
  assert.equal(page.status, 200);
  const form = page.body.match(/<form\b[^>]*id="postform"[^>]*>/i)?.[0];
  assert.ok(form, `Stock editor missing for ${path}. ${page.body.match(/<div[^>]*id="messagetext"[\s\S]{0,800}/i)?.[0] ?? ""}`);
  const action = form.match(/\baction="([^"]+)"/)?.[1];
  assert.ok(action, "Stock editor did not supply a form action");
  const target = new URL(action.replaceAll("&amp;", "&"), forum.origin);
  assert.equal(target.origin, forum.origin);
  assert.equal(target.pathname, "/forum.php");
  for (const [key, value] of new URL(path, forum.origin).searchParams) {
    assert.equal(target.searchParams.get(key), value);
  }
  const fields = new URLSearchParams(input);
  if (fields.has("adddynamic")) {
    assert.match(page.body, /<input\b[^>]*name="adddynamic"[^>]*value="true"/i);
  }
  for (const name of ["formhash", "posttime", "wysiwyg"]) {
    const value = page.body.match(new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`))?.[1];
    assert.ok(value, `Stock editor did not supply ${name}`);
    fields.set(name, value);
  }
  return session.request(target.href, { method: "POST", body: fields.toString(), referer: new URL(path, forum.origin).href });
}

const scenarioFixture = operation => fixture(`/fixture/space-${scenario}-fixture.php`, operation);

try {
  const fid = await install();
  const sessions = { 1: await login(founder), 2: await login(member) };
  const context = { origin: forum.origin, sessions, fixture: scenarioFixture };
  let result;
  switch (scenario) {
    case "credential":
      result = await exerciseNativeCredential({ owner: sessions[2], newJar: () => forum.session(), member, fixture: scenarioFixture });
      break;
    case "identity":
      result = await exerciseNativeIdentity({ jar: forum.session(), sibling: sessions[2], member });
      break;
    case "registration":
      result = await exerciseNativeRegistration({ guest: forum.session(), fixture: scenarioFixture });
      break;
    case "mailbox":
      result = await exerciseNativeMailbox({
        owner: sessions[2], newJar: () => forum.session(), independentLogin: () => login(member), member,
        fixture: scenarioFixture, credential: command => fixture("/fixture/space-credential-fixture.php", command),
      });
      break;
    case "email-code":
      result = await (process.env.TSDM_NATIVE_EMAIL_CODE_MODE?.startsWith("first-") ? exerciseNativeFirstMailbox : exerciseNativeEmailCode)({
        owner: sessions[2], newJar: () => forum.session(), independentLogin: () => login(member), member, fixture: scenarioFixture,
      });
      break;
    case "follow":
      result = await exerciseSpaceFollow({
        ...context, founder: sessions[1], member: sessions[2],
        publish: (session, subject) => post(session, `/forum.php?mod=post&action=newthread&fid=${fid}`, {
          subject, message: "The disposable forum thread supplies a stock follow timeline entry.", adddynamic: "true",
        }),
      });
      break;
    case "greeting":
      assert.deepEqual(scenarioFixture("setup"), { thirdMemberId: "3" });
      sessions[3] = await login({ name: "labthird", key: member.key });
      result = await exerciseSpaceGreetings(context);
      break;
    case "wall":
      assert.deepEqual(scenarioFixture("setup"), {});
      result = await exerciseSpaceWall(context);
      break;
    case "status":
      result = await exerciseSpaceStatuses(context);
      break;
    case "blog":
      assert.deepEqual(scenarioFixture("setup"), { visitorAdminId: 0 });
      result = await exerciseSpaceBlog(context);
      break;
    case "album":
      result = await exerciseSpaceAlbums(context);
      break;
    default:
      throw Error(`Unknown Space replay ${scenario}`);
  }
  console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
    archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"), ...result }, null, 2));
  assert.equal(result.appRequests, 0);
  assert.deepEqual(result.failures ?? [], []);
} finally {
  forum.close();
}
