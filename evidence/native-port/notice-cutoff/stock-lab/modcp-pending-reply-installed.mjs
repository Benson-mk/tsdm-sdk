import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

// Failures: wrong board or base table, approval applied to a changed row, hidden side
// effects, stale or duplicate dispatch, or apparent queue removal without publication.
const native = { representation: "native" };
const thread = "14300";
const id = "14303";
const opener = "14301";
const sibling = "14302";
const waiting = "14304";
const modified = "Changed pending reply content after review";

export async function modcpPendingReplyInstalled({ origin, founder, observer, credentials, state }) {
  const verdict = process.env.TSDM_NATIVE_STOCK_MODCP_REPLY_VERDICT ?? "validate";
  assert.ok(["validate", "ignore", "delete-recycle", "delete-remove"].includes(verdict), `Unknown native reply verdict ${verdict}`);
  const deletion = verdict.startsWith("delete-");
  const policy = deletion ? (verdict === "delete-recycle" ? "1" : "0") : null;
  const decision = deletion ? "delete" : verdict;
  const reason = `Disposable native reply verdict ${verdict}`;
  const { fid } = state("seed-native-modcp-pending-reply", ...(deletion ? [policy] : []));
  const forumId = String(fid);
  const observe = () => state("observe-native-modcp-pending-reply");
  const owner = Object.freeze({ memberId: "1", continuity: "disposable-pending-reply" });
  const requests = [];
  let fault;
  let approved = false;
  let appAttempts = 0;
  let pendingMarkup;
  const panel = createModeratorPanelClient({ origin, session: () => owner, transport: { async request(destination, request) {
    const url = new URL(destination);
    const params = url.searchParams;
    const action = params.get("action");
    const dialog = params.get("dosubmit") === "1";
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the native pending queue replay");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(params.size, new Set(params.keys()).size);
      assert.equal(params.get("mod"), "modcp");
      assert.ok(["home", "login", "moderate", "recyclebinpost"].includes(action));
      if (action === "recyclebinpost") {
        assert.equal(policy, "1");
        assert.equal(request.method, "GET");
        assert.equal(request.effect, false);
        assert.deepEqual(Object.fromEntries(params), { mod: "modcp", action: "recyclebinpost", fid: forumId, posttableid: "0" });
      }
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (action === "moderate") {
        assert.equal(params.get("op"), "replies");
        assert.equal(params.get("fid"), forumId);
        if (request.method === "POST") {
          assert.equal(approved, true);
          assert.equal(params.get("inajax"), "1");
          assert.equal(params.get("infloat"), "yes");
          assert.equal(request.effect, true);
          const fields = new URLSearchParams(request.body);
          assert.equal(fields.size, 8);
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
          assert.deepEqual(Object.fromEntries([...fields].filter(([key]) => key !== "formhash")), {
            filter: "0", modact: decision, modsubmit: "1", handlekey: "mods", "moderate[]": id, posttableid: "0", reason,
          });
          approved = false;
          dispatch = { id, reason };
        } else {
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
          assert.equal(request.body, undefined);
          assert.equal(params.get("filter"), "0");
          if (dialog) {
            assert.equal(params.get("moderate[]"), id);
            assert.equal(params.get("modact"), decision);
            assert.equal(params.get("posttableid"), "0");
            assert.equal(params.get("inajax"), "1");
          } else {
            assert.ok([null, "2"].includes(params.get("page")));
          }
        }
      }
    } catch (error) { fault = error; throw error; }
    const response = await founder.request(url.href, { method: request.method, body: request.body, referer: origin + "/" });
    requests.push({ method: request.method, route: url.pathname + url.search, dispatch, status: response.status });
    if (action === "moderate" && request.method === "GET" && !dialog) pendingMarkup = response.body;
    return { status: response.status, url: destination, contentType: String(response.headers["content-type"]),
      body: response.body, headers: response.headers, redirect: "none" };
  } } });
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  const access = expect(await panel.readDashboard(native), "panel-login");
  expect(await panel.login(access.form, credentials.key, true), "dashboard");
  const before = observe();
  const read = async number => expect(await panel.readQueue("replies", forumId, number, native), "queue").page;
  const first = await read(1);
  assert.equal(first.hasNext, false);
  assert.deepEqual(first.items.map(item => item.id), before.pending.map(row => row.id));
  const offered = first.items.find(item => item.id === id);
  assert.equal(offered.author, "labmember");
  assert.ok(offered.actions.includes(decision));
  assert.equal(before.posts.find(row => row.pid === Number(id)).invisible, -2);
  assert.equal(before.pending.find(row => row.id === id).status, 0);
  async function publicOpen() {
    let target = new URL(`/forum.php?mod=viewthread&tid=${thread}`, origin);
    let response = await observer.request(target.href);
    for (let hop = 0; hop < 3 && [301, 302].includes(response.status); hop++) {
      assert.equal(typeof response.headers.location, "string");
      target = new URL(response.headers.location, target);
      assert.equal(target.origin, origin);
      assert.equal(target.pathname, "/forum.php");
      const params = target.searchParams;
      assert.equal(params.get("tid"), thread);
      assert.equal(params.has("modthreadkey"), false);
      assert.ok(params.get("mod") === "viewthread" || params.get("mod") === "redirect" && params.get("goto") === "lastpost");
      response = await observer.request(target.href);
    }
    function includesPost(pid, text) {
      const marker = response.body.indexOf(`id="post_${pid}"`);
      if (marker === -1) return false;
      return response.body.slice(marker).split(/<div[^>]*id="post_[0-9]+"/)[0].includes(text);
    }
    return { status: response.status, opener: includesPost(opener, "Disposable reply fixture opener"),
      sibling: includesPost(sibling, "Disposable visible sibling"), reply: includesPost(id, modified),
      originalReply: includesPost(id, "Disposable exact pending reply"), bystander: includesPost(waiting, "Disposable unselected pending reply") };
  }
  const outsideQueue = await observer.request(`/forum.php?mod=modcp&action=moderate&op=replies&fid=${forumId}&filter=0`);
  assert.ok(!outsideQueue.body.includes(`pidcheck_${id}`));
  const publicBefore = await publicOpen();
  assert.deepEqual(publicBefore, { status: 200, opener: true, sibling: true, reply: false, originalReply: false, bystander: false });
  assert.deepEqual(observe(), before);
  const execute = (page, confirmed) => panel.moderateQueue(page, id, decision, reason, confirmed);
  const controls = [];
  const readPolicy = () => state("read-native-modcp-reply-delete-policy", forumId);
  async function binRows() {
    const result = expect(await panel.readRecycleBin("posts", forumId, 1, "native", "0"), "recycle-bin");
    assert.equal(result.page.hasNext, false);
    assert.equal(result.page.postTableId, "0");
    return result.page.items.map(row => ({ id: row.id, threadId: row.threadId, authorId: row.authorId }));
  }
  if (deletion) {
    assert.deepEqual(readPolicy(), { recycle: Number(policy) });
    if (policy === "1") assert.deepEqual(await binRows(), []);
  }
  async function ignoredRows() {
    const path = `/forum.php?mod=modcp&action=moderate&op=replies&fid=${forumId}&filter=-3&posttableid=0`;
    const response = await founder.request(path);
    assert.equal(response.status, 200);
    const filters = response.body.match(/<select\b[^>]*name="filter"[^>]*>[\s\S]*?<\/select>/)?.[0];
    assert.ok(filters && /<option value="-3" selected="selected">Ignored Replies<\/option>/.test(filters),
      "The independent list must select Ignored Replies");
    const ids = [...response.body.matchAll(/id="pidcheck_(\d+)"/g)].map(([, selected]) => selected);
    controls.push({ stage: "ignored-list", route: path, status: response.status, ids });
    return ids;
  }
  if (verdict === "ignore") {
    const row = new RegExp(String.raw`id="pid_${id}"[\s\S]*?<\/p>`).exec(pendingMarkup)?.[0];
    assert.ok(row, "The pending page must offer the exact selected row");
    const offeredLinks = new Map([...row.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(Ignore|Reject)<\/a>/g)]
      .map(([, url, label]) => [label, new URL(url.replaceAll("&amp;", "&"), origin)]));
    for (const [label, action] of [["Ignore", "ignore"], ["Reject", "dismiss"]]) {
      const target = offeredLinks.get(label);
      assert.ok(target, `The stock row must offer ${label}`);
      assert.equal(target.origin, origin);
      assert.equal(target.pathname, "/forum.php");
      assert.equal(target.hash, "");
      assert.deepEqual(Object.fromEntries(target.searchParams), { mod: "modcp", action: "moderate", op: "replies",
        posttableid: "0", "moderate[]": id, modact: action, filter: "0", dosubmit: "1" });
      assert.equal(target.searchParams.size, 8);
      assert.ok(pendingMarkup.includes(`onclick="modthreads('${action}'); return false;"`));
    }
    const start = requests.length;
    expect(await panel.moderateQueue(first, id, "dismiss", reason, true), "invalid-input");
    assert.equal(requests.length, start);
    const reject = offeredLinks.get("Reject");
    for (const [key, value] of Object.entries({ fid: forumId, infloat: "yes", handlekey: "mods", inajax: "1" })) {
      reject.searchParams.set(key, value);
    }
    const dialog = await founder.request(reject.href);
    assert.equal(dialog.status, 200);
    assert.match(dialog.headers["content-type"], /^(?:text|application)\/xml\b/i);
    const scope = dialog.body.match(/<form\b[^>]*id="moderateform"[^>]*>[\s\S]*?<\/form>/)?.[0];
    assert.ok(scope && /name="modact" value="ignore"/.test(scope) &&
      /name="posttableid" value="0"/.test(scope) && /name="filter" value="0"/.test(scope) &&
      scope.includes(`name="moderate[]" value="${id}"`), "The stock Reject link must open the exact Ignore form");
    const heading = /<em\b[^>]*id="return_mods"[^>]*>([\s\S]*?)<\/em>/.exec(dialog.body)?.[1].replace(/\s+/g, " ").trim();
    assert.ok(heading?.startsWith("Ignore"), `The stock dialog heading is ${JSON.stringify(heading)}`);
    controls.push({ stage: "reject-confirmation", route: reject.pathname + reject.search, status: dialog.status,
      offeredStockChoices: { Ignore: "ignore", Reject: "dismiss" }, servedVerdict: "ignore", heading, id });
    assert.deepEqual(await ignoredRows(), []);
    assert.deepEqual(observe(), before);
  }
  const dispatches = () => requests.filter(row => row.dispatch);
  const start = requests.length;
  expect(await execute(first, false), "not-confirmed");
  expect(await execute({ ...first }, true), "stale");
  assert.equal(requests.length, start);
  state("change-native-modcp-pending-reply", modified);
  const changed = observe();
  assert.deepEqual(await execute(first, true), { kind: "refused", code: "queue-item-changed" });
  assert.equal(dispatches().length, 0);
  assert.deepEqual(observe(), changed);
  const refreshed = await read(1);
  assert.ok(refreshed.items.find(item => item.id === id).message.includes(modified));
  if (deletion) assert.deepEqual(readPolicy(), { recycle: Number(policy) });
  approved = true;
  const result = await execute(refreshed, true);
  expect(result, "completed");
  assert.deepEqual(result.confirmedIds, [id]);
  assert.equal(dispatches().length, 1);
  assert.equal(approved, false);
  expect(await execute(refreshed, true), "stale");
  const after = observe();
  assert.deepEqual(after.pending, verdict === "ignore"
    ? changed.pending.map(row => row.id === id ? { ...row, status: 1 } : row)
    : changed.pending.filter(row => row.id !== id));
  const reply = changed.posts.find(row => row.pid === Number(id));
  assert.equal(String(reply.tid), thread);
  assert.equal(reply.authorid, 2);
  assert.deepEqual(after.threads, verdict === "validate" ?
    changed.threads.map(row => ({ ...row, replies: row.replies + 1, lastpost: reply.dateline, lastposter: "labmember" })) : changed.threads);
  const invisible = verdict === "ignore" ? -3 : policy === "1" ? -5 : 0;
  const expectedPosts = policy === "0" ? changed.posts.filter(row => row.pid !== Number(id)) :
    changed.posts.map(row => row.pid === Number(id) ? { ...row, invisible } : row);
  assert.deepEqual(after.posts, expectedPosts);
  if (deletion) {
    const verifiedPolicy = readPolicy();
    assert.deepEqual(verifiedPolicy, { recycle: Number(policy) });
    const bin = policy === "1" ? await binRows() : null;
    if (bin) assert.deepEqual(bin, [{ id, threadId: thread, authorId: "2" }]);
    controls.push({ stage: "delete-readback", policy: verifiedPolicy, ...(bin && { bin }) });
  }
  const resultPage = await read(1);
  assert.deepEqual(resultPage.items.map(item => item.id), [waiting]);
  if (verdict === "ignore") assert.deepEqual(await ignoredRows(), [id]);
  const publicAfter = await publicOpen();
  assert.deepEqual(publicAfter, { ...publicBefore, reply: verdict === "validate" });
  assert.equal(appAttempts, 0);
  return { modcpPendingReply: { verdict, requests, appAttempts, before, changed, after, result, publicBefore, publicAfter,
    ordinaryQueueStatus: outsideQueue.status, controls } };
}
