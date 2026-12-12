import assert from "node:assert/strict";
import { createActivityClient, createModerationClient, createNoticeClient } from "tsdm-sdk";

// Failures: the selected later-page row survives, any other row disappears, the
// prepared selector differs from the intended CID, or an unapproved or guest-
// affected selection dispatches. The final-comment case checks policy changes,
// refused reasons, empty readback and the comment author's notice separately.
export async function nativeModeratorCommentInstalled({ origin, founder, member, observer, state }) {
  const scored = process.env.TSDM_NATIVE_STOCK_MODERATOR_COMMENT_SCORES === "1";
  const final = process.env.TSDM_NATIVE_STOCK_MODERATOR_COMMENT_FINAL === "1";
  assert.ok(!(scored && final), "The scored and final-comment scenarios use separate fixtures");
  const { fid } = state("seed-native-post-comment",
    final ? "moderator-removal-final" : scored ? "moderator-removal-scores" : "moderator-removal");
  const tid = "14900";
  const [pid, sibling, cid] = final ? ["14903", "14902", "9004"] : ["14902", "14903", "9001"];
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
        assert.ok(approved);
        assert.equal(request.session.memberId, "1");
        assert.equal(request.referer, thread);
        assert.equal(request.effect, true);
        assert.deepEqual([...query], [["mod", "topicadmin"], ["action", "delcomment"], ["modsubmit", "yes"],
          ["infloat", "yes"], ["modclick", "yes"], ["inajax", "1"]]);
        const body = new URLSearchParams(request.body);
        assert.match(body.get("formhash"), /^[a-f0-9]{8}$/);
        body.delete("formhash");
        assert.equal(body.size, 5);
        assert.deepEqual(Object.fromEntries(body), { fid: String(fid), tid, topiclist: cid, handlekey: "mods", reason: approved.reason });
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
  if (final) {
    const policy = value => assert.deepEqual(state("set-native-moderator-comment-policy", String(value)), { reasonpm: value });
    const open = async () => expect(await moderator.prepareModeration(intent, native), "moderation-form").form;
    const terms = form => form.fields.find(field => field.name === "sendreasonpm");
    const submit = async (form, message, kind) => {
      approved = { reason: message };
      const result = expect(await moderator.submitModeration(form, { reason: message }, true), kind);
      assert.equal(approved, undefined);
      return result;
    };

    assert.deepEqual((await list(pid, 1)).rows.map(row => [row.id, row.memberId]), [[cid, "2"]]);
    const siblingBefore = await list(sibling, 1);
    policy(0);
    const optional = await open();
    assert.deepEqual([terms(optional).required, terms(optional).value], [false, ""]);

    policy(1);
    const reasonOnly = await open();
    assert.deepEqual(reasonOnly.fields, optional.fields, "Stock modes 0 and 1 expose identical controls");
    const reasonOnlyRefusal = await submit(reasonOnly, "", "refused");
    assert.equal(reasonOnlyRefusal.code, "admin_reason_invalid");
    assert.equal(postCount(), 1);
    assert.deepEqual(observe(), before);

    policy(2);
    const stale = expect(await moderator.submitModeration(optional, { reason }, true), "refused");
    assert.equal(stale.code, "moderation-terms-changed");
    assert.equal(postCount(), 1);
    assert.deepEqual(observe(), before);
    const forced = await open();
    assert.deepEqual([terms(forced).required, terms(forced).value], [true, "on"]);

    policy(3);
    const required = await open();
    assert.deepEqual(required.fields, forced.fields, "Stock modes 2 and 3 expose identical controls");
    expect(await moderator.submitModeration(required, { reason, sendreasonpm: "" }, true), "invalid-input");
    assert.equal(postCount(), 1);
    const missing = await submit(required, "", "refused");
    assert.equal(missing.code, "admin_reason_invalid");
    assert.deepEqual(observe(), before);
    expect(await moderator.submitModeration(required, { reason }, true), "invalid-input");

    const result = await submit(await open(), reason, "acknowledged");
    assert.deepEqual(result.verification, { kind: "post-comment-removal", postId: pid, commentId: cid });
    assert.equal(postCount(), 3);
    const empty = await list(pid, 1);
    assert.deepEqual([empty.page, empty.pages, empty.count, empty.hasNext, empty.rows], [1, 1, 0, false, []]);
    assert.deepEqual((await list(sibling, 1)).rows.map(row => row.id), siblingBefore.rows.map(row => row.id));
    const after = observe();
    assert.deepEqual(after.comments, before.comments.filter(row => row.id !== cid));
    assert.deepEqual(after.posts, before.posts.map(row => String(row.pid) === pid ? { ...row, comment: 0 } : row));
    assert.deepEqual(after.thread, before.thread.map(row => ({ ...row, comments: row.comments - 1 })));
    assert.deepEqual(after.credits, before.credits.map(row => row.uid === 2 ? { ...row, extcredits2: row.extcredits2 - 1 } : row));
    assert.equal(after.notices.length, 1);
    const [notice] = after.notices;
    assert.equal(before.posts.find(row => String(row.pid) === pid).authorid, 3);
    assert.deepEqual([notice.uid, notice.authorid, notice.new, notice.from_id, notice.from_idtype], [2, 0, 1, 0, "moderate_DCM"]);
    assert.ok(notice.note.includes(reason));
    assert.match(notice.note, /goto=findpost&pid=14903&ptid=14900/);
    assert.match(notice.note, /mod=space&uid=1/);

    const noticeRoute = "/home.php?mod=space&do=notice&view=mypost&type=pcomment";
    const author = { memberId: "2", continuity: "disposable-comment-author" };
    const inbox = createNoticeClient({ origin, session: () => author, transport: { async request(destination, request) {
      assert.equal(destination, origin + noticeRoute);
      assert.deepEqual(request.session, author);
      assert.equal(request.method, "GET");
      assert.equal(request.effect, true);
      const reply = await member.request(destination);
      trace.push({ actor: author.memberId, method: request.method, route: noticeRoute, effect: request.effect,
        status: reply.status, contentType: reply.headers["content-type"] });
      return { status: reply.status, url: destination, contentType: String(reply.headers["content-type"]),
        body: reply.body, headers: reply.headers, redirect: "none" };
    } } });
    const handoff = expect(inbox.prepareNativeNoticePage(origin + noticeRoute), "handoff");
    const page = expect(await inbox.openNativeNoticePage(handoff), "notices");
    assert.equal(page.readEffect, "possible");
    assert.deepEqual(page.entries.map(row => row.id), [notice.id]);
    const [delivered] = page.entries;
    const postDestination = "/forum.php?mod=redirect&goto=findpost&pid=14903&ptid=14900";
    assert.deepEqual(delivered.postDestinations, [origin + postDestination]);
    const textOf = node => node.kind === "text" ? node.text : node.children.map(textOf).join("");
    assert.ok(delivered.body.map(textOf).join("").includes(reason));
    const afterOpen = observe();
    assert.deepEqual(afterOpen, { ...after, notices: [{ ...notice, new: 0 }] });
    return { finalModeratorComment: { trace, postCount: postCount(), appRequests: 0,
      stale: stale.code, missingReason: { mode1: reasonOnlyRefusal.code, mode3: missing.code }, verification: result.verification,
      observer: { empty: empty.rows, page: empty.page, count: empty.count },
      authorNotice: { id: delivered.id, postDestination, reason }, before, after, afterOpen } };
  }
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
  approved = { reason };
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
