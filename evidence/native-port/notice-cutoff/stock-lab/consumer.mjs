import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createNoticeClient } from "tsdm-sdk";
import { localHttps } from "./https.mjs";
import { noticeRaces, refillPromptAfter } from "./races.mjs";
import { exerciseNoticePages } from "./notice-page-cases.mjs";
import { exerciseFollowCleanup } from "./follow-cleanup-cases.mjs";
import { exercisePokeReply } from "./poke-reply-cases.mjs";
import { exercisePokeIgnore } from "./poke-ignore-cases.mjs";
import { exerciseVisitComment } from "./visit-comment-cases.mjs";
import { exerciseCallNotice } from "./call-notice-cases.mjs";
import { exerciseDelete } from "./delnotice-cases.mjs";
import { promisify } from "node:util";
import { exerciseExpiry } from "./expiry-cases.mjs";
import { accountCleanupBaseline } from "./account-cleanup-stock.mjs";
import { deleteRaceLab } from "./delnotice-races.mjs";

// Failures: App fallback, wrong caller, count or cursor drift, implicit ack,
// SID/lastactivity writes, ordinary auth refusal bypass, and plugin bypass.
const [archive, backend, base, compose, project, ...composeFiles] = process.argv.slice(2);
const route = "/plugin.php?id=forum_notice%3Aunread";
const policy = "native-quiet-required";
const ackRoute = "/plugin.php?id=forum_notice%3Aseen";
const runAck = process.env.TSDM_NATIVE_NOTICE_ACK === "1";
const runFollowCleanup = process.env.TSDM_NATIVE_FOLLOW_CLEANUP === "1";
const runNoticePage = process.env.TSDM_NATIVE_NOTICE_PAGE === "1";
const useRedis = process.env.TSDM_NATIVE_NOTICE_REDIS === "1";
assert.ok(archive);
if (process.env.TSDM_NATIVE_NOTICE_RED === "1") {
  const origin = "https://forum.test";
  const calls = [];
  const sdk = createNoticeClient({ origin, session: () => ({ memberId: "1", continuity: "local" }), transport: {
    async request(url) { calls.push(url); throw Error("No network in the prior-archive check"); },
  } });
  await sdk.pollUnreadNotices({ since: 0, policy });
  assert.deepEqual(calls, [`${origin}${route}&since=0&limit=200`]);
  process.exit(0);
}
assert.ok(backend && base && compose && project);
const forum = await localHttps(backend);
const field = "pass" + "word";
const founder = { name: "labfounder", key: `Lab_1!${randomBytes(12).toString("base64url")}` };
const member = { name: "labmember", key: `Lab_2!${randomBytes(12).toString("base64url")}` };
const trace = [];
let appAttempts = 0;

function fixture(file, command, ...args) {
  return JSON.parse(execFileSync("docker", ["compose", ...composeFiles, "-p", project, "exec", "-T", "-e", "TSDM_STOCK_MEMBER_KEY", "-e", "TSDM_CALL_MEMBER_KEY", "-e", "TSDM_VISIT_MEMBER_KEY", "forum", "php", file, ...(command ? [command, ...args] : [])], {
    env: { ...process.env, TSDM_STOCK_MEMBER_KEY: member.key, TSDM_CALL_MEMBER_KEY: member.key, TSDM_VISIT_MEMBER_KEY: member.key }, encoding: "utf8", timeout: 30000,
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
  assert.equal(fixture("/fixture/configure.php").secondMemberId, 2);
  assert.deepEqual(fixture("/notice-fixture/state.php", "install"), { installed: true });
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

function client(session, memberId) {
  return createNoticeClient({ origin: forum.origin, session: () => ({ memberId, continuity: "login-cookie" }), transport: {
    async request(url, options) {
      const target = new URL(url);
      const acknowledgement = runAck && target.searchParams.get("id") === "forum_notice:seen";
      const nativePage = runNoticePage && target.pathname === "/home.php" && target.searchParams.get("mod") === "space" &&
        target.searchParams.get("do") === "notice";
      const nativeModule = target.pathname === "/plugin.php" && (target.searchParams.get("id") === "forum_notice:unread" || acknowledgement);
      const appRepresentation = [...target.searchParams.keys()].some(key => /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key));
      if (target.origin !== forum.origin || appRepresentation || (!nativePage && !nativeModule)) {
        appAttempts++;
        throw Error("Unexpected route in the App-free replay");
      }
      assert.equal(options.method, acknowledgement ? "POST" : "GET");
      assert.equal(options.fresh, true);
      assert.equal(options.effect, nativePage ? true : undefined);
      const response = await session.request(url, options);
      let authority;
      if (runAck && !acknowledgement && !nativePage && response.status === 200) {
        const decoded = JSON.parse(response.body);
        authority = {
          present: Boolean(decoded.ack),
          exactTime: decoded.ack?.ticket?.startsWith(`${decoded.time}.`) ?? false,
          hashValid: /^[a-f0-9]{8}$/.test(decoded.ack?.formhash ?? ""),
        };
      }
      trace.push({ method: options.method, path: target.pathname + target.search, status: response.status,
        continuation: target.searchParams.has("before"), acknowledgement, nativePage, authority });
      if (!acknowledgement && !nativePage) assertNoPresenceCookie(response);
      return { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "", redirect: response.headers.location ? "opaque" : "none" };
    },
  } });
}

function assertNoPresenceCookie(response) {
  assert.ok(!(response.headers["set-cookie"] ?? []).some(cookie => /_(?:sid|lip|lastact|lastvisit|ulastactivity)=/i.test(cookie)), "Quiet route emitted a presence cookie");
}

async function wire(session, path = route) {
  const result = await session.request(path);
  assertNoPresenceCookie(result);
  return result;
}

let nativePostRequests = 0;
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
  nativePostRequests++;
  return session.request(target.href, { method: "POST", body: fields.toString(), referer: new URL(path, forum.origin).href });
}

async function checkHeader(session, count, categories = null, pmCount = null) {
  const page = await session.request("/forum.php?mod=index");
  checkPromptControls(page.body, count, pmCount);
  if (categories !== null) {
    const menu = page.body.match(/<ul\b[^>]*id="myprompt_menu"[^>]*>[\s\S]*?<\/ul>/i)?.[0];
    assert.ok(menu, "The observer must see the stock prompt menu");
    const entries = [...menu.matchAll(/<em class="notice_([a-z]+)"><\/em>[^<]*<span class="rq">(\d+)<\/span>/gi)];
    assert.deepEqual(Object.fromEntries(entries.map(([, kind, total]) => [kind, Number(total)])), categories);
  }
}

function checkPromptControls(body, count, pmCount = null) {
  const notice = body.match(/<a\b[^>]*id="myprompt"[^>]*>[^<]*<\/a>/i)?.[0];
  const pm = body.match(/<a\b[^>]*id="pm_ntc"[^>]*>[\s\S]*?<\/a>/i)?.[0];
  assert.ok(notice && pm, "The observer must see both stock prompt controls");
  assert.equal(/class="[^"]*\bnew\b/.test(notice), count > 0, `Fresh header unread badge for ${count} expected notices`);
  if (count) assert.ok(notice.includes(`(${count})`));
  assert.match(pm, pmCount === 0 ? /class="prompt_news_0"/ : /class="(?:new|prompt_news)"/);

}

async function exerciseNativeProducer() {
  if (runAck) {
    assert.deepEqual(fixture("/notice-fixture/state.php", "verify-ack-config"), {
      keyConfigured: true, writerInstalled: true, driver: "db_driver_mysqli",
    });
  }
  const { fid } = fixture("/notice-fixture/state.php", "producer-settings");
  const author = await login(founder);
  const participant = await login(member);
  const sdk = client(author, "1");
  const subject = "Stock native notice producer fixture";
  const opening = await post(author, `/forum.php?mod=post&action=newthread&fid=${fid}`, {
    subject, message: "The disposable thread exercises notices from ordinary replies.", allownoticeauthor: "1",
  });
  const list = await author.request(`/forum.php?mod=forumdisplay&fid=${fid}`);
  const link = [...list.body.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi)].find((node) => node[2] === subject);
  assert.ok(link, `Opening did not appear on the board, ${opening.status}. ${opening.body.match(/<div[^>]*id="messagetext"[\s\S]{0,800}/i)?.[0] ?? ""}`);
  const thread = new URL(link[1].replaceAll("&amp;", "&"), forum.origin);
  const threadId = thread.searchParams.get("tid") ?? thread.pathname.match(/thread-(\d+)-/)?.[1];
  assert.match(threadId, /^[1-9]\d*$/);
  const replyRoute = `/forum.php?mod=post&action=reply&fid=${fid}&tid=${threadId}`;
  const readThread = `/forum.php?mod=viewthread&tid=${threadId}`;
  const observed = [];
  const polls = [];
  for (const [index, message] of ["First ordinary reply produces a grouped forum notice.", "Second ordinary reply refreshes the same grouped forum notice."].entries()) {
    const sent = await post(participant, replyRoute, { message });
    const page = await participant.request(readThread);
    assert.ok(page.body.includes(message), `Reply did not appear in the thread, ${sent.status}. ${sent.body.match(/<div[^>]*id="messagetext"[\s\S]{0,800}/i)?.[0] ?? ""}`);
    const poll = await sdk.pollUnreadNotices({ since: 0, coverage: "account", policy });
    assert.equal(poll.accountCoverage, "exhausted");
    assert.equal(poll.rows.length, 1);
    const snapshot = fixture("/notice-fixture/state.php", "producer-observe");
    assert.equal(snapshot.rows.length, 1);
    const row = snapshot.rows[0];
    assert.equal(poll.rows[0].id, String(row.id));
    assert.equal(poll.rows[0].dateline, Number(row.dateline));
    assert.equal(poll.rows[0].authorId, "2");
    assert.equal(poll.rows[0].type, "post");
    assert.equal(String(row.from_id), threadId);
    assert.equal(row.from_idtype, "post");
    assert.equal(Number(row.from_num), index + 1);
    assert.equal(Number(row.new), 1);
    assert.equal(Number(snapshot.prompts.newprompt), 1);
    assert.equal(Number(snapshot.prompts.newpm), 7);
    assert.equal(Number(snapshot.category.post), 1);
    observed.push(row);
    polls.push(poll);
    if (!index) await new Promise(resolve => setTimeout(resolve, 1100));
  }
  assert.equal(observed[0].id, observed[1].id);
  assert.ok(Number(observed[0].dateline) < Number(observed[1].dateline));
  if (runAck) {
    const observer = await login(founder);
    assert.deepEqual(fixture("/notice-fixture/state.php", "seed-ack-backlog"), {});
    const state = () => fixture("/notice-fixture/state.php", "ack-observe");
    const afterRefresh = state();
    await checkHeader(observer, 2);
    assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(polls[0]), { kind: "newer-unread" }, JSON.stringify(trace));
    assert.deepEqual(state(), afterRefresh, "A later grouped refresh must veto the entire clear");

    const fullPoll = () => sdk.pollUnreadNotices({ since: 0, coverage: "account", policy });
    const cutoff = await fullPoll();
    assert.equal(cutoff.accountCoverage, "exhausted");
    assert.equal(cutoff.rows.length, 2);
    const readAuthority = async session => {
      const page = await wire(session, `${route}&since=0&limit=200`);
      assert.equal(page.status, 200);
      const proof = JSON.parse(page.body).ack;
      assert.ok(proof && typeof proof.ticket === "string");
      return proof;
    };
    const liveAuthority = await readAuthority(author);
    const send = (session, proof = liveAuthority) => session.request(ackRoute, { method: "POST",
      body: new URLSearchParams({ formhash: proof.formhash, ticket: proof.ticket }).toString() });
    const wrongTicket = liveAuthority.ticket.slice(0, -1) + (liveAuthority.ticket.endsWith("0") ? "1" : "0");
    const wrongHash = liveAuthority.formhash.slice(0, -1) + (liveAuthority.formhash.endsWith("0") ? "1" : "0");
    for (const session of [observer, participant]) {
      const own = await readAuthority(session);
      assert.notEqual(own.formhash, liveAuthority.formhash);
      const refusal = await send(session, { ...own, ticket: liveAuthority.ticket });
      assert.equal(refusal.status, 403);
      assert.equal(JSON.parse(refusal.body).error, "authority");
    }
    assert.equal((await send(author, { ...liveAuthority, ticket: wrongTicket })).status, 403);
    const rejectedByCore = await send(author, { ...liveAuthority, formhash: wrongHash });
    assert.equal(rejectedByCore.status, 503);
    assert.match(rejectedByCore.headers["content-type"] ?? "", /^text\/html\b/);
    assert.deepEqual(await sdk.acknowledgeAllUnreadNotices({ ...cutoff }), { kind: "not-dispatched" });
    assert.deepEqual(state(), afterRefresh);
    assert.deepEqual(fixture("/notice-fixture/state.php", "refresh-at-cutoff", String(cutoff.nextSince), threadId), {});
    const equal = state();
    const grouped = equal.rows.find(row => row.from_idtype === "post");
    assert.equal(String(grouped.id), String(observed[0].id));
    assert.equal(Number(grouped.dateline), cutoff.nextSince);
    assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(cutoff), { kind: "newer-unread" });
    assert.deepEqual(state(), equal);
    assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(cutoff), { kind: "not-dispatched" });
    await checkHeader(observer, 2);

    await new Promise(resolve => setTimeout(resolve, 1100));
    const older = await fullPoll();
    assert.equal(older.accountCoverage, "exhausted");
    assert.ok(older.rows.every(row => row.dateline < older.nextSince));
    fixture("/notice-fixture/state.php", "inject-ack-failure");
    assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(older), { kind: "unknown-effect" });
    assert.equal(trace.at(-1)?.status, 503);
    assert.deepEqual(state(), equal, "The guard's transaction must roll back rows and both prompt stores");
    assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(older), { kind: "not-dispatched" });
    fixture("/notice-fixture/state.php", "remove-ack-failure");
    const cache = () => fixture("/notice-fixture/state.php", "notice-cache");
    const populated = { backend: "Redis", notice: 2, pm: 7, category: { post: 1, system: 1 } };
    const emptyCache = { backend: "Redis", notice: null, pm: null, category: null };
    const clear = async () => {
      assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(await fullPoll()), { kind: "cleared" }, JSON.stringify(trace));
    };
    if (useRedis) {
      assert.deepEqual(fixture("/notice-fixture/state.php", "prime-notice-cache"), populated);
      await refillPromptAfter(base, compose, project, async () => {
        await clear();
        assert.deepEqual(cache(), emptyCache);
      });
      assert.deepEqual(cache(), populated, "An older reader must actually refill both shared keys");
    } else await clear();
    const cleared = state();
    assert.deepEqual(cleared.other, equal.other);
    assert.deepEqual(cleared.rows.map(row => String(row.id)), equal.rows.map(row => String(row.id)));
    assert.ok(cleared.rows.every(row => Number(row.new) === 0 && Number(row.from_num) === 0));
    assert.equal(Number(cleared.prompts.newprompt), 0);
    assert.equal(Number(cleared.prompts.newpm), 7);
    assert.deepEqual(cleared.category, []);
    const empty = await client(observer, "1").pollUnreadNotices({ since: 0, coverage: "account", policy });
    assert.equal(empty.forumUnreadCount, 0);
    assert.equal(empty.accountCoverage, "exhausted");
    await checkHeader(observer, 0, {});
    const afterwards = "Third ordinary reply reopens the cleared grouped notice.";
    const writeAfterClear = () => post(participant, replyRoute, { message: afterwards });
    if (useRedis) {
      await refillPromptAfter(base, compose, project, writeAfterClear, 0);
      assert.deepEqual(cache(), { ...emptyCache, notice: 0, pm: 7 }, "A delayed empty snapshot must mask the notice in the raw cache");
    } else await writeAfterClear();
    assert.ok((await participant.request(readThread)).body.includes(afterwards));
    const restored = state();
    const restoredGroup = restored.rows.find(row => row.from_idtype === "post");
    assert.equal(String(restoredGroup.id), String(grouped.id));
    assert.equal(Number(restoredGroup.new), 1);
    assert.equal(Number(restoredGroup.from_num), 1);
    assert.equal(Number(restored.prompts.newprompt), 1);
    assert.equal(Number(restored.prompts.newpm), 7);
    assert.deepEqual(restored.category, { post: 1 });
    await checkHeader(observer, 1, { mypost: 1 });
    if (useRedis) {
      const status = await observer.request("/misc.php?mod=userstatus");
      assert.match(status.headers["content-type"] ?? "", /^application\/json\b/);
      const payload = JSON.parse(status.body);
      assert.equal(String(payload.uid), "1");
      checkPromptControls(payload.userstatus, 1);
      await checkHeader(participant, 1, { system: 1 });
    }
    fixture("/notice-fixture/state.php", "reopen-ack-backlog");
    const overlap = noticeRaces(base, compose, project);
    const groupId = String(grouped.id);
    const backlog = state();
    const systemRow = snapshot => snapshot.rows.find(row => row.from_idtype !== "post");
    const postRow = snapshot => snapshot.rows.find(row => row.from_idtype === "post");
    const beforeWriter = await fullPoll();
    assert.equal(beforeWriter.accountCoverage, "exhausted");
    assert.equal(beforeWriter.rows.length, 2);
    const writerMessage = "The overlapping reply holds the recipient lock first.";
    const writerFirst = await overlap(groupId, () => post(participant, replyRoute, { message: writerMessage }),
      () => sdk.acknowledgeAllUnreadNotices(beforeWriter));
    assert.deepEqual(writerFirst.results[1], { kind: "newer-unread" });
    assert.ok((await participant.request(readThread)).body.includes(writerMessage));
    const writerWon = state();
    assert.deepEqual(systemRow(writerWon), systemRow(backlog));
    assert.equal(String(postRow(writerWon).id), groupId);
    assert.equal(Number(postRow(writerWon).new), 1);
    assert.equal(Number(postRow(writerWon).from_num), 2);
    assert.ok(Number(postRow(writerWon).dateline) >= beforeWriter.nextSince);
    assert.deepEqual(writerWon.prompts, backlog.prompts);
    assert.deepEqual(writerWon.category, backlog.category);
    assert.deepEqual(writerWon.other, backlog.other);
    await checkHeader(observer, 2);

    await new Promise(resolve => setTimeout(resolve, 1100));
    const beforeClear = await fullPoll();
    assert.equal(beforeClear.accountCoverage, "exhausted");
    assert.equal(beforeClear.rows.length, 2);
    assert.ok(beforeClear.rows.every(row => row.dateline < beforeClear.nextSince));
    const clearMessage = "The overlapping reply arrives while the clear holds the recipient lock.";
    const acknowledgeFirst = () => overlap(groupId, () => sdk.acknowledgeAllUnreadNotices(beforeClear),
      () => post(participant, replyRoute, { message: clearMessage }));
    const clearFirst = useRedis ? await refillPromptAfter(base, compose, project, acknowledgeFirst) : await acknowledgeFirst();
    if (useRedis) assert.deepEqual(cache(), populated, "Outdated total and category map must both be in Redis");
    assert.deepEqual(clearFirst.results[0], { kind: "cleared" });
    assert.ok((await participant.request(readThread)).body.includes(clearMessage));
    const clearWon = state();
    assert.equal(String(systemRow(clearWon).id), String(systemRow(backlog).id));
    assert.equal(Number(systemRow(clearWon).new), 0);
    assert.equal(Number(systemRow(clearWon).from_num), 0);
    assert.equal(String(postRow(clearWon).id), groupId);
    assert.equal(Number(postRow(clearWon).new), 1);
    assert.equal(Number(postRow(clearWon).from_num), 1);
    assert.equal(Number(clearWon.prompts.newprompt), 1);
    assert.equal(Number(clearWon.prompts.newpm), 7);
    assert.deepEqual(clearWon.category, { post: 1 });
    assert.deepEqual(clearWon.other, backlog.other);
    await checkHeader(observer, 1, { mypost: 1 });
    const ackPosts = trace.filter(entry => entry.acknowledgement).length;
    assert.equal(ackPosts, 6);
    assert.equal(appAttempts, 0);
    console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      nativeSDKRequests: trace.length, nativeAcknowledgementPosts: ackPosts, appRequests: appAttempts,
      laterRefreshDeferred: true, exactCutoffDeferred: true, olderBacklogCleared: true, storageFailureRolledBack: true, writerAfterClearRestoredPrompt: true,
      otherMemberAndPmUnchanged: true, separateHeaderReadback: true, unauthorizedProofsRefused: true,
      ...(useRedis && { redis: { primedBothKeys: true, evictedBothKeys: true, lateRefillObserved: true, freshHeaderStayedCurrent: true, freshCategoryMenuStayedCurrent: true, cachedZeroDidNotHideNewBadge: true, userstatusAndOtherMemberVerified: true } }),
      overlap: {
        writerFirst: { waits: writerFirst.waits, acknowledgement: "newer-unread", unread: 2, groupedCount: 2 },
        acknowledgementFirst: { waits: clearFirst.waits, acknowledgement: "cleared", unread: 1, groupedCount: 1 },
      } }, null, 2));
    return;
  }
  assert.equal(appAttempts, 0);
  console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"), nativePostRequests, nativeSDKRequests: trace.length, appRequests: appAttempts, groupedSameIdRefreshed: true, promptCountStable: true, pmPromptUnchanged: true }, null, 2));
}

async function exerciseQuietPolling() {
  const anonymous = forum.session();
  const refusal = await wire(anonymous, `${route}&since=0&limit=200`);
  assert.equal(refusal.status, 401);
  const owner = await login(founder);
  const other = await login(member);
  const sdk = client(owner, "1");
  const seeded = fixture("/notice-fixture/state.php", "seed");
  assert.equal(seeded.unread, 203);
  const snapshot = fixture("/notice-fixture/state.php", "observe");
  const poll = await sdk.pollUnreadNotices({ since: 0, coverage: "account", policy });
  assert.equal(poll.route, "native-quiet");
  if (poll.accountCoverage !== "exhausted") {
    const reply = await owner.request(`${route}&since=0&limit=1`);
    throw Error(`Quiet scan stopped at ${poll.stop} after ${poll.rows.length} rows, HTTP ${trace.map(entry => entry.status).join(",")}. Probe ${reply.status} ${reply.headers["content-type"] ?? ""} ${reply.body.slice(0, 170)}`);
  }
  assert.equal(poll.forumUnreadCount, 203);
  assert.equal(poll.rows.length, 203);
  assert.equal(new Set(poll.rows.map(row => row.id)).size, 203);
  assert.equal(poll.rows[0].id, seeded.firstId);
  assert.equal(poll.rows.at(-1).id, seeded.lastId);
  assert.ok(BigInt(seeded.lastId) > BigInt(Number.MAX_SAFE_INTEGER));
  for (let index = 0; index < poll.rows.length; index++) {
    assert.equal(poll.rows[index].id, String(BigInt(seeded.firstId) - BigInt(index)));
  }
  assert.deepEqual(await sdk.acknowledgeAllUnreadNotices(poll), { kind: "not-dispatched" });
  const empty = await client(other, "2").pollUnreadNotices({ since: 0, coverage: "account", policy });
  assert.equal(empty.stop, "exhausted");
  assert.equal(empty.rows.length, 0);
  assert.equal((await client(other, "1").pollUnreadNotices({ since: 0, policy })).stop, "session-changed");
  assert.deepEqual(fixture("/notice-fixture/state.php", "observe"), snapshot, "Quiet and cross-member reads must leave data and presence unchanged");

  const first = await wire(owner, `${route}&since=0&limit=1`);
  assert.match(first.headers["cache-control"] ?? "", /\bno-store\b/);
  assert.equal(JSON.parse(first.body).has_more, 1);
  const belowAll = await wire(owner, `${route}&before=1_1&limit=1`);
  assert.equal(belowAll.status, 200);
  const below = JSON.parse(belowAll.body);
  assert.deepEqual([below.counts.notice, below.notices, below.has_more, below.next], [203, [], 0, null]);
  assert.equal((await wire(owner, `${route}&before=bad&limit=1`)).status, 400);
  assert.equal((await wire(owner, "/source/plugin/forum_notice/unread.inc.php")).status, 404);
  assert.equal((await wire(owner, "/plugin.php?redirect=forum_notice%3Aunread")).status, 404);
  assert.equal((await wire(owner, `${route}&since=0&limit=1&mod=logging`)).status, 400);
  assert.equal((await wire(owner, `/index.php?app=plugin&id=forum_notice%3Aunread&since=0&limit=1`)).status, 400);
  const post = await owner.request(`${route}&since=0&limit=1`, { method: "POST" });
  assertNoPresenceCookie(post);
  assert.equal(post.status, 405);
  fixture("/notice-fixture/state.php", "ban-session");
  const barred = await wire(owner, `${route}&since=0&limit=1`);
  assert.ok(!/^application\/json\b/.test(barred.headers["content-type"] ?? ""));
  assert.doesNotMatch(barred.body, /quiet-fixture notice/);
  fixture("/notice-fixture/state.php", "restore-session");
  fixture("/notice-fixture/state.php", "ban-ip");
  const blockedIp = await wire(owner, `${route}&since=0&limit=1`);
  assert.ok(!/^application\/json\b/.test(blockedIp.headers["content-type"] ?? ""));
  assert.doesNotMatch(blockedIp.body, /quiet-fixture notice/);
  fixture("/notice-fixture/state.php", "restore-ip");
  assert.deepEqual(fixture("/notice-fixture/state.php", "observe"), snapshot);
  const regular = await owner.request("/home.php?mod=spacecp");
  assert.ok((regular.headers["set-cookie"] ?? []).some(cookie => /_lastact=/i.test(cookie)));
  assert.notDeepEqual(fixture("/notice-fixture/state.php", "observe").presence, snapshot.presence);

  fixture("/notice-fixture/state.php", "close-sessions");
  // The SQL session implementation stores an encoded activity cookie. Start
  // the session-close check without that cookie from the preceding mode.
  owner.forgetCookiesWithSuffix("_ulastactivity");
  const closedSnapshot = fixture("/notice-fixture/state.php", "observe");
  const closed = await sdk.pollUnreadNotices({ since: 0, coverage: "account", policy });
  assert.equal(closed.stop, "exhausted");
  assert.equal(closed.rows.length, 203);
  fixture("/notice-fixture/state.php", "ban-ip");
  const closedBlockedIp = await wire(owner, `${route}&since=0&limit=1`);
  assert.ok(!/^application\/json\b/.test(closedBlockedIp.headers["content-type"] ?? ""));
  assert.doesNotMatch(closedBlockedIp.body, /quiet-fixture notice/);
  fixture("/notice-fixture/state.php", "restore-ip");
  assert.deepEqual(fixture("/notice-fixture/state.php", "observe"), closedSnapshot);
  const closedRegular = await owner.request("/home.php?mod=spacecp");
  assert.ok((closedRegular.headers["set-cookie"] ?? []).some(cookie => /_ulastactivity=/i.test(cookie)));
  const closedRegularState = fixture("/notice-fixture/state.php", "observe");
  assert.notEqual(closedRegularState.presence, closedSnapshot.presence);
  assert.equal(closedRegularState.notices, closedSnapshot.notices);
  assert.equal(appAttempts, 0);
  console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"), nativeSDKRequests: trace.length, nativeContinuationRequests: trace.filter(entry => entry.continuation).length, appRequests: appAttempts, unread: poll.rows.length, sharedSecondCursor: true, largeAdjacentIds: true, emptyContinuationRetainsCount: true, sessionBanRefused: true, ipBanRefused: true, presenceUnchanged: true, sessionClosePresenceUnchanged: true, sessionCloseIpBanRefused: true, sessionCloseControlChangedPresence: true, regularControlChangedPresence: true, noticeAndPmStateUnchanged: true }, null, 2));
}

try {
  await install();
  const pokeReply = process.env.TSDM_NATIVE_POKE_REPLY === "1";
  if (process.env.TSDM_NATIVE_STOCK_ACCOUNT_CLEANUP === "1") {
    assert.deepEqual(fixture("/fixture/space-greeting-fixture.php", "setup"), { thirdMemberId: "3" });
    const state = (command, ...args) => fixture("/notice-fixture/poke-ignore-fixture.php", command, ...args);
    const run = async operation => {
      const args = ["compose", ...composeFiles, "-p", project, "exec", "-T", "forum", "php", "/notice-fixture/poke-ignore-fixture.php", operation];
      const { stdout } = await promisify(execFile)("docker", args, { timeout: 35000 });
      return JSON.parse(stdout);
    };
    state("enable-pm");
    const result = await accountCleanupBaseline({ origin: forum.origin, founder: await login(founder), member: await login(member),
      observer: await login({ name: "labthird", key: member.key }), credentials: founder, state, run, client, checkHeader,
      loginApplicant: name => login({ name, key: member.key }),
      lab: deleteRaceLab(base, compose, project), scenario: process.env.TSDM_NATIVE_ACCOUNT_CLEANUP_CASE ?? "baseline" });
    assert.equal(appAttempts, 0);
    console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c", archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      guardEnabled: runAck, cache: useRedis ? "redis" : "sql-only", appAttempts, sdkRequests: trace, ...result }, null, 2));
  } else if (process.env.TSDM_NATIVE_EXPIRY === "1") {
    const configuration = fixture("/notice-fixture/state.php", "verify-ack-config");
    assert.deepEqual(configuration, { keyConfigured: runAck, writerInstalled: true, driver: "db_driver_mysqli" });
    const { candidateApplied } = fixture("/notice-fixture/expiry-fixture.php", "check-hook");
    assert.equal(candidateApplied, process.env.TSDM_NATIVE_EXPIRY_PATCH === "1");
    const sessions = new Map([["1", await login(founder)], ["2", await login(member)]]);
    fixture("/notice-fixture/poke-ignore-fixture.php", "enable-pm");
    const run = async operation => {
      const { stdout } = await promisify(execFile)("docker", ["compose", ...composeFiles, "-p", project, "exec", "-T", "forum",
        "php", "/notice-fixture/expiry-fixture.php", operation], { timeout: 35000 });
      return JSON.parse(stdout);
    };
    const result = await exerciseExpiry({ sessions, checkHeader, lab: deleteRaceLab(base, compose, project),
      noticeClient: uid => client(sessions.get(uid), uid), guardEnabled: runAck, run,
      state: operation => fixture("/notice-fixture/expiry-fixture.php", operation) });
    assert.equal(appAttempts, 0);
    console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
      archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      node: process.version, configuration, candidateApplied,
      cache: useRedis ? "redis" : "sql-only", appAttempts, noticeRequests: trace, ...result }, null, 2));
    assert.deepEqual(result.failures, [], "The native notice expiry job must coordinate with cutoff acknowledgment");
  } else if (pokeReply || process.env.TSDM_NATIVE_POKE_IGNORE === "1") {
    const configuration = fixture("/notice-fixture/state.php", "verify-ack-config");
    assert.deepEqual(configuration, { keyConfigured: runAck, writerInstalled: true, driver: "db_driver_mysqli" });
    assert.deepEqual(fixture("/fixture/space-greeting-fixture.php", "setup"), { thirdMemberId: "3" });
    const sessions = new Map([["1", await login(founder)], ["2", await login(member)], ["3", await login({ name: "labthird", key: member.key })]]);
    const run = pokeReply ? exercisePokeReply : exercisePokeIgnore;
    const result = await run({ origin: forum.origin, sessions, checkHeader, lab: deleteRaceLab(base, compose, project),
      noticeClient: uid => client(sessions.get(uid), uid), guardEnabled: runAck,
      state: (operation, ...args) => fixture("/notice-fixture/poke-ignore-fixture.php", operation, ...args) });
    assert.equal(appAttempts + result.appAttempts, 0);
    console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
      archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      node: process.version, configuration, candidateApplied: (pokeReply ? process.env.TSDM_NATIVE_POKE_REPLY_PATCH : process.env.TSDM_NATIVE_POKE_IGNORE_PATCH) === "1",
      cache: useRedis ? "redis" : "sql-only", noticeRequests: trace, ...result }, null, 2));
    assert.deepEqual(result.failures, [], `The native Poke ${pokeReply ? "Reply" : "Ignore"} writes must coordinate with cutoff acknowledgment`);
  } else if (process.env.TSDM_NATIVE_VISIT_COMMENT === "1") {
    const configuration = fixture("/notice-fixture/state.php", "verify-ack-config");
    assert.deepEqual(configuration, { keyConfigured: runAck, writerInstalled: true, driver: "db_driver_mysqli" });
    const seeds = fixture("/visit-fixture.php", "setup");
    const jars = new Map();
    for (const account of [seeds.actor, ...seeds.friends, seeds.noFriends]) {
      jars.set(account.uid, await login({ name: account.username, key: member.key }));
    }
    const result = await exerciseVisitComment({ origin: forum.origin, jars, seeds,
      noticeClient: uid => client(jars.get(uid), String(uid)), checkHeader, lab: deleteRaceLab(base, compose, project),
      state: (operation, ...args) => fixture("/notice-fixture/visit-comment-fixture.php", operation, ...args),
      observe: () => fixture("/visit-fixture.php", "observe"), guardEnabled: runAck });
    assert.equal(appAttempts + result.appAttempts, 0);
    console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
      archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      node: process.version, configuration, candidateApplied: process.env.TSDM_NATIVE_VISIT_COMMENT_PATCH === "1",
      cache: useRedis ? "redis" : "sql-only", noticeRequests: trace, ...result }, null, 2));
    assert.deepEqual(result.failures, [], "The native Visit wall notice batch must coordinate with cutoff acknowledgment");
  } else if (process.env.TSDM_NATIVE_CALL_NOTICE === "1") {
    const configuration = fixture("/notice-fixture/state.php", "verify-ack-config");
    assert.deepEqual(configuration, { keyConfigured: runAck, writerInstalled: true, driver: "db_driver_mysqli" });
    const seeds = fixture("/call-fixture.php", "setup");
    const [alice, bob] = seeds.friends;
    const loginCallMember = ({ username }) => login({ name: username, key: member.key });
    const author = await loginCallMember(seeds.actor);
    const recipient = await loginCallMember(alice);
    const secondRecipient = await loginCallMember(bob);
    const state = (operation, ...args) => fixture("/notice-fixture/call-notice-fixture.php", operation, ...args);
    state("enable-pm");
    const result = await exerciseCallNotice({ origin: forum.origin, author, recipient, secondRecipient, seeds,
      noticeClient: client(recipient, String(alice.uid)), secondNoticeClient: client(secondRecipient, String(bob.uid)), checkHeader, state,
      observe: () => fixture("/call-fixture.php", "observe"), lab: deleteRaceLab(base, compose, project), guardEnabled: runAck });
    assert.equal(appAttempts + result.appAttempts, 0);
    console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
      archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      node: process.version, configuration, candidateApplied: process.env.TSDM_NATIVE_CALL_NOTICE_PATCH === "1",
      cache: useRedis ? "redis" : "sql-only", noticeRequests: trace, ...result }, null, 2));
    assert.deepEqual(result.failures, [], "The native Call recipient batch must coordinate with cutoff acknowledgment");
  } else if (process.env.TSDM_NATIVE_NOTICE_DELETE === "1") {
    const localFixture = (operation, ...args) => fixture("/notice-fixture/state.php", operation, ...args);
    const configuration = localFixture("verify-ack-config");
    assert.deepEqual(configuration, { keyConfigured: runAck, writerInstalled: true, driver: "db_driver_mysqli" });
    const result = await exerciseDelete({ owner: await login(founder), other: await login(member), guest: forum.session(),
      ackClient: runAck ? client(await login(founder), "1") : undefined,
      fixture: localFixture, lab: deleteRaceLab(base, compose, project), guardEnabled: runAck });
    assert.equal(appAttempts, 0);
    console.log(JSON.stringify({ discuzCommit: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
      archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      node: process.version, configuration, candidateApplied: process.env.TSDM_NATIVE_NOTICE_DELETE_PATCH === "1",
      nativeSDKRequests: trace.length, nativeAcknowledgmentPosts: trace.filter(entry => entry.acknowledgement).length,
      appRequests: appAttempts, ...result }, null, 2));
    assert.deepEqual(result.failures, [], "Both real native requests must serialize on the recipient member row");
  } else if (runFollowCleanup) {
    const followFixture = (operation, ...args) => fixture("/notice-fixture/state.php", operation, ...args);
    followFixture("follow-cleanup-settings");
    const result = await exerciseFollowCleanup({ origin: forum.origin, owner: await login(founder), other: await login(member),
      observer: await login(founder), ackClient: runAck ? client(await login(founder), "1") : null,
      fixture: followFixture, overlap: noticeRaces(base, compose, project), checkHeader });
    assert.equal(appAttempts, 0);
    console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      cache: useRedis ? "redis" : "sql-only", acknowledgementEnabled: runAck,
      appRequests: appAttempts, nativeSDKRequests: trace.length, ...result }, null, 2));
    if (result.failures.length) process.exitCode = 1;
  } else if (runNoticePage) {
    const pageSession = await login(founder);
    const pageClient = client(pageSession, "1");
    const ackClient = client(await login(founder), "1");
    const cases = await exerciseNoticePages({ origin: forum.origin, pageSession, pageClient, ackClient,
      fixture: (operation, ...args) => fixture("/notice-fixture/state.php", operation, ...args), overlap: noticeRaces(base, compose, project) });
    assert.equal(appAttempts, 0);
    console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
      appRequests: appAttempts, nativeSDKRequests: trace.length, nativePageRequests: trace.filter(entry => entry.nativePage).length,
      nativeAcknowledgementPosts: trace.filter(entry => entry.acknowledgement).length, nativeBrowserIgnoreRequests: 2, cases }, null, 2));
  } else if (runAck || process.env.TSDM_NATIVE_NOTICE_PRODUCER === "1") {
    await exerciseNativeProducer();
  } else {
    await exerciseQuietPolling();
  }
} finally { forum.close(); }
