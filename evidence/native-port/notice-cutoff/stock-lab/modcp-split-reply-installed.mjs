import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

// Failures: the stock pager moves a review into the base table, the exact
// confirmation uses a different slot, or a verdict affects a sibling or base row.
const split = { representation: "native", postTableId: "1" };
const parent = "14300";
const publish = "14303";
const ignore = "14304";
const remove = "14305";
const base = "14502";
const reason = "Disposable exact split-post-table review";

export async function modcpSplitReplyInstalled({ origin, founder, observer, credentials, state }) {
  const recycle = process.env.TSDM_NATIVE_STOCK_MODCP_SPLIT_RECYCLE !== "0";
  const { fid } = state("seed-native-modcp-pending-reply", recycle ? "1" : "0");
  const forumId = String(fid);
  state("seed-native-modcp-split-reply", forumId);
  const observe = () => state("observe-native-modcp-split-reply");
  const owner = Object.freeze({ memberId: "1", continuity: "disposable-split-reply" });
  const requests = [];
  let approved;
  let appAttempts = 0;
  let fault;
  let badConfirmation = false;
  const panel = createModeratorPanelClient({ origin, session: () => owner, transport: { async request(destination, request) {
    const url = new URL(destination);
    const args = url.searchParams;
    const action = args.get("action");
    const dialog = args.get("dosubmit") === "1";
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the split reply replay");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(args.size, new Set(args.keys()).size);
      assert.equal(args.get("mod"), "modcp");
      assert.ok(["home", "login", "moderate", "recyclebinpost"].includes(action));
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (action === "moderate") {
        assert.equal(args.get("op"), "replies");
        assert.equal(args.get("fid"), forumId);
        if (request.method === "POST") {
          assert.ok(approved && !badConfirmation, "A fixture verdict requires an exact qualified approval");
          assert.equal(args.get("inajax"), "1");
          assert.equal(args.get("infloat"), "yes");
          assert.equal(request.effect, true);
          const fields = new URLSearchParams(request.body);
          assert.equal(fields.size, 8);
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
          assert.deepEqual(Object.fromEntries([...fields].filter(([key]) => key !== "formhash")), {
            filter: "0", modact: approved.verdict, modsubmit: "1", handlekey: "mods", "moderate[]": approved.id,
            posttableid: "1", reason,
          });
          dispatch = approved;
          approved = null;
        } else {
          assert.equal(request.method, "GET");
          assert.equal(args.get("filter"), "0");
          assert.ok(["0", "1", "2", "19"].includes(args.get("posttableid")), "Every split replay read must retain its requested slot");
          assert.equal(request.effect, false);
          if (dialog) {
            assert.ok(approved);
            assert.equal(args.get("posttableid"), "1");
            assert.equal(args.get("modact"), approved.verdict);
            assert.equal(args.get("moderate[]"), approved.id);
          }
        }
      } else if (action === "recyclebinpost") {
        assert.equal(recycle, true);
        assert.equal(request.method, "GET");
        assert.equal(args.get("fid"), forumId);
        assert.equal(args.get("posttableid"), "1");
      }
    } catch (error) { fault = error; throw error; }
    const response = await founder.request(url.href, { method: request.method, body: request.body, referer: origin + "/" });
    const trace = { method: request.method, route: url.pathname + url.search, status: response.status, dispatch };
    let body = response.body;
    if (action === "moderate" && request.method === "GET" && !dialog && args.get("posttableid") === "1" && !args.has("page")) {
      const next = /<a href="([^"]+)" class="nxt"/.exec(body)?.[1];
      if (next) {
        const served = new URL(next.replaceAll("&amp;", "&"), origin);
        assert.equal(served.searchParams.get("page"), "2");
        assert.equal(served.searchParams.has("posttableid"), false);
        trace.stockContinuationOmitsTable = true;
      }
    }
    if (badConfirmation && dialog) {
      body = body.replace('name="posttableid" value="1"', 'name="posttableid" value="0"');
      assert.notEqual(body, response.body);
      trace.changedConfirmation = true;
    }
    requests.push(trace);
    return { status: response.status, url: destination, contentType: String(response.headers["content-type"]),
      body, headers: response.headers, redirect: "none" };
  } } });
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  async function ordinaryThread() {
    let target = new URL(`/forum.php?mod=viewthread&tid=${parent}`, origin);
    let response = await observer.request(target.href);
    for (let hop = 0; hop < 3 && [301, 302].includes(response.status); hop++) {
      assert.equal(typeof response.headers.location, "string");
      target = new URL(response.headers.location, target);
      assert.equal(target.origin, origin);
      assert.equal(target.pathname, "/forum.php");
      const args = target.searchParams;
      assert.equal(args.get("tid"), parent);
      assert.equal(args.has("modthreadkey"), false);
      assert.ok(args.get("mod") === "viewthread" || args.get("mod") === "redirect" && args.get("goto") === "lastpost");
      response = await observer.request(target.href);
    }
    assert.equal(response.status, 200);
    const has = (id, text) => {
      const offset = response.body.indexOf(`id="post_${id}"`);
      return offset >= 0 && response.body.slice(offset).split(/<div[^>]*id="post_[0-9]+"/)[0].includes(text);
    };
    return { opener: has("14301", "Disposable reply fixture opener"), sibling: has("14302", "Disposable visible sibling"),
      approved: has(publish, "Disposable exact pending reply"), ignored: has(ignore, "Disposable unselected pending reply"),
      deleted: has(remove, "Disposable split pending 14305") };
  }
  const access = expect(await panel.readDashboard(split), "panel-login");
  expect(await panel.login(access.form, credentials.key, true), "dashboard");
  const open = async (number = 1, postTableId = "1") =>
    expect(await panel.readQueue("replies", forumId, number, { ...split, postTableId }), "queue").page;
  const first = await open();
  const second = await open(2);
  assert.equal(first.postTableId, "1");
  assert.equal(second.postTableId, "1");
  assert.equal(first.items.length, 10);
  assert.equal(first.hasNext, true);
  assert.ok(requests.some(entry => entry.stockContinuationOmitsTable));
  assert.equal(second.hasNext, false);
  assert.deepEqual(second.items.map(row => row.id), [ignore, publish]);
  assert.deepEqual((await open(1, "0")).items.map(row => row.id), [base]);
  assert.deepEqual((await open(1, "2")).items, []);
  expect(await panel.readQueue("replies", forumId, 1, { ...split, postTableId: "19" }), "invalid-response");
  const publicBefore = await ordinaryThread();
  assert.deepEqual(publicBefore, { opener: true, sibling: true, approved: false, ignored: false, deleted: false });
  const before = observe();
  const requestCount = requests.length;
  expect(await panel.readQueue("threads", forumId, 1, split), "invalid-input");
  expect(await panel.readQueue("replies", forumId, 1, { ...split, postTableId: "01" }), "invalid-input");
  expect(await panel.readQueue("replies", forumId, 1, { postTableId: "1" }), "invalid-input");
  assert.equal(requests.length, requestCount);

  const writes = () => requests.filter(row => row.dispatch).length;
  badConfirmation = true;
  approved = { id: publish, verdict: "validate" };
  expect(await panel.moderateQueue(second, publish, "validate", reason, true), "invalid-response");
  approved = null;
  badConfirmation = false;
  assert.equal(writes(), 0);
  assert.deepEqual(observe(), before);

  const effects = [];
  for (const [pageNumber, id, verdict] of [[2, publish, "validate"], [2, ignore, "ignore"], [1, remove, "delete"]]) {
    const page = await open(pageNumber);
    const count = writes();
    expect(await panel.moderateQueue(page, id, verdict, reason, false), "not-confirmed");
    approved = { id, verdict };
    const result = await panel.moderateQueue(page, id, verdict, reason, true);
    expect(result, "completed");
    assert.deepEqual(result.confirmedIds, [id]);
    assert.equal(writes(), count + 1);
    effects.push({ id, verdict, result });
  }
  const after = observe();
  assert.deepEqual(after.base, before.base);
  const states = new Map([[Number(publish), 0], [Number(ignore), -3], [Number(remove), -5]]);
  const surviving = recycle ? before.split : before.split.filter(row => String(row.pid) !== remove);
  assert.deepEqual(after.split, surviving.map(row => states.has(row.pid) ? { ...row, invisible: states.get(row.pid) } : row));
  assert.deepEqual(after.pending, before.pending.filter(row => ![publish, remove].includes(row.id)).map(row =>
    row.id === ignore ? { ...row, status: 1 } : row));
  const approvedPost = before.split.find(row => String(row.pid) === publish);
  assert.deepEqual(after.thread, { ...before.thread, replies: before.thread.replies + 1, lastpost: approvedPost.dateline, lastposter: "labmember" });
  if (recycle) {
    const bin = expect(await panel.readRecycleBin("posts", forumId, 1, "native", "1"), "recycle-bin").page;
    assert.deepEqual(bin.items.map(row => [row.id, row.threadId, row.authorId]), [[remove, parent, "2"]]);
  }
  const publicAfter = await ordinaryThread();
  assert.deepEqual(publicAfter, { ...publicBefore, approved: true });
  assert.equal(appAttempts, 0);
  return { modcpSplitReply: { requests, effects, recycle, appAttempts, before, after, publicBefore, publicAfter } };
}
