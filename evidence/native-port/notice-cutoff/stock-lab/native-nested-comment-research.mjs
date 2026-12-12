import assert from "node:assert/strict";
import { createActivityClient } from "tsdm-sdk";

const threadId = "14900";
const postId = "14902";
const native = { representation: "native" };
const commentList = page => `/forum.php?mod=misc&action=commentmore&tid=${threadId}&pid=${postId}&page=${page}&inajax=1`;
const hrefs = (html) => Array.from(html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>/g), match => match[1].replaceAll("&amp;", "&"));

// Two different parents can produce the same visible relationship. The stock
// write can also save a top-level row after a parent disappears.
export async function nativeNestedCommentResearch({ origin, member, observer, state }) {
  state("seed-native-post-comment", "nested");
  const thread = `${origin}/forum.php?mod=viewthread&tid=${threadId}`;
  const trace = [];
  let approved;
  async function request(jar, reader, destination, body) {
    const url = new URL(destination, origin);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/forum.php");
    assert.equal(url.searchParams.get("tid"), threadId);
    assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
    assert.ok(["viewthread", "misc", "post"].includes(url.searchParams.get("mod")));
    assert.doesNotMatch(url.search, /tsdmapp|tsdmform|tsdmv|nodoc/i);
    const method = body === undefined ? "GET" : "POST";
    if (method === "POST") {
      assert.equal(reader, "member");
      assert.ok(approved);
      assert.deepEqual(Object.fromEntries(new URLSearchParams(body)), approved);
      approved = undefined;
    }
    const response = await jar.request(url.href, { method, body, referer: thread });
    assert.equal(response.status, 200);
    trace.push({ reader, method, route: url.pathname + url.search, status: response.status });
    return response;
  }
  const session = { memberId: "3", continuity: "disposable-independent-nested-comment-reader" };
  const reader = createActivityClient({ origin, session: () => session, transport: {
    async request(url, options) {
      assert.deepEqual(options.session, session);
      assert.equal(options.method, "GET");
      assert.equal(options.effect, false);
      const response = await request(observer, "installed-reader", url);
      return { status: response.status, url, redirect: "none", body: response.body, contentType: response.headers["content-type"] };
    },
  } });
  const threadPage = await request(member, "member", thread);
  assert.match(threadPage.body, /id="comment_14902"/);

  async function openParent(parentId, page) {
    const list = await request(member, "member", commentList(page));
    const links = hrefs(list.body).map(href => new URL(href, origin))
      .filter(url => url.searchParams.get("action") === "comment" &&
        url.searchParams.get("rpid") === parentId);
    assert.equal(links.length, 1);
    const [open] = links;
    assert.deepEqual(Object.fromEntries(open.searchParams), {
      mod: "misc", action: "comment", tid: threadId, pid: postId, rpid: parentId, page: String(page), extra: "",
    });
    for (const [key, value] of Object.entries({ inajax: "1", infloat: "yes", handlekey: "comment", ajaxtarget: "fwin_content_comment" })) {
      open.searchParams.set(key, value);
    }
    const response = await request(member, "member", open);
    assert.match(response.body, /class="cm-replying-author"[^>]*>@labfounder<\/a>/);
    assert.match(response.body, new RegExp(`name="rpid" id="rpid" value="${parentId}"`));
    assert.doesNotMatch(response.body, /name="commentitem\[/);
    const hash = response.body.match(/name="formhash" id="formhash" value="([a-f0-9]{8})"/)?.[1];
    const action = response.body.match(/<form\b[^>]*\bid="commentform" action="([^"]+)"/)?.[1];
    assert.ok(hash && action);
    const target = new URL(action.replaceAll("&amp;", "&"), origin);
    assert.deepEqual(Object.fromEntries(target.searchParams), {
      mod: "post", action: "reply", comment: "yes", tid: threadId, pid: postId, page: String(page), extra: "",
      commentsubmit: "yes", infloat: "yes",
    });
    target.searchParams.set("inajax", "1");
    return { target, hash, parentId };
  }
  async function submit(form, message) {
    approved = { formhash: form.hash, handlekey: "comment", rpid: form.parentId, message, commentsubmit: "true" };
    const response = await request(member, "member", form.target, new URLSearchParams(approved).toString());
    assert.match(response.body, /Post comment successful .*?'tid':'14900','pid':'14902'/s);
    assert.doesNotMatch(response.body, /rpid|pcid/);
    return { intendedParentId: form.parentId, receiptThreadId: threadId, receiptPostId: postId };
  }
  const sameText = "Disposable nested comments with an identical visible reply";
  const first = await submit(await openParent("9003", 1), sameText);
  const second = await submit(await openParent("9002", 2), sameText);
  const beforeLoss = state("observe-native-post-comment");
  const successful = beforeLoss.comments.filter(row => row.authorid === 2);
  assert.deepEqual(successful.map(row => [row.rpid, row.pid, row.tid, row.comment]), [
    [9003, 14902, 14900, sameText],
    [9002, 14902, 14900, sameText],
  ]);
  assert.deepEqual(beforeLoss.notices.map(row => [row.uid, row.authorid, row.from_id]), [[1, 2, 14900]]);
  const firstPage = await reader.readActivity({ view: "comments", threadId, postId, page: 1 }, native);
  assert.equal(firstPage.kind, "comments");
  assert.deepEqual(firstPage.rows.map(row => row.id), successful.map(row => row.id).reverse());
  assert.deepEqual(firstPage.rows.map(({ id, time, ...contents }) => contents),
    [firstPage.rows[0], firstPage.rows[0]].map(({ id, time, ...contents }) => contents));
  const rawPage = await request(observer, "independent-browser", commentList(1));
  const markers = rawPage.body.match(/<span class="cm-to">[^<]*<a[^>]*>@labfounder<\/a><\/span>/g);
  assert.ok(markers?.length === 2 && markers[0] === markers[1]);
  assert.match(markers[0], /uid=1"/);

  const stale = await openParent("9001", 3);
  assert.deepEqual(state("drop-native-post-comment-parent"), { removed: "9001" });
  const staleReceipt = await submit(stale, "Disposable reply to a retired comment");
  const afterLoss = state("observe-native-post-comment");
  const fallback = afterLoss.comments.find(row => row.authorid === 2 && row.rpid === 0);
  assert.equal(fallback.comment, "Disposable reply to a retired comment");
  assert.deepEqual([fallback.tid, fallback.pid], [14900, 14902]);
  assert.deepEqual(afterLoss.comments.filter(row => row.id !== fallback.id),
    beforeLoss.comments.filter(row => row.id !== "9001"));
  assert.deepEqual(afterLoss.notices.map(row => [row.uid, row.authorid, row.from_id]), [[1, 2, 14900], [3, 2, 14900]]);
  const afterPage = await reader.readActivity({ view: "comments", threadId, postId, page: 1 }, native);
  assert.equal(afterPage.kind, "comments");
  assert.ok(afterPage.rows.find(row => row.id === fallback.id && row.message === fallback.comment));
  assert.equal(trace.filter(row => row.method === "POST").length, 3);
  return { nestedComments: { trace, receipts: [first, second, staleReceipt], marker: markers[0],
    storedEdges: [...successful, fallback].map(({ id, tid, pid, rpid, authorid, comment }) => ({ id, tid, pid, rpid, authorid, comment })),
    noticeRecipientsBeforeParentLoss: beforeLoss.notices.map(row => row.uid),
    noticeRecipientsAfterParentLoss: afterLoss.notices.map(row => row.uid),
  } };
}
