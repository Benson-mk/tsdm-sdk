import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

// Failures: the fixture confuses post-table and thread-table placement, a selection can
// dispatch twice, or the result claims a whole-thread recycle when only its posts moved.
const origin = "https://forum.test";
const owner = Object.freeze({ memberId: "1", continuity: "disposable-authored-thread" });
const native = { representation: "native" };
const primary = { tid: 12200, pid: 12201, threadTable: "0", postTable: "1" };
const archived = { tid: 12100, pid: 12101, threadTable: "1", postTable: "0" };
const survivor = { tid: 12300, pid: 12301 };

export async function modcpAuthoredThreadInstalled({ origin: actualOrigin, founder, member, credentials, state }) {
  const { fid } = state("seed-native-authored-posts");
  const forumId = String(fid);
  state("configure-exact-modcp-recycle", forumId);
  state("seed-native-authored-thread-placement", forumId);
  const observe = () => state("observe-native-authored-thread-placement", forumId);
  const requests = [];
  let approved;
  let fault;
  let appAttempts = 0;
  let archivalMarkup;
  const transport = { async request(destination, request, caller = "sdk") {
    const url = new URL(destination);
    const query = Object.fromEntries(url.searchParams);
    const selection = new URLSearchParams(request.body);
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the authored-thread replay");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(url.hash, "");
      assert.equal(url.searchParams.size, Object.keys(query).length);
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (request.method === "POST") {
        assert.equal(query.mod, "modcp");
        assert.equal(request.effect, true);
        assert.match(selection.get("formhash"), /^[a-f0-9]{8}$/);
        if (query.action === "thread") {
          assert.ok(approved, "A fixture thread needs one explicit whole-thread approval");
          assert.equal(query.op, "post");
          const { pid, postTable } = approved;
          assert.deepEqual(selection.getAll("delete[]"), [String(pid)]);
          assert.equal(selection.size, 7);
          assert.deepEqual(Object.fromEntries([...selection].filter(([key]) => key !== "formhash")), {
            fid: forumId, posttableid: postTable, do: "delete", deletesubmit: "true", nocredit: "1", "delete[]": String(pid),
          });
          assert.equal(observe().recycle, 1);
          dispatch = approved;
          approved = null;
        } else {
          assert.equal(query.action, "login");
        }
      } else {
        assert.equal(request.method, "GET");
        assert.equal(request.body, undefined);
        if (query.mod === "modcp") assert.ok(["home", "thread", "recyclebin"].includes(query.action));
        else assert.ok(query.mod === "viewthread" || query.mod === "redirect" && query.goto === "findpost");
        assert.equal(request.effect, query.action === "thread" && query.do === "search");
      }
    } catch (error) { fault = error; throw error; }
    const response = await founder.request(url.pathname + url.search, {
      method: request.method, body: request.body, referer: origin + "/", headers: { Host: "forum.test" },
    });
    const headers = { ...response.headers };
    if (typeof headers.location === "string") {
      const target = new URL(headers.location, actualOrigin);
      if (target.origin === actualOrigin) headers.location = origin + target.pathname + target.search + target.hash;
    }
    const traceURL = new URL(url);
    for (const key of ["formhash", "modthreadkey"]) traceURL.searchParams.delete(key);
    requests.push({ caller, method: request.method, route: traceURL.pathname + traceURL.search, status: response.status,
      effect: request.effect, dispatch });
    if (query.do === "search" && query.posttableid === archived.postTable) archivalMarkup = response.body;
    return { status: response.status, url: destination, contentType: String(headers["content-type"]),
      body: response.body, headers, redirect: "none" };
  } };
  const panel = createModeratorPanelClient({ origin, session: () => owner, transport });

  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  async function render({ tid, pid }) {
    let target = new URL(`/forum.php?mod=viewthread&tid=${tid}`, actualOrigin);
    const hops = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await member.request(target.href);
      if (![301, 302].includes(response.status)) {
        return { tid, status: response.status, opener: response.body.includes(`id="post_${pid}"`), hops };
      }
      assert.equal(typeof response.headers.location, "string");
      const next = new URL(response.headers.location, target);
      const params = next.searchParams;
      const mod = params.get("mod");
      assert.equal(next.origin, actualOrigin);
      assert.equal(next.pathname, "/forum.php");
      assert.equal(params.get("tid"), String(tid));
      assert.ok(mod === "viewthread" || mod === "redirect" && params.get("goto") === "lastpost");
      hops.push({ route: next.pathname + next.search, status: response.status });
      target = next;
    }
    throw new Error(`Could not read the ordinary fixture thread ${tid}: ${JSON.stringify(hops)}`);
  }
  async function bin() {
    const page = expect(await panel.readRecycleBin("threads", forumId, 1, "native"), "recycle-bin").page;
    assert.equal(page.hasNext, false);
    return page.items.map(({ threadId, authorId }) => [threadId, authorId]);
  }
  function expectPlacement(snapshot, target) {
    const inTables = snapshot.threads.filter(row => row.tid === target.tid);
    assert.equal(inTables.length, 1);
    assert.equal(inTables[0].table, target.threadTable);
    assert.equal(String(inTables[0].posttableid), target.postTable);
    const opener = snapshot.posts.find(post => post.pid === target.pid);
    assert.deepEqual([opener.tid, opener.first, opener.authorid, opener.table], [target.tid, 1, 3, target.postTable]);
    const children = snapshot.posts.filter(post => post.tid === target.tid);
    assert.ok(children.some(post => post.invisible === -5));
    assert.ok(children.some(post => post.authorid === 2));
  }
  async function search(target) {
    const start = expect(await panel.readSearch("posts", forumId, native), "search-page");
    return panel.search(start.page, { posttableid: target.postTable, threadoption: "1",
      users: "labthird", starttime: "2019-12-30", endtime: "2020-01-01" }, true);
  }
  async function prepare(target) {
    const searched = expect(await search(target), "search-page");
    assert.ok(searched.page.items.some(row => row.id === String(target.pid) && row.threadId === String(target.tid) &&
      row.authorId === "3" && row.forumId === forumId));
    const result = await panel.preparePostDeletion(searched.page, [String(target.pid)], true);
    const { plan } = expect(result, "post-deletion-plan");
    assert.deepEqual(plan.targets.map(row => [row.postId, row.threadId, row.role]),
      [[String(target.pid), String(target.tid), "opening-post"]]);
    assert.equal(plan.postTableId, target.postTable);
    assert.equal(plan.keepCredits, true);
    return plan;
  }
  async function dispatch(target, plan, index) {
    const requestCount = requests.length;
    expect(await panel.submitPostDeletion(plan, false), "not-confirmed");
    assert.equal(requests.length, requestCount);
    approved = target;
    const result = await panel.submitPostDeletion(plan, true);
    if (fault) throw fault;
    assert.equal(approved, null, JSON.stringify({ result, requests }));
    assert.equal(requests.filter(row => row.dispatch).length, index);
    expect(await panel.submitPostDeletion(plan, true), "stale");
    return result;
  }

  const login = expect(await panel.readDashboard(native), "panel-login");
  expect(await panel.login(login.form, credentials.key, true), "dashboard");
  const visibleBefore = [];
  for (const target of [primary, archived, survivor]) visibleBefore.push(await render(target));
  assert.ok(visibleBefore.every(row => row.status === 200 && row.opener), JSON.stringify(visibleBefore));
  assert.deepEqual(await bin(), []);
  const primaryPlan = await prepare(primary);
  const baseline = observe();
  expectPlacement(baseline, primary);
  expectPlacement(baseline, archived);
  const primaryResult = await dispatch(primary, primaryPlan, 1);
  assert.equal(primaryResult.kind, "completed", JSON.stringify({ primaryResult, requests }));
  const primaryState = observe();
  assert.deepEqual(primaryState.threads, baseline.threads.map(row => row.tid === primary.tid ?
    { ...row, displayorder: -1, digest: 0, moderated: 1 } : row));
  assert.deepEqual(primaryState.posts, baseline.posts.map(row => row.tid === primary.tid ? { ...row, invisible: -1 } : row));
  assert.deepEqual(primaryState.credit, baseline.credit);
  const afterPrimaryBin = await bin();
  assert.deepEqual(afterPrimaryBin, [[String(primary.tid), "3"]]);
  const primaryView = await render(primary);
  assert.equal(primaryView.opener, false);

  // Stock builds the result title from a base-table lookup. Use a cold thread
  // cache to observe the archived row with the absent title in both backends.
  state("clear-native-authored-thread-cache");
  const archivedSearch = await search(archived);
  expect(archivedSearch, "uncertain");
  assert.equal(requests.filter(row => row.dispatch).length, 1);
  const beforeArchive = observe();
  const matches = [...archivalMarkup.matchAll(/<form\b(?=[^>]*\bid="moderate")[^>]*>[\s\S]*?<\/form>/g)];
  assert.equal(matches.length, 1);
  const [form] = matches[0];
  const action = form.match(/^<form\b[^>]*\baction="([^"]+)"/)?.[1];
  const target = new URL(action?.replaceAll("&amp;", "&"), origin);
  assert.equal(target.href, `${origin}/forum.php?mod=modcp&action=thread&op=post`);
  const hash = form.match(/name="formhash" value="([a-f0-9]{8})"/)?.[1];
  assert.ok(hash);
  assert.ok(form.includes(`name="fid" value="${forumId}"`));
  assert.ok(form.includes(`name="posttableid" value="${archived.postTable}"`));
  assert.ok(/name="do" value="delete"/.test(form), "The form offers selected deletion");
  assert.ok(/name="deletesubmit"[^>]*value="true"/.test(form), "The form offers the submit control");
  assert.ok(/name="nocredit"[^>]*value="1"/.test(form), "The form offers the keep-credits choice");
  const row = [...form.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)].map(([html]) => html)
    .find(html => new RegExp(`name="delete\\[\\]"[^>]*value="${archived.pid}"`).test(html));
  assert.ok(row, "The stock form must offer the archived opener checkbox");
  assert.match(row, new RegExp(`goto=findpost(?:&amp;|&)pid=${archived.pid}(?:&amp;|&)ptid=${archived.tid}">\\s*</a>`));
  assert.match(row, /home\.php\?mod=space(?:&amp;|&)uid=3/);
  const body = new URLSearchParams({ formhash: hash, fid: forumId, posttableid: archived.postTable,
    do: "delete", deletesubmit: "true", nocredit: "1", "delete[]": String(archived.pid) });
  approved = archived;
  const archivedResponse = await transport.request(target.href, { method: "POST", body: body.toString(),
    fresh: true, effect: true, session: owner }, "stock-form-control");
  assert.equal(archivedResponse.status, 200);
  assert.equal(approved, null);
  assert.equal(requests.filter(row => row.dispatch).length, 2);
  const archivedState = observe();
  assert.deepEqual(archivedState.threads, beforeArchive.threads, JSON.stringify({ archivedSearch, requests }));
  assert.deepEqual(archivedState.posts, beforeArchive.posts.map(row => row.tid === archived.tid ? { ...row, invisible: -1 } : row));
  assert.deepEqual(archivedState.credit, beforeArchive.credit);
  const afterArchiveBin = await bin();
  assert.deepEqual(afterArchiveBin, afterPrimaryBin);
  const finalView = [await render(archived), await render(survivor)];
  assert.equal(finalView[0].opener, false);
  assert.deepEqual(finalView[1], visibleBefore[2]);
  assert.equal(appAttempts, 0);
  return { modcpAuthoredThread: { requests, appAttempts, selectedBoard: forumId, baseline, primaryState, archivedState,
    primaryResult, archivedSearch, stockArchivedFormStatus: archivedResponse.status, independentVisible: { before: visibleBefore, primary: primaryView, final: finalView },
    wholeThreadBin: { afterPrimary: afterPrimaryBin, afterArchive: afterArchiveBin } } };
}
