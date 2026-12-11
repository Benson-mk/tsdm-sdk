import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createTaskMagicClient } from "tsdm-sdk";
import { localHttps } from "./https.mjs";

const [archive, backend, ...compose] = process.argv.slice(2);
const randomKey = () => `Lab_1!${randomBytes(12).toString("base64url")}`;
const memberKey = randomKey();
const founderKey = randomKey();
const loginField = "pass" + "word";
const forum = await localHttps(backend);
const { origin } = forum;
const trace = [];
const checks = [];
const submitted = [];
let appAttempts = 0;
let evidence;

function fixture(operation) {
  return JSON.parse(execFileSync("docker", ["compose", ...compose, "exec", "-T", "-e", "TSDM_CALL_MEMBER_KEY", "forum", "php", "/call-fixture.php", operation], {
    encoding: "utf8", timeout: 30000, env: { ...process.env, TSDM_CALL_MEMBER_KEY: memberKey },
  }));
}

async function install() {
  const installer = forum.session();
  const options = new URLSearchParams({
    "dbinfo[dbhost]": "database", "dbinfo[dbname]": "forum_sync_stock", "dbinfo[dbuser]": "forum_sync_stock",
    "dbinfo[dbpw]": process.env.TSDM_STOCK_DB_KEY, "dbinfo[tablepre]": "pre_", "dbinfo[adminemail]": "founder@example.invalid", "dbinfo[forceinstall]": "1",
    "admininfo[username]": "callfounder", [`admininfo[${loginField}]`]: founderKey,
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

function sdk(jar, memberId, rewrite = (_, response) => response) {
  let owner = { memberId: String(memberId), continuity: "local-stock-login" };
  const program = createTaskMagicClient({ origin, session: () => owner, transport: {
    async request(address, request) {
      const target = new URL(address);
      assert.equal(target.origin, origin);
      if (target.pathname !== "/home.php" || ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key))) {
        appAttempts++;
        throw new Error("Attempted a request outside the native task/magic route");
      }
      assert.equal(request.effect, request.method === "POST");
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (request.method === "POST") {
        assert.equal(target.search, "?mod=magic&action=mybox&infloat=yes&inajax=1");
        const body = new URLSearchParams(request.body);
        assert.match(body.get("formhash"), /^[a-f0-9]{8}$/);
        submitted.push([...body].map(([key, value]) => [key, key === "formhash" ? "[redacted]" : value]));
      }
      const upstream = await jar.request(address, request);
      trace.push({ method: request.method, path: target.pathname + target.search, status: upstream.status });
      const response = rewrite(target, upstream);
      return { status: response.status, url: target.href, contentType: response.headers["content-type"] ?? "",
        body: response.body, redirect: response.headers.location ? "opaque" : "none" };
    },
  } });
  return { program, replaceSession() { owner = { ...owner, continuity: "replaced-session" }; } };
}

async function check(label, run) {
  await run();
  checks.push(label);
}

function assertWire(post, seeds, names) {
  const blog = String(seeds.blogid), card = String(seeds.magicid);
  assert.deepEqual(post, [["formhash", "[redacted]"], ["handlekey", "magics"], ["operation", "use"], ["magicid", card],
    ["id", `'.${blog}.'`], ["idtype", "'.blogid.'"], ...names.map(name => ["fusername[]", name]),
    ["usesubmit", "yes"], ["operation", "use"], ["magicid", card], ["idtype", "blogid"], ["id", blog]]);
}

try {
  const seeds = await install();
  const jar = await login(seeds.actor.username);
  const other = await login(seeds.friends[0].username);
  const { program: client } = sdk(jar, seeds.actor.uid);
  const blog = String(seeds.blogid), card = String(seeds.magicid);
  const blogPath = `/home.php?mod=space&uid=${seeds.actor.uid}&do=blog&id=${blog}`;
  assert.match((await jar.request(blogPath)).body, /id="a_magic_call"/);
  checks.push("Stock login and owned article expose Call");
  assert.equal(typeof client.prepareBlogCall, "function", "The installed SDK must expose native Call preparation");
  const [alice, bob, carol] = seeds.friends;
  const before = fixture("observe");
  assert.deepEqual(before.inventory, [{ uid: seeds.actor.uid, magicid: seeds.magicid, num: 3 }]);
  assert.deepEqual(before.notifications, []);
  assert.deepEqual(before.logs, []);

  await check("Reject malformed, foreign, and changed offers before POST", async () => {
    assert.equal((await client.prepareBlogCall("001")).kind, "invalid-input");
    const foreign = sdk(other, seeds.actor.uid).program;
    assert.equal((await foreign.prepareBlogCall(blog)).kind, "session-changed");
    const movedLink = sdk(jar, seeds.actor.uid, (url, response) => {
      if (url.searchParams.get("do") !== "blog") return response;
      return { ...response, body: response.body.replace(`mid=call&amp;idtype=blogid&amp;id=${blog}`, "mid=call&amp;idtype=blogid&amp;id=999")
        .replace(`mid=call&idtype=blogid&id=${blog}`, "mid=call&idtype=blogid&id=999") };
    }).program;
    assert.equal((await movedLink.prepareBlogCall(blog)).kind, "invalid-response");
    const wrongForm = sdk(jar, seeds.actor.uid, (url, response) => url.searchParams.get("mid") === "call"
      ? { ...response, body: response.body.replace(`name="id" value="${blog}"`, 'name="id" value="999"') } : response).program;
    assert.equal((await wrongForm.prepareBlogCall(blog)).kind, "invalid-response");
    assert.equal(submitted.length, 0);
  });

  const opened = await client.prepareBlogCall(blog);
  assert.equal(opened.kind, "blog-call-form");
  assert.deepEqual(opened.form, { blogId: blog, blogURL: origin + blogPath, magicId: card, name: seeds.magicName, count: 3 });
  await check("One-shot authority requires explicit approval, valid names and the original continuity", async () => {
    assert.equal((await client.confirmBlogCall(opened.form, [alice.username], false)).kind, "not-confirmed");
    for (const names of [[], [alice.username, alice.username], ["\n"], Array.from({ length: 11 }, (_, i) => `friend${i}`)])
      assert.equal((await client.confirmBlogCall(opened.form, names, true)).kind, "invalid-input");
    assert.equal((await client.confirmBlogCall({ ...opened.form }, [alice.username], true)).kind, "invalid-input");
    const replaced = sdk(jar, seeds.actor.uid);
    const offer = await replaced.program.prepareBlogCall(blog);
    assert.equal(offer.kind, "blog-call-form");
    replaced.replaceSession();
    assert.equal((await replaced.program.confirmBlogCall(offer.form, [alice.username], true)).kind, "session-changed");
    assert.equal(submitted.length, 0);
  });

  const names = [alice.username, bob.username];
  await check("One POST notifies exactly two queued friends and verifies the card decrement", async () => {
    const result = await client.confirmBlogCall(opened.form, names, true);
    assert.deepEqual(result, { kind: "used", blogId: blog, magicId: card,
      recipients: [alice, bob].map(friend => ({ memberId: String(friend.uid), username: friend.username })), remainingCount: 2 });
    assert.equal((await client.confirmBlogCall(opened.form, names, true)).kind, "invalid-input");
    assert.equal(submitted.length, 1);
    assertWire(submitted[0], seeds, names);
    const after = fixture("observe");
    assert.deepEqual(after.inventory, [{ uid: seeds.actor.uid, magicid: seeds.magicid, num: 2 }]);
    assert.deepEqual(after.notifications.map(row => row.uid), [alice.uid, bob.uid]);
    assert.deepEqual(after.members.map(row => row.newprompt), [0, 1, 1, 0]);
    assert.equal(after.logs.length, 1);
  });

  await check("A lost response stays uncertain despite a fresh inventory observation and is never resent", async () => {
    const interrupted = sdk(jar, seeds.actor.uid, (url, response) => {
      if (url.searchParams.get("action") === "mybox" && url.searchParams.has("infloat"))
        throw new Error("Confirm response was lost after the stock server handled the POST");
      return response;
    }).program;
    const offered = await interrupted.prepareBlogCall(blog);
    assert.equal(offered.kind, "blog-call-form");
    assert.equal(offered.form.count, 2);
    const result = await interrupted.confirmBlogCall(offered.form, [carol.username], true);
    assert.deepEqual(result, { kind: "uncertain", blogId: blog, magicId: card, recipients: null, remainingCount: 1 });
    assert.equal((await interrupted.confirmBlogCall(offered.form, [carol.username], true)).kind, "invalid-input");
    assert.equal(submitted.length, 2);
    assertWire(submitted[1], seeds, [carol.username]);
    const after = fixture("observe");
    assert.equal(after.logs.length, 2);
    assert.deepEqual(after.notifications.map(row => row.uid), [alice.uid, bob.uid, carol.uid]);
  });

  const last = await client.prepareBlogCall(blog);
  assert.equal(last.kind, "blog-call-form");
  assert.equal(last.form.count, 1);
  const mixed = [carol.username, "calloutside"];
  await check("Report the successful subset and verify removal of the final owned card", async () => {
    const used = await client.confirmBlogCall(last.form, mixed, true);
    assert.deepEqual(used, { kind: "partially-used", blogId: blog, magicId: card,
      recipients: [{ memberId: String(carol.uid), username: carol.username }], remainingCount: 0 });
    assert.equal(submitted.length, 3);
    assertWire(submitted[2], seeds, mixed);
    assert.equal((await client.prepareBlogCall(blog)).kind, "refused");
    assert.equal(submitted.length, 3);
  });

  await check("Independent stock usage page and primary database verify all exact blog effects", async () => {
    const logPage = await jar.request("/home.php?mod=magic&action=log&operation=uselog");
    assert.equal(logPage.status, 200);
    assert.match(logPage.body, /summary="Use Log"/);
    assert.ok(logPage.body.includes(seeds.magicName));
    const after = fixture("observe");
    const expectedNote = `mentioned you in the blog, <a href="${blogPath.slice(1)}" target="_blank">go check it out</a>`;
    assert.deepEqual(after.notifications.map(({ id, dateline, ...item }) => item), [...seeds.friends, carol].map(friend => ({
      uid: friend.uid, type: "magic", new: 1, authorid: seeds.actor.uid, author: seeds.actor.username, note: expectedNote,
      from_id: 0, from_idtype: "", from_num: 0, category: 3,
    })));
    assert.deepEqual(after.members, before.members.map(member => ({ ...member, newprompt: member.uid === seeds.actor.uid ? 0 : member.uid === carol.uid ? 2 : 1 })));
    for (const field of ["promptCategories", "friends", "catalog"]) assert.deepEqual(after[field], before[field]);
    const withoutViews = rows => rows.map(({ viewnum, ...blog }) => blog);
    assert.deepEqual(withoutViews(after.blogs), withoutViews(before.blogs));
    assert.ok(after.blogs[0].viewnum >= before.blogs[0].viewnum);
    assert.deepEqual(after.inventory, []);
    assert.deepEqual(after.logs.map(({ dateline, ...effect }) => effect), Array.from({ length: 3 }, () => ({
      uid: seeds.actor.uid, magicid: seeds.magicid, action: 2, amount: 1, credit: 0, price: 0, targetid: seeds.blogid, idtype: "blogid", targetuid: 0,
    })));
    evidence = { owner: seeds.actor.uid, blogId: blog, magicId: card, notified: after.notifications.map(row => row.uid),
      counters: after.members.map(row => [row.uid, row.newprompt]), inventory: after.inventory.length, exactTargetLogs: after.logs.length };
  });
  assert.equal(appAttempts, 0);
} finally {
  console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    checks, appAttempts, trace, submitted, evidence }, null, 2));
  forum.close();
}
