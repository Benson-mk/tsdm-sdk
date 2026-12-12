import assert from "node:assert/strict";
import { createActivityClient } from "tsdm-sdk";

// Failures: the stock form or its script-declared choices are lost, a changed
// parent or session submits, or pagination and stored comment identity disagree.
export async function nativePostCommentInstalled({ origin, founder, member, observer, state }) {
  const scope = state("seed-native-post-comment");
  const threadId = "14900";
  const postId = "14902";
  const sibling = "14903";
  const threadURL = `${origin}/forum.php?mod=viewthread&tid=${threadId}`;
  const native = { representation: "native" };
  const trace = [];
  let fault;
  let approved;
  let appAttempts = 0;
  let changedForm = false;
  let wrongParent = false;
  let wrongReceipt = false;
  const originalOwner = { memberId: "2", continuity: "disposable-comment-author" };
  let commenter = originalOwner;
  function client(jar, owner) {
    return createActivityClient({ origin, session: owner, transport: { async request(destination, request) {
      const url = new URL(destination);
      const query = url.searchParams;
      try {
        if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) appAttempts++;
        assert.equal(appAttempts, 0);
        assert.equal(url.origin, origin);
        assert.equal(url.pathname, "/forum.php");
        assert.equal(query.size, new Set(query.keys()).size);
        assert.equal(query.get("tid"), threadId);
        assert.equal(request.fresh, true);
        assert.deepEqual(request.session, owner());
        if (request.method === "POST") {
          assert.ok(approved, "A fixture comment requires approval of the exact text and score choices");
          assert.equal(request.session.memberId, "2");
          assert.equal(request.effect, true);
          assert.deepEqual(Object.fromEntries(query), { mod: "post", action: "reply", comment: "yes", tid: threadId,
            pid: postId, extra: "", page: "1", commentsubmit: "yes", infloat: "yes", inajax: "1" });
          const fields = new URLSearchParams(request.body);
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
          fields.delete("formhash");
          const expected = { handlekey: "comment", rpid: "0", commentsubmit: "true", message: approved.message, ...approved.items };
          assert.equal(fields.size, Object.keys(expected).length);
          assert.deepEqual(Object.fromEntries(fields), expected);
          approved = undefined;
        } else {
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
          assert.equal(request.body, undefined);
          if (query.get("mod") === "viewthread") assert.equal(url.href, threadURL);
          else {
            assert.equal(query.get("mod"), "misc");
            assert.ok([postId, sibling].includes(query.get("pid")));
            assert.ok(["comment", "commentmore"].includes(query.get("action")));
            assert.equal(query.get("inajax"), "1");
          }
        }
      } catch (error) { fault = error; throw error; }
      const reply = await jar.request(url.href, { method: request.method, body: request.body, referer: threadURL });
      trace.push({ memberId: request.session.memberId, method: request.method, route: url.pathname + url.search, status: reply.status });
      let body = reply.body;
      if (wrongReceipt && request.method === "POST") {
        assert.ok(body.includes("'pid':'14902'"));
        body = body.replace("'pid':'14902'", "'pid':'14903'");
      }
      if (changedForm && query.get("action") === "comment") {
        const field = 'name="rpid" id="rpid" value="0"';
        assert.ok(body.includes(field));
        body = body.replace(field, 'name="rpid" id="rpid" value="9001"');
      }
      if (wrongParent && query.get("action") === "commentmore") {
        assert.match(body, /tid=14900(?:&|&amp;)pid=14902(?:&|&amp;)rpid=/);
        body = body.replace(/tid=14900(?=(?:&|&amp;)pid=14902(?:&|&amp;)rpid=)/, "tid=14901");
      }
      return { status: reply.status, url: destination, contentType: String(reply.headers["content-type"]),
        body, headers: reply.headers, redirect: "none" };
    } } });
  }
  const memberClient = client(member, () => commenter);
  const reader = client(observer, () => ({ memberId: "3", continuity: "independent-comment-reader" }));
  const moderator = client(founder, () => ({ memberId: "1", continuity: "independent-comment-moderator" }));
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }
  const target = { action: "comment", threadURL, postId };
  const prepare = async () => expect(await memberClient.prepareActivity(target, native), "prepared").prepared;
  const query = (page, pid = postId) => ({ view: "comments", threadId, postId: pid, page });
  const read = async (sdk, page, pid = postId) => expect(await sdk.readActivity(query(page, pid), native), "comments");
  const postCount = () => trace.filter(row => row.method === "POST").length;
  const observe = () => state("observe-native-post-comment");
  const before = observe();
  const stale = await prepare();
  assert.equal(stale.maxLength, 200);
  assert.deepEqual(stale.commentItems.map(item => [item.name, item.label, item.defaultValue]),
    [["commentitem[Clarity]", "Clarity", ""], ["commentitem[Detail]", "Detail", ""], ["commentitem[Context]", "Context", ""]]);
  for (const item of stale.commentItems) {
    assert.deepEqual(item.choices.map(option => option.value), ["0", "1", "2", "3", "4", "5"]);
    assert.ok(item.choices.every(option => option.label));
  }
  const scored = { action: "comment", message: "Disposable exact comment & detail",
    items: { "commentitem[Clarity]": "4", "commentitem[Detail]": "0" } };
  expect(await memberClient.submitActivity({ ...stale }, scored), "invalid");
  expect(await memberClient.submitActivity(stale, { ...scored, items: { "commentitem[Clarity]": "9" } }), "invalid");
  expect(await memberClient.submitActivity(stale, { ...scored, items: { "commentitem[Unoffered]": "5" } }), "invalid");
  expect(await memberClient.submitActivity(stale, { ...scored, message: "X".repeat(201) }), "invalid");
  expect(await memberClient.submitActivity(stale, { ...scored, message: "X".repeat(190) }), "invalid");
  commenter = { ...originalOwner, continuity: "replacement-comment-session" };
  expect(await memberClient.submitActivity(stale, scored), "session-changed");
  commenter = originalOwner;
  changedForm = true;
  expect(await memberClient.submitActivity(stale, scored), "invalid");
  changedForm = false;
  assert.equal(postCount(), 0);
  assert.deepEqual(observe(), before);

  const first = await read(reader, 1);
  const second = await read(reader, 2);
  assert.deepEqual([first.page, first.pages, first.hasNext, second.page, second.pages, second.hasNext], [1, 2, true, 2, 2, false]);
  assert.deepEqual(first.rows.map(row => row.id), ["9003", "9002"]);
  assert.deepEqual(second.rows.map(row => row.id), ["9001"]);
  assert.ok(first.rows.every(row => row.memberId === "1" && row.canDelete === false));
  assert.ok((await read(moderator, 1)).rows.every(row => row.canDelete === true));
  assert.deepEqual((await read(reader, 1, sibling)).rows, []);
  wrongParent = true;
  expect(await reader.readActivity(query(1), native), "invalid");
  wrongParent = false;

  const scoreForm = await prepare();
  approved = { message: scored.message, items: { ...scored.items, "commentitem[Context]": "" } };
  const scoredReceipt = expect(await memberClient.submitActivity(scoreForm, scored), "accepted");
  assert.equal(approved, undefined);
  expect(await memberClient.submitActivity(scoreForm, scored), "invalid");
  assert.equal(postCount(), 1);
  const afterScore = observe();
  const entry = afterScore.comments.find(item => item.authorid === 2);
  assert.deepEqual([entry.tid, entry.pid, entry.author, entry.score, entry.rpid], [14900, 14902, "labmember", 1, 0]);
  assert.equal(entry.comment, `Clarity: <i>4</i> Detail: <i>0</i> <br />${scored.message.replace("&", "&amp;")}`);
  assert.deepEqual(afterScore.comments.filter(item => item.authorid === 1), before.comments);
  const aggregate = afterScore.comments.find(item => item.authorid === -1);
  assert.equal(aggregate.comment, "Clarity: <i>4</i> Detail: <i>0</i> ");
  assert.deepEqual(afterScore.thread, [{ tid: 14900, replies: 2, comments: 4 }]);
  assert.deepEqual(afterScore.posts, before.posts);
  const newScorePage = await read(reader, 1);
  assert.deepEqual(newScorePage.scores, [{ name: "Clarity", score: 4 }, { name: "Detail", score: 0 }]);
  const visible = newScorePage.rows.find(row => row.id === entry.id);
  assert.equal(visible.memberId, "2");
  assert.ok(visible.message.endsWith(scored.message));
  assert.equal(afterScore.notices.length, 1);
  assert.deepEqual([afterScore.notices[0].uid, afterScore.notices[0].authorid, afterScore.notices[0].from_id], [3, 2, 14900]);
  assert.match(afterScore.notices[0].note, /goto=findpost&pid=14902&ptid=14900/);

  const plainForm = await prepare();
  assert.deepEqual(plainForm.commentItems, []);
  const plain = { action: "comment", message: "Disposable plain follow-up", items: {} };
  approved = { message: plain.message, items: {} };
  const plainReceipt = expect(await memberClient.submitActivity(plainForm, plain), "accepted");
  assert.equal(postCount(), 2);
  const final = observe();
  const followup = final.comments.find(item => item.authorid === 2 && item.score === 0);
  assert.deepEqual([followup.tid, followup.pid, followup.author, followup.rpid, followup.comment],
    [14900, 14902, "labmember", 0, plain.message]);
  assert.deepEqual(final.comments.filter(item => item.id !== followup.id), afterScore.comments);
  assert.deepEqual(final.thread, [{ tid: 14900, replies: 2, comments: 5 }]);
  assert.deepEqual(final.posts, before.posts);
  const finalPages = [];
  for (const number of [1, 2, 3]) {
    const page = await read(reader, number);
    assert.deepEqual([page.page, page.pages, page.hasNext], [number, 3, number < 3]);
    finalPages.push(page);
  }
  const rows = finalPages.flatMap(page => page.rows);
  assert.deepEqual(rows.map(row => row.id).sort(), final.comments.filter(item => item.authorid > 0).map(item => item.id).sort());
  assert.ok(rows.some(row => row.id === followup.id && row.message === plain.message && row.memberId === "2"));
  assert.deepEqual((await read(reader, 1, sibling)).rows, []);

  const receiptForm = await prepare();
  const ambiguous = { action: "comment", message: "Disposable comment with conflicting acknowledgement" };
  approved = { message: ambiguous.message, items: {} };
  wrongReceipt = true;
  const unknownReceipt = expect(await memberClient.submitActivity(receiptForm, ambiguous), "unknown");
  wrongReceipt = false;
  expect(await memberClient.submitActivity(receiptForm, ambiguous), "invalid");
  assert.equal(postCount(), 3);
  const afterUnknown = observe();
  const uncertain = afterUnknown.comments.find(item => item.comment === ambiguous.message);
  assert.deepEqual([uncertain.tid, uncertain.pid, uncertain.authorid, uncertain.rpid], [14900, 14902, 2, 0]);
  assert.deepEqual(afterUnknown.comments.filter(item => item.id !== uncertain.id), final.comments);
  assert.deepEqual(afterUnknown.thread, [{ tid: 14900, replies: 2, comments: 6 }]);
  assert.deepEqual(afterUnknown.posts, before.posts);
  assert.deepEqual(afterUnknown.credits, before.credits.map(row => row.uid === 2
    ? { ...row, extcredits2: row.extcredits2 + 3, posts: row.posts + 3 }
    : row));
  assert.deepEqual(afterUnknown.notices, afterScore.notices);
  const afterUnknownPage = await read(reader, 1);
  assert.ok(afterUnknownPage.rows.some(row => row.id === uncertain.id && row.message === ambiguous.message));
  assert.equal(appAttempts, 0);
  return { postComments: { scope, trace, appAttempts, first, second, before, scoredReceipt, afterScore, newScorePage,
    plainReceipt, final, finalPages, unknownReceipt, afterUnknown, afterUnknownPage } };
}
