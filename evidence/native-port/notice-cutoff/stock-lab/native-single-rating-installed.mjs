import assert from "node:assert/strict";
import { createActivityClient } from "tsdm-sdk";

// Failures: App negotiation, wrong post or viewer, hidden debit/notice policy,
// stale or tampered approval, duplicate dispatch, or effects on untargeted rows.
export async function nativeSingleRatingInstalled({ origin, member, observer, founder, state }) {
  const scope = state("seed-native-single-rating");
  const threadId = "14600";
  const openingId = "14601";
  const replyId = "14602";
  const siblingId = "14603";
  const threadURL = `${origin}/forum.php?mod=viewthread&tid=${threadId}`;
  const mode = { representation: "native" };
  const requests = [];
  let appAttempts = 0;
  let fault;
  let approval;
  let raterOwner = { memberId: "2", continuity: "disposable-rater" };
  const observe = () => state("observe-native-single-rating");
  function client(jar, owner) {
    return createActivityClient({ origin, session: owner, transport: { async request(destination, request) {
      const target = new URL(destination);
      const query = target.searchParams;
      try {
        if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(target.href))) appAttempts++;
        assert.equal(appAttempts, 0, "A native rating must never request the App representation");
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/forum.php");
        assert.equal(query.size, new Set(query.keys()).size);
        assert.equal(request.fresh, true);
        assert.deepEqual(request.session, owner());
        if (request.method === "POST") {
          assert.ok(approval, "Exactly reviewed target and scores must be approved before POST");
          assert.equal(request.session.memberId, "2");
          assert.deepEqual(Object.fromEntries(query), { mod: "misc", action: "rate", ratesubmit: "yes", infloat: "yes", inajax: "1" });
          assert.equal(request.effect, true);
          const fields = new URLSearchParams(request.body);
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
          const referer = fields.get("referer");
          assert.equal(new URL(referer).origin, origin);
          assert.equal(new URL(referer).hash, `#pid${approval.pid}`);
          fields.delete("formhash");
          fields.delete("referer");
          assert.deepEqual(Object.fromEntries(fields), {
            tid: threadId, pid: approval.pid, handlekey: "rate", ratesubmit: "true",
            score1: String(approval.score1), score2: String(approval.score2), reason: approval.reason,
          });
          approval = null;
        } else {
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
          assert.equal(query.get("tid"), threadId);
          if (query.get("mod") === "misc") {
            assert.ok(["rate", "viewratings"].includes(query.get("action")));
            assert.ok([openingId, replyId, siblingId].includes(query.get("pid")));
            assert.equal(query.get("inajax"), "1");
          } else {
            assert.equal(query.get("mod"), "viewthread");
          }
        }
      } catch (error) { fault = error; throw error; }
      const response = await jar.request(target.href, { method: request.method, body: request.body, referer: threadURL });
      requests.push({ memberId: request.session.memberId, method: request.method, route: target.pathname + target.search, status: response.status });
      return { status: response.status, url: destination, contentType: String(response.headers["content-type"]),
        body: response.body, headers: response.headers, redirect: "none" };
    } } });
  }
  const rater = client(member, () => raterOwner);
  const author = client(observer, () => ({ memberId: "3", continuity: "disposable-rating-author" }));
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  const prepare = async pid => expect(await rater.prepareActivity({ action: "rate", threadURL, postId: pid }, mode), "prepared").prepared;
  const ledger = async (sdk, pid) => expect(await sdk.readActivity({ view: "ratings", threadId, postId: pid }, mode), "ratings");
  const countPosts = () => requests.filter(row => row.method === "POST").length;
  const before = observe();
  const replyBefore = await ledger(author, replyId);
  assert.deepEqual(replyBefore.rows.map(row => [row.memberId, row.score, row.reason]), [["1", 2, "Disposable bystander rating"]]);
  assert.deepEqual((await ledger(author, openingId)).rows, []);
  const form = await prepare(replyId);
  assert.deepEqual(form.rating.map(({ name, minimum, maximum, remaining }) => [name, minimum, maximum, remaining]),
    [["score1", -8, 8, 20], ["score2", -5, 7, 12]]);
  assert.deepEqual(form.ratingRecipient, { memberId: "3", name: "labthird" });
  assert.equal(form.notifyDefault, false);
  assert.equal(form.selfDeduct, true);
  assert.equal(form.notifyRequired ?? false, false);
  const replyIntent = { action: "rate", scores: { score1: 4, score2: -3 }, reason: "Disposable exact reply rating", notify: false };
  assert.deepEqual(observe(), before);
  expect(await rater.submitActivity({ ...form }, replyIntent), "invalid");
  expect(await rater.submitActivity(form, { ...replyIntent, scores: { score1: 9 } }), "invalid");
  const originalOwner = raterOwner;
  raterOwner = { ...originalOwner, continuity: "replacement-rating-jar" };
  expect(await rater.submitActivity(form, replyIntent), "session-changed");
  raterOwner = originalOwner;
  assert.equal(countPosts(), 0);
  approval = { pid: replyId, ...replyIntent.scores, reason: replyIntent.reason };
  const replyResult = expect(await rater.submitActivity(form, replyIntent), "accepted");
  assert.equal(approval, null);
  expect(await rater.submitActivity(form, replyIntent), "invalid");
  assert.equal(countPosts(), 1);
  const replyAfter = await ledger(author, replyId);
  const displayIdentity = ({ time, ...row }) => row;
  assert.deepEqual(replyAfter.rows.filter(row => row.memberId === "1").map(displayIdentity), replyBefore.rows.map(displayIdentity));
  assert.deepEqual(replyAfter.rows.filter(row => row.memberId === "2").map(row => [row.credit.unit, row.score, row.reason]).sort(),
    [["points", 4, replyIntent.reason], ["stars", -3, replyIntent.reason]]);
  assert.deepEqual((await ledger(author, siblingId)).rows, []);
  const afterReply = observe();
  assert.deepEqual(afterReply.balances, before.balances.map(row => row.uid === 2 ? { ...row, extcredits1: 26 } :
    row.uid === 3 ? { ...row, extcredits1: 29, extcredits2: 5 } : row));
  assert.deepEqual(afterReply.posts.map(row => [row.pid, row.rate, row.ratetimes]), [[14601, 0, 0], [14602, 1, 4], [14603, 0, 0]]);
  assert.deepEqual(afterReply.thread, before.thread);
  assert.deepEqual(afterReply.notices, before.notices);
  assert.deepEqual(afterReply.creditLog, [
    { uid: 2, operation: "RSC", relatedid: 14602, extcredits1: -4, extcredits2: 0 },
    { uid: 3, operation: "PRC", relatedid: 14602, extcredits1: 4, extcredits2: -3 },
  ]);
  assert.deepEqual(afterReply.ratings.filter(row => row.uid === 1), before.ratings);
  assert.deepEqual(afterReply.ratings.filter(row => row.uid === 2).map(row => [row.pid, row.extcredits, row.score, row.reason]),
    [[14602, 1, 4, replyIntent.reason], [14602, 2, -3, replyIntent.reason]]);

  assert.equal(afterReply.raterGroup, before.raterGroup);

  const stale = await prepare(openingId);
  assert.deepEqual(stale.rating.map(row => row.remaining), [16, 9]);
  state("require-native-rating-notice");
  const openerIntent = { action: "rate", scores: { score2: 2 }, reason: "Disposable exact opening rating", notify: true };
  expect(await rater.submitActivity(stale, openerIntent), "invalid");
  assert.equal(countPosts(), 1);
  const forced = await prepare(openingId);
  assert.equal(forced.notifyDefault, true);
  assert.equal(forced.notifyRequired, true);
  expect(await rater.submitActivity(forced, { ...openerIntent, notify: false }), "invalid");
  assert.deepEqual(observe(), afterReply);
  approval = { pid: openingId, score1: 0, ...openerIntent.scores, reason: openerIntent.reason };
  const openerResult = expect(await rater.submitActivity(forced, openerIntent), "accepted");
  assert.equal(approval, null);
  assert.equal(countPosts(), 2);
  const openingAfter = await ledger(author, openingId);
  assert.deepEqual(openingAfter.rows.map(row => [row.memberId, row.credit.unit, row.score, row.reason]),
    [["2", "stars", 2, openerIntent.reason]]);
  const final = observe();
  assert.deepEqual(final.posts.map(row => [row.pid, row.rate, row.ratetimes]), [[14601, 2, 2], [14602, 1, 4], [14603, 0, 0]]);
  assert.deepEqual(final.thread, [{ tid: 14600, rate: 1 }]);
  assert.deepEqual(final.balances, afterReply.balances.map(row => row.uid === 3 ? { ...row, extcredits2: 7 } : row));
  const [notice] = final.notices;
  assert.equal(final.notices.length, 1);
  assert.deepEqual([notice.uid, notice.authorid], [3, 2]);
  assert.ok(notice.note.includes(openerIntent.reason));
  assert.ok(notice.note.includes(`pid=${openingId}`) || notice.note.includes(`#pid${openingId}`));
  assert.deepEqual(final.ratings.filter(row => row.pid !== 14601), afterReply.ratings);
  assert.deepEqual(final.creditLog, [
    { uid: 3, operation: "PRC", relatedid: 14601, extcredits1: 0, extcredits2: 2 }, ...afterReply.creditLog,
  ]);
  assert.equal(appAttempts, 0);
  return { singleRating: { scope, requests, appAttempts, before, afterReply, final, replyBefore, replyAfter, openingAfter,
    replyResult, openerResult, refusedStaleNoticePolicy: true } };
}
