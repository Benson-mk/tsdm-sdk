import assert from "node:assert/strict";
import { createActivityClient } from "tsdm-sdk";

const native = { representation: "native" };
const threadId = "14900";
const postId = "14902";
const message = "Disposable same text for exact nested comments";
const readQuery = page => ({ view: "comments", threadId, postId, page });
const scores = { "commentitem[Clarity]": "4", "commentitem[Detail]": "0" };

export async function nativeExactNestedCommentInstalled({ origin, member, observer, state, run, lab }) {
  if (process.env.TSDM_EXACT_NESTED_PATCHED === "1") state("install-exact-comment-schema");
  state("seed-native-post-comment", "nested");
  const threadURL = `${origin}/forum.php?mod=viewthread&tid=${threadId}`;
  const trace = [];
  const observe = () => state("observe-native-post-comment");
  const before = observe();
  let approval;
  let fault;
  let omitParentMetadata = false;
  let corruptReceipt = false;

  function client(jar, memberId) {
    const session = { memberId, continuity: `disposable-nested-${memberId}` };
    return createActivityClient({ origin, session: () => session, transport: { async request(destination, request) {
      try {
        const url = new URL(destination);
        assert.equal(url.origin, origin);
        assert.equal(url.protocol, "https:");
        assert.equal(url.pathname, "/forum.php");
        assert.equal(url.searchParams.get("tid"), threadId);
        assert.doesNotMatch(url.search, /tsdmapp|tsdmform|tsdmv|nodoc/i);
        assert.ok(["viewthread", "misc", "post"].includes(url.searchParams.get("mod")));
        assert.deepEqual(request.session, session);
        assert.equal(request.fresh, true);
        if (request.method === "POST") {
          assert.equal(memberId, "2");
          assert.ok(approval);
          assert.equal(request.effect, true);
          assert.equal(url.searchParams.get("pid"), postId);
          assert.equal(url.searchParams.get("comment"), "yes");
          assert.equal(url.searchParams.get("action"), "commentreply");
          assert.equal(url.searchParams.get("requireparent"), approval.parent);
          const fields = Object.fromEntries(new URLSearchParams(request.body));
          assert.match(fields.formhash, /^[a-f0-9]{8}$/);
          delete fields.formhash;
          assert.deepEqual(fields, { handlekey: "comment", rpid: approval.parent, message, commentsubmit: "true",
            ...(approval.items ?? {}) });
          if (approval.closeComments) state("toggle-exact-comments", "0");
        } else {
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
          assert.equal(request.body, undefined);
        }
        const dispatch = new URL(url);
        let bodyToSend = request.body;
        const write = request.method === "POST" ? approval : undefined;
        if (write?.dispatchParent !== undefined) {
          const fields = new URLSearchParams(bodyToSend);
          fields.set("rpid", write.dispatchParent);
          bodyToSend = fields.toString();
          dispatch.searchParams.set("requireparent", write.dispatchParent);
        }
        const result = await jar.request(dispatch.href, { method: request.method, body: bodyToSend, referer: threadURL });
        if (write?.databaseFailure) {
          assert.equal(result.status, 503);
        } else {
          assert.equal(result.status, 200);
        }
        trace.push({
          memberId, method: request.method, path: dispatch.pathname + dispatch.search,
          ...(write && { approvedParent: write.parent }),
          ...(write?.label && { fixture: write.label, status: result.status }),
        });
        if (write?.loseResponse) return Promise.reject(Error("Fixture lost the completed POST response"));
        let body = result.body;
        if (omitParentMetadata && url.searchParams.get("action") === "commentmore") {
          const stripped = body.replace(/\sdata-comment-parent="\d+"/g, "");
          assert.notEqual(stripped, body);
          body = stripped;
        }
        if (corruptReceipt && request.method === "POST") {
          const corrupted = body.replace(/'rpid':'9003'/, "'rpid':'9002'");
          assert.notEqual(corrupted, body);
          body = corrupted;
        }
        return { status: result.status, url: destination, redirect: "none", body, contentType: result.headers["content-type"] };
      } catch (error) {
        fault = error;
        throw error;
      }
    } } });
  }
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }
  const writer = client(member, "2");
  const reader = client(observer, "3");
  async function prepare(commentId, page) {
    const result = await writer.prepareActivity({ action: "comment", threadURL, postId, replyTo: { commentId, page } }, native);
    if (process.env.TSDM_EXACT_NESTED_STOCK_CONTROL === "1") {
      expect(result, "handoff");
      assert.equal(trace.filter(row => row.method === "POST").length, 0);
      return null;
    }
    return expect(result, "prepared").prepared;
  }
  async function publish(commentId, page) {
    const prepared = await prepare(commentId, page);
    if (!prepared) return null;
    approval = { parent: commentId };
    const result = expect(await writer.submitActivity(prepared, { action: "comment", message }), "accepted");
    approval = undefined;
    assert.deepEqual(result.comment?.parentCommentId, commentId);
    assert.match(result.comment?.id, /^[1-9]\d*$/);
    return result.comment;
  }

  const first = await publish("9003", 1);
  if (!first) return { sdkRequests: trace, exactNestedStockHandoff: true };
  const second = await publish("9002", 2);
  assert.notEqual(first.id, second.id);
  const throughOtherSession = expect(await reader.readActivity(readQuery(1), native), "comments");
  for (const child of [first, second]) {
    const view = throughOtherSession.rows.find(row => row.id === child.id);
    assert.deepEqual([view?.parentCommentId, view?.memberId, view?.message], [child.parentCommentId, "2", message]);
  }
  const stored = observe();
  assert.deepEqual(stored.comments.filter(row => row.authorid === 2).map(row => [row.id, row.rpid, row.pid, row.tid, row.comment]),
    [first, second].map(child => [child.id, Number(child.parentCommentId), 14902, 14900, message]));
  assert.deepEqual(stored.notices.map(row => [row.uid, row.authorid, row.from_id]), [[1, 2, 14900]]);
  assert.equal(stored.thread[0].comments, before.thread[0].comments + 2);

  const last = await prepare("9001", 3);
  approval = { parent: "9001" };
  await lab.withHeldRecord(
    "DELETE FROM pre_forum_postcomment WHERE id = 9001; SELECT CONNECTION_ID()",
    async ({ holderId, launch, release }) => {
      const submitting = launch(() => writer.submitActivity(last, { action: "comment", message }));
      const edge = await lab.waitForEdge(wait =>
        wait.blocker === holderId && wait.table === "pre_forum_postcomment" && wait.record === "9001");
      assert.notEqual(edge.requester, holderId);
      await release({ commit: true });
      expect(await submitting, "refused");
    },
  );
  assert.deepEqual(observe(), { ...stored, comments: stored.comments.filter(row => row.id !== "9001") });
  approval = undefined;

  const uncertain = await prepare("9003", 2);
  corruptReceipt = true;
  approval = { parent: "9003" };
  expect(await writer.submitActivity(uncertain, { action: "comment", message }), "unknown");
  approval = undefined;
  corruptReceipt = false;
  expect(await writer.submitActivity(uncertain, { action: "comment", message }), "invalid");
  const afterUncertain = observe();
  const extra = afterUncertain.comments.filter(row => row.authorid === 2 && ![first.id, second.id].includes(row.id));
  assert.deepEqual(extra.map(row => [row.rpid, row.comment]), [[9003, message]]);
  const collision = state("check-exact-comment-collision");
  assert.equal(collision.legacyRemoved, true);
  assert.deepEqual(collision.exact.map(row => [row.rpid, row.exactparent]), [[9003, 9003], [9003, 9003]]);

  state("prepare-exact-comment-race");
  const racePreparation = await prepare("9002", 3);
  approval = { parent: "9002" };
  const lockObservation = await lab.withHeldRecord(
    "SELECT CONNECTION_ID() FROM pre_fixture_exact_comment_barrier WHERE id = 1 FOR UPDATE",
    async ({ holderId, launch, release }) => {
      const submitting = launch(() => writer.submitActivity(racePreparation, { action: "comment", message }));
      const writerEdge = await lab.waitForEdge(edge =>
        edge.blocker === holderId && edge.table === "pre_fixture_exact_comment_barrier");
      const deleting = launch(() => run("drop-exact-comment-race-parent"));
      const deleteEdge = await lab.waitForEdge(edge =>
        edge.blocker === writerEdge.requester && edge.table === "pre_forum_postcomment" && edge.record === "9002");
      await release();
      const accepted = expect(await submitting, "accepted");
      await deleting;
      return { child: accepted.comment, writerWaitedAtInsert: true, deletionWaitedOnParent: true,
        distinctConnections: new Set([holderId, writerEdge.requester, deleteEdge.requester]).size === 3 };
    });
  approval = undefined;
  const afterRace = observe();
  assert.ok(afterRace.comments.every(row => row.id !== "9002"));
  const raceChild = afterRace.comments.find(row => row.id === lockObservation.child.id);
  assert.equal(raceChild?.rpid, 9002);
  assert.equal(lockObservation.child.parentCommentId, "9002");
  assert.equal(lockObservation.distinctConnections, true);
  const orphaned = expect(await reader.readActivity(readQuery(1), native), "comments");
  assert.equal(orphaned.rows.find(row => row.id === lockObservation.child.id)?.parentCommentId, "9002");

  state("enable-exact-comment-scores");
  const scored = await prepare(lockObservation.child.id, 1);
  assert.ok(scored.commentItems.some(item => item.name === "commentitem[Context]"));
  approval = { parent: lockObservation.child.id, items: { ...scores, "commentitem[Context]": "" } };
  const scoreReceipt = expect(await writer.submitActivity(scored, { action: "comment", message, items: scores }), "accepted");
  approval = undefined;
  assert.equal(scoreReceipt.comment.parentCommentId, lockObservation.child.id);
  const scoredStorage = observe();
  const aggregate = scoredStorage.comments.find(row => row.authorid === -1);
  const scoredChild = scoredStorage.comments.find(row => row.id === scoreReceipt.comment.id);
  assert.notEqual(aggregate.id, scoredChild?.id);
  assert.equal(scoredChild?.rpid, Number(lockObservation.child.id));
  assert.equal(scoredChild?.comment, `Clarity: <i>4</i> Detail: <i>0</i> <br />${message}`);
  const scoredPage = expect(await reader.readActivity(readQuery(1), native), "comments");
  assert.deepEqual(scoredPage.scores, [{ name: "Clarity", score: 4 }, { name: "Detail", score: 0 }]);
  assert.equal(scoredPage.rows.find(row => row.id === scoredChild.id)?.parentCommentId, lockObservation.child.id);

  const disabled = await prepare(scoredChild.id, 1);
  approval = { parent: scoredChild.id, closeComments: true };
  expect(await writer.submitActivity(disabled, { action: "comment", message }), "refused");
  approval = undefined;
  assert.deepEqual(observe(), scoredStorage);
  state("toggle-exact-comments", "2");

  omitParentMetadata = true;
  const withoutParentMetadata = expect(await reader.readActivity(readQuery(1), native), "comments");
  assert.ok(withoutParentMetadata.rows.every(row => row.parentCommentId === undefined));
  assert.equal(trace.filter(row => row.method === "POST").length, 7);
  omitParentMetadata = false;

  // Failures: an invalid ID falls back to root, a killed transaction reconnects
  // or leaves effects, or the SDK repeats a write after losing its response.
  const sibling = state("seed-exact-comment-sibling-parent");
  const beforeFaults = observe();
  for (const [label, dispatchParent] of [
    ["malformed-parent", "09003"],
    ["cross-post-parent", sibling.id],
    ["score-aggregate-parent", aggregate.id],
  ]) {
    const prepared = await prepare(scoredChild.id, 1);
    approval = { parent: scoredChild.id, label, dispatchParent };
    expect(await writer.submitActivity(prepared, { action: "comment", message }), "refused");
    approval = undefined;
    assert.deepEqual(observe(), beforeFaults);
  }

  const disconnectPreparation = await prepare(scoredChild.id, 1);
  approval = { parent: scoredChild.id, label: "database-disconnected", databaseFailure: true };
  await lab.withHeldRecord(
    `SELECT CONNECTION_ID() FROM pre_forum_postcomment WHERE id = ${scoredChild.id} FOR UPDATE`,
    async ({ holderId, launch }) => {
      const submitting = launch(() => writer.submitActivity(disconnectPreparation, { action: "comment", message }));
      const edge = await lab.waitForEdge(wait =>
        wait.blocker === holderId && wait.table === "pre_forum_postcomment" && wait.record === scoredChild.id);
      await lab.disconnect(edge.requester);
      expect(await submitting, "unknown");
    },
  );
  approval = undefined;
  expect(await writer.submitActivity(disconnectPreparation, { action: "comment", message }), "invalid");
  assert.deepEqual(observe(), beforeFaults);

  const lostPreparation = await prepare(scoredChild.id, 1);
  approval = { parent: scoredChild.id, label: "completed-response-lost", loseResponse: true };
  expect(await writer.submitActivity(lostPreparation, { action: "comment", message }), "unknown");
  approval = undefined;
  expect(await writer.submitActivity(lostPreparation, { action: "comment", message }), "invalid");
  const afterLoss = observe();
  const lostChild = afterLoss.comments.filter(row => !beforeFaults.comments.some(previous => previous.id === row.id));
  assert.equal(lostChild.length, 1);
  assert.deepEqual([lostChild[0].authorid, lostChild[0].rpid, lostChild[0].comment, lostChild[0].score],
    [2, Number(scoredChild.id), message, 0]);
  assert.equal(afterLoss.thread[0].comments, beforeFaults.thread[0].comments + 1);
  const recovered = expect(await reader.readActivity(readQuery(1), native), "comments");
  assert.equal(recovered.rows.find(row => row.id === lostChild[0].id)?.parentCommentId, scoredChild.id);

  const partialPreparation = await prepare(lostChild[0].id, 1);
  assert.deepEqual(partialPreparation.commentItems, []);
  approval = { parent: lostChild[0].id, label: "post-insert-effects-failed", databaseFailure: true };
  state("fail-exact-comment-effects");
  expect(await writer.submitActivity(partialPreparation, { action: "comment", message }), "unknown");
  approval = undefined;
  expect(await writer.submitActivity(partialPreparation, { action: "comment", message }), "invalid");
  const afterPartial = observe();
  const partialChild = afterPartial.comments.filter(row => !afterLoss.comments.some(previous => previous.id === row.id));
  assert.equal(partialChild.length, 1);
  assert.deepEqual([partialChild[0].authorid, partialChild[0].rpid, partialChild[0].score, partialChild[0].comment],
    [2, Number(lostChild[0].id), 0, message]);
  assert.deepEqual({ ...afterPartial, comments: afterPartial.comments.filter(row => row.id !== partialChild[0].id) }, afterLoss);
  const partialReadback = expect(await reader.readActivity(readQuery(1), native), "comments");
  assert.equal(partialReadback.rows.find(row => row.id === partialChild[0].id)?.parentCommentId, lostChild[0].id);
  assert.deepEqual(partialReadback.scores, recovered.scores);
  assert.equal(trace.filter(row => row.method === "POST").length, 13);
  return { sdkRequests: trace, nativeOnlyRequests: trace.length, exactParentReadback: [first, second],
    concurrentDeletionCommittedFirstRefusedWithoutMutation: true, mismatchedReceiptUncertainOnce: true,
    exactRowsSurvivedLegacyPostDeletion: true, lockObservation,
    scoredNestedParent: scoreReceipt.comment, scoredChildDistinguishedFromAggregate: true, disabledAtDispatchRefused: true,
    parentMetadataAbsentWithoutMarker: true, invalidParentsRefusedWithoutMutation: true,
    databaseDisconnectBeforeInsertUncertainWithoutEffects: true, lostResponseUncertainOnce: true,
    lostChildReadback: { id: lostChild[0].id, parentCommentId: scoredChild.id },
    partialEffectReadback: { id: partialChild[0].id, parentCommentId: lostChild[0].id, stockEffectsUnchanged: true } };
}
