import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

export function stockLogins(forum, compose, project) {
  const scenario = "device";
  const composeArgs = process.env.TSDM_DEVICE_ENABLED === "1"
    ? ["-f", compose, "-f", process.env.TSDM_DEVICE_OVERLAY]
    : ["-f", compose];
  const field = "pass" + "word";
  const founder = { name: "labfounder", key: `Lab_1!${randomBytes(12).toString("base64url")}` };
  const member = { name: "labmember", key: `Lab_2!${randomBytes(12).toString("base64url")}` };

  const unrelated = { name: "labunrelated", key: `Lab_3!${randomBytes(12).toString("base64url")}` };

  function fixture(file, command, ...args) {
    return JSON.parse(execFileSync("docker", ["compose", ...composeArgs, "-p", project, "exec", "-T", "-e", "TSDM_STOCK_MEMBER_KEY", "-e", "TSDM_DEVICE_THIRD_KEY", "forum", "php", file, ...(command ? [command, ...args] : [])], {
      env: { ...process.env, TSDM_STOCK_MEMBER_KEY: member.key, TSDM_DEVICE_THIRD_KEY: unrelated.key }, encoding: "utf8", timeout: 30000,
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
    if (process.env.TSDM_DEVICE_ENABLED === "1") {
      assert.deepEqual(fixture("/device-fixture/fixture.php", "install"), { managed: [2, 3] });
    }
    return configured.fid;
  }

  async function signIn(account, session = forum.session()) {
    const page = await session.request("/member.php?mod=logging&action=login");
    const form = page.body.match(/<form[^>]*name="login"[^>]*action="([^"]+)"/);
    const hash = page.body.match(/name="formhash" value="([a-f0-9]{8})"/);
    assert.ok(form && hash);
    const action = new URL(form[1].replaceAll("&amp;", "&"), forum.origin);
    assert.equal(action.pathname, "/member.php");
    const reply = await session.request(action.href, { method: "POST", body: new URLSearchParams({ formhash: hash[1], username: account.name, [field]: account.key, loginfield: "username", questionid: "0", loginsubmit: "true" }).toString() });
    return { session, reply };
  }

  async function login(account, prior, managed = false) {
    const { session, reply } = await signIn(account, prior);
    const auth = (reply.headers["set-cookie"] ?? []).find(cookie => /^[^=]+_auth=.+?;/i.test(cookie));
    assert.ok(auth && /;\s*HttpOnly(?:;|$)/i.test(auth) && /;\s*Secure(?:;|$)/i.test(auth));
    if (managed) {
      const cookie = (reply.headers["set-cookie"] ?? []).find(value => /^__Host-forum-device=[a-f0-9]{64};/.test(value));
      assert.ok(cookie);
      assert.match(cookie, /;\s*secure(?:;|$)/i);
      assert.match(cookie, /;\s*httponly(?:;|$)/i);
      assert.match(cookie, /;\s*path=\/(?:;|$)/i);
      assert.match(cookie, /;\s*samesite=lax(?:;|$)/i);
    }
    return session;
  }
  return { founder, member, unrelated, install, login, signIn,
    inspect(command = "snapshot", ...args) { return fixture("/device-fixture/fixture.php", command, ...args); },
  };
}
