import assert from "node:assert/strict";
import { createActivityClient, createModerationClient } from "tsdm-sdk";

// Failures: the selected later-page row survives, any other row disappears, the
// prepared selector differs from the intended CID, or an unapproved or guest-
// affected selection dispatches. Native observer reads and SQL are independent.
export async function nativeModeratorCommentInstalled({ origin, founder, observer, state }) {
  const scored = process.env.TSDM_NATIVE_STOCK_MODERATOR_COMMENT_SCORES === "1";
  const { fid } = state("seed-native-post-comment", scored ? "moderator-removal-scores" : "moderator-removal");
  const tid = "14900", pid = "14902", sibling = "14903", cid = "9001";
  const thread = `${origin}/forum.php?mod=viewthread&tid=${tid}`;
  const native = { representation: "native" };
  const intent = { operation: "delcomment", forumId: String(fid), threadIds: [tid], postId: pid, commentId: cid };
  const siblingIntent = { ...intent, postId: sibling, commentId: "9004" };
  const reason = "Disposable exact comment removal";
  const trace = [];
  let approved;
  let owner = { memberId: "1", continuity: "disposable-moderator" };
  let fault;
  const buildOptions = (jar, session) => ({ origin, session, transport: { async request(destination, request) {
    const url = new URL(destination);
    const query = url.searchParams;
    try {
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(url.protocol, "https:");
      assert.doesNotMatch(decodeURIComponent(url.href), /tsdmapp|tsdmform|tsdmv|nodoc/i);
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, session());
      if (request.method === "POST") {
        assert.equal(approved, cid);
        assert.equal(request.session.memberId, "1");
        assert.equal(request.referer, thread);
        assert.equal(request.effect, true);
        assert.deepEqual([...query], [["mod", "topicadmin"], ["action", "delcomment"], ["modsubmit", "yes"],
          ["infloat", "yes"], ["modclick", "yes"], ["inajax", "1"]]);
        const body = new URLSearchParams(request.body);
        assert.match(body.get("formhash"), /^[a-f0-9]{8}$/);
        body.delete("formhash");
        assert.equal(body.size, 5);
        assert.deepEqual(Object.fromEntries(body), { fid: String(fid), tid, topiclist: cid, handlekey: "mods", reason });
        approved = undefined;
      } else {
        assert.equal(request.method, "GET");
        assert.equal(request.effect, false);
        assert.equal(request.body, undefined);
        assert.equal(query.get("tid"), tid);
        if (query.get("mod") === "viewthread") assert.equal(destination, thread);
        else if (query.get("action") === "commentmore") {
          assert.ok([pid, sibling].includes(query.get("pid")));
          assert.match(query.get("page"), /^[12]$/);
          assert.equal(query.get("inajax"), "1");
        } else {
          assert.equal(query.get("mod"), "topicadmin");
          assert.equal(query.get("action"), "delcomment");
          assert.ok([cid, "9004"].includes(query.get("topiclist[]")));
          assert.equal(query.get("fid"), String(fid));
          assert.equal(query.get("modsubmit"), null);
          assert.equal(query.get("inajax"), "1");
          assert.equal(request.referer, thread);
        }
      }
    } catch (error) { fault = error; throw error; }
    const reply = await jar.request(url.href, { method: request.method, body: request.body, referer: request.referer });
    trace.push({ actor: request.session.memberId, method: request.method, route: url.pathname + url.search,
      effect: request.effect, status: reply.status, contentType: reply.headers["content-type"] });
    assert.equal(reply.headers.location, undefined);
    return { status: reply.status, url: destination, contentType: String(reply.headers["content-type"]),
      body: reply.body, headers: reply.headers, redirect: "none" };
  } } });
  const moderator = createModerationClient(buildOptions(founder, () => owner));
  const observerOptions = buildOptions(observer, () => ({ memberId: "3", continuity: "disposable-observer" }));
  const reader = createActivityClient(observerOptions);
  const unprivileged = createModerationClient(observerOptions);
  const expect = (result, kind) => {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  };
  const list = async (postId, page) => expect(await reader.readActivity({ view: "comments", threadId: tid, postId, page }, native), "comments");
  const observe = () => state("observe-native-post-comment");
  const postCount = () => trace.filter(row => row.method === "POST").length;

  const before = observe();
  const head = await list(pid, 1);
  const tail = await list(pid, 2);
  assert.equal(head.pages, 2);
  assert.deepEqual(tail.rows.map(row => [row.id, row.memberId, row.canDelete]), [[cid, "2", false]]);
  expect(await unprivileged.prepareModeration(intent, native), "refused");
  const replaced = expect(await moderator.prepareModeration(intent, native), "moderation-form").form;
  owner = { ...owner, continuity: "replacement-moderator-session" };
  expect(await moderator.submitModeration(replaced, { reason }, true), "session-changed");
  const plan = expect(await moderator.prepareModeration(intent, native), "moderation-form").form;
  assert.match(plan.context.join(" "), /9001.*labmember.*Disposable old comment 1/s);
  expect(await moderator.submitModeration(plan, { reason }, false), "not-confirmed");
  assert.equal(postCount(), 0);
  approved = cid;
  const result = expect(await moderator.submitModeration(plan, { reason }, true), "acknowledged");
  assert.deepEqual(result.verification, { kind: "post-comment-removal", postId: pid, commentId: cid });
  expect(await moderator.submitModeration(plan, { reason }, true), "invalid-input");
  assert.equal(postCount(), 1);
  const after = observe();
  assert.deepEqual(after.comments, before.comments.filter(row => String(row.id) !== cid));
  assert.deepEqual(after.posts, before.posts);
  assert.deepEqual(after.thread, [{ tid: 14900, replies: 2, comments: 3 }]);
  const survivors = await list(pid, 1);
  assert.equal(survivors.pages, 1);
  assert.deepEqual(survivors.rows.map(row => row.id), ["9003", "9002"]);
  assert.deepEqual((await list(sibling, 1)).rows.map(row => row.id), ["9004"]);

  if (scored) {
    // The branch computes 2.0 from the remaining scored row, then targets
    // authorid=0. The SQL sentinel for this post is authorid=-1.
    assert.deepEqual(head.scores, [{ name: "Clarity", score: 3 }]);
    assert.deepEqual(survivors.scores, head.scores);
    const sentinel = before.comments.find(row => row.authorid === -1);
    assert.ok(sentinel);
    assert.deepEqual(after.comments.find(row => row.authorid === -1), sentinel);
    assert.match(after.comments.find(row => String(row.id) === "9002").comment, /^Clarity: <i>2<\/i>/);
    return { scoredSentinelDiagnostic: { trace, postCount: postCount(), appRequests: 0,
      verification: result.verification, sentinel, displayedBefore: head.scores, displayedAfter: survivors.scores,
      before, after } };
  }
  assert.deepEqual(after.credits, before.credits.map(row => row.uid === 2 ? { ...row, extcredits2: row.extcredits2 - 1 } : row));
  assert.deepEqual(after.notices, before.notices);
  const stale = expect(await moderator.prepareModeration(siblingIntent, native), "moderation-form").form;
  assert.deepEqual(state("seed-native-moderator-comment-guest"), { id: 9005 });
  const guestBefore = observe();
  assert.deepEqual((await list(sibling, 1)).rows.map(row => [row.id, row.memberId]), [["9005", "0"], ["9004", "2"]]);
  for (const result of [await moderator.submitModeration(stale, { reason }, true), await moderator.prepareModeration(siblingIntent, native)]) {
    expect(result, "refused");
    assert.equal(result.code, "guest-comment-bystander");
  }
  assert.equal(postCount(), 1);
  const guestAfter = observe();
  assert.deepEqual(guestAfter, guestBefore);
  return { moderatorCommentRemoval: { trace, postCount: postCount(), appRequests: 0, verification: result.verification,
    before, after, guestBefore, guestAfter, observer: { survivorIds: survivors.rows.map(row => row.id), pages: survivors.pages } } };
}
