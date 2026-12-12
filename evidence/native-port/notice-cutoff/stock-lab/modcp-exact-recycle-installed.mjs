import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

const canonical = "https://forum.test";
const fixtureOwner = Object.freeze({ memberId: "1", continuity:"disposable-modcp" });
const native = { representation: "native" };
const candidates = [["0", "12102", "12100"], ["1", "12202", "12200"]];

export async function modcpExactRecycleInstalled({ origin, founder, credentials, state }) {
  const { fid } = state("seed-native-authored-posts");
  state("configure-exact-modcp-recycle", String(fid));
  const changePolicyAtDispatch = process.env.TSDM_NATIVE_STOCK_MODCP_RECYCLE_DRIFT === "1";
  const observe = () => state("observe-exact-modcp-recycle", String(fid));
  const trace = [];
  let fault, approval;
  let appAttempts = 0;
  let routeViolations = 0;
  const sdk = createModeratorPanelClient({ origin:canonical, session:() => fixtureOwner, transport: { async request(destination, request) {
    const url = new URL(destination);
    const safeDestination = `${url.pathname}${url.search}`;
    const action = url.searchParams.get("action");
    const operation = url.searchParams.get("op");
    const mod = url.searchParams.get("mod");
    const query = Object.fromEntries(url.searchParams);
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the native ModCP replay");
      }
      assert.equal(url.origin,canonical);
      assert.equal(url.pathname,"/forum.php");
      assert.equal(url.hash,"");
      assert.equal(request.fresh,true);
      assert.deepEqual(request.session,fixtureOwner);
      assert.ok(url.searchParams.size === Object.keys(query).length);
      if (request.method === "POST") {
        assert.equal(mod,"modcp");
        assert.ok(action === "login" || action === "thread" && operation === "post");
        assert.equal(request.effect,true);
        const fields = new URLSearchParams(request.body);
        assert.match(fields.get("formhash"),/^[a-f0-9]{8}$/);
        if (action === "thread") {
          assert.ok(approval,"A destructive request requires fixture approval");
          const { slot, pid } = approval;
          assert.equal(query.fid,undefined);
          assert.deepEqual([...fields.keys()].sort(), ["delete[]","deletesubmit","do","fid","formhash","nocredit","posttableid"].sort());
          assert.deepEqual(Object.fromEntries([...fields].filter(([key])=>key!=="formhash")), {
            fid:String(fid),do:"delete",posttableid:slot,deletesubmit:"true",nocredit:"1","delete[]":pid,
          });
          assert.equal(observe().recycle,1);
          dispatch = { slot,pid };
          if (changePolicyAtDispatch) {
            state("set-exact-modcp-recycle", String(fid), "0");
            assert.equal(observe().recycle, 0);
            dispatch.recycleAtDispatch = 0;
          }
          approval = null;
        }
      } else {
        assert.equal(request.method,"GET");
        assert.equal(request.body,undefined);
        if (mod === "modcp") assert.ok(["home","thread","recyclebinpost"].includes(action));
        else assert.ok(mod === "viewthread" || mod === "redirect" && query.goto === "findpost");
        assert.equal(request.effect,action === "thread" && query.do === "search");
      }
    } catch (error) { fault = error; routeViolations++; throw error; }
    const page = await founder.request(safeDestination, { method:request.method,body:request.body,headers:{ ...request.headers,Host:"forum.test" },referer:canonical+"/" });
    const headers = { ...page.headers };
    if (typeof headers.location === "string") {
      const target = new URL(headers.location,origin);
      if (target.origin === origin) headers.location = canonical + target.pathname + target.search + target.hash;
    }
    const location = typeof headers.location === "string" && new URL(headers.location,canonical);
    const redirectSummary = location && { origin:location.origin === canonical ? "forum" : "alternate", path:location.pathname, knownQuery:Object.fromEntries([...location.searchParams].filter(([key])=>["mod","tid","fid","page","goto","diy","mobile","fromuid","ordertype"].includes(key))) };
    trace.push({ destination:safeDestination,method:request.method,effect:request.effect,status:page.status,dispatch, ...(redirectSummary && {redirectSummary}) });
    if (dispatch?.slot === "1") throw new Error("Deliberately discarded stock reply after dispatch");
    return { status:page.status, body:page.body, contentType:String(page.headers["content-type"]),url:destination,headers,redirect:"none" };
  } } });
  function expect(result, expected) {
    if (fault) throw fault;
    assert.equal(result.kind,expected,JSON.stringify({result,trace}));
    return result;
  }
  const dashboard = expect(await sdk.readDashboard(native),"panel-login");
  expect(await sdk.login(dashboard.form, credentials.key, true),"dashboard");
  const before = observe();
  const outcomes = [];
  const binChecks = [];
  for (const [slot,pid,tid] of candidates) {
    assert.equal(typeof sdk.preparePostDeletion,"function");
    const found = expect(await sdk.readSearch("posts",String(fid),native),"search-page");
    const searched = expect(await sdk.search(found.page,{ posttableid:slot,threadoption:"2", users:"labmember",starttime:"2019-12-30",endtime:"2020-01-01" }, true),"search-page");
    let shown = searched.page;
    if (!shown.items.some(row=>row.id === pid)) shown = expect(await sdk.readSearchResults(shown,2),"search-page").page;
    assert.ok(shown.canDelete);
    assert.ok(shown.items.some(row=>row.id === pid && row.threadId === tid && row.forumId === String(fid) && row.authorId === "2"));
    const prepared = expect(await sdk.preparePostDeletion(shown,[pid],true),"post-deletion-plan");
    assert.deepEqual(prepared.plan.targets.map(target=>[target.postId,target.threadId,target.role]),[[pid,tid,"reply"]]);
    assert.equal(prepared.plan.keepCredits,true);
    assert.equal(prepared.plan.postTableId,slot);
    expect(await sdk.submitPostDeletion(prepared.plan,false),"not-confirmed");
    const observed = observe();
    assert.equal(observed.recycle, 1);
    approval = {slot,pid};
    const result = await sdk.submitPostDeletion(prepared.plan,true);
    if (fault) throw fault;
    assert.equal(approval,null,JSON.stringify({result,trace}));
    expect(result, "completed");
    const expectedState = changePolicyAtDispatch ? "post-missing" : "recycled";
    assert.deepEqual(result.observations.map(row=>[row.postId,row.threadId,row.state]),[[pid,tid,expectedState]]);
    expect(await sdk.submitPostDeletion(prepared.plan,true),"stale");
    const after = observe();
    assert.equal(after.recycle, changePolicyAtDispatch ? 0 : 1);
    assert.deepEqual(after.credit,observed.credit);
    for (const table of observed.tables) assert.deepEqual(after.tables.find(row=>row.tableId===table.tableId).posts,
      changePolicyAtDispatch ? table.posts.filter(post=>String(post.pid)!==pid) :
        table.posts.map(post=>String(post.pid)===pid ? {...post,invisible:-5} : post));
    assert.deepEqual(after.threads,observed.threads.map(thread=>String(thread.tid)===tid ? {...thread,replies:thread.replies-1} : thread));
    outcomes.push(result);
    if (changePolicyAtDispatch) {
      state("set-exact-modcp-recycle", String(fid), "1");
      const path = `/forum.php?mod=modcp&action=recyclebinpost&fid=${fid}&posttableid=${slot}`;
      const bin = await founder.request(path, { headers: { Host: "forum.test" }, referer: canonical + "/" });
      assert.equal(bin.status, 200);
      assert.match(bin.body, new RegExp(`<option value="${fid}"\\s+selected`));
      assert.match(bin.body, /<p class="emp">No related threads found<\/p>/);
      assert.doesNotMatch(bin.body, new RegExp(`name="moderate\\[\\]"\\s+value="${pid}"`));
      binChecks.push({ path, status: bin.status, postId: pid, state: "absent" });
    }
  }
  assert.equal(appAttempts,0);
  assert.equal(routeViolations,0);
  return { modcpInstalled: { trace,before,after:observe(),outcomes,appAttempts,routeViolations,
    ...(changePolicyAtDispatch && { recyclePolicyChangedAtDispatch: true, binChecks }) } };
}
