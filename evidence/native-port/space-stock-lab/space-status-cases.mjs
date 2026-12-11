import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

// Failures: App negotiation, wrong scope, hidden or stale action, redirect
// mistaken for an effect, repeated dispatch, or changes to a different row.
export async function exerciseSpaceStatuses({ origin, sessions, fixture }) {
  assert.deepEqual(fixture("setup"), { setup: true });
  const replyDefaults = process.env.TSDM_NATIVE_SPACE_STATUS_REPLY_DEFAULTS === "1";
  if (replyDefaults) {
    assert.deepEqual(fixture("reply-defaults"), { defaults: true });
  }
  const trace = [];
  let appRequests = 0;
  const client = (viewer) => createSpaceClient({
    origin, mode: "native", session: () => `stock-status-${viewer}`,
    transport: {
      async request(url, request) {
        const target = new URL(url);
        const app = target.pathname === "/plugin.php" ||
          ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key));
        if (app) appRequests++;
        assert.ok(!app, "A native status workflow reached an App route");
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/home.php");
        const response = await sessions[viewer].request(url, request);
        trace.push({
          path: `${target.pathname}${target.search}`,
          method: request.method,
          effect: request.effect,
          status: response.status,
          fields: [...new URLSearchParams(request.body).keys()].sort(),
        });
        return {
          status: response.status, url, body: response.body, headers: response.headers,
          contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none",
        };
      },
    },
  });
  const author = client("1");
  const reader = client("2");
  const own = "/home.php?mod=space&do=doing&uid=1&view=me";
  const opening = "Stock status for a disposable native SDK replay";
  const reply = "First reply from the other fixture member";
  const nested = "Reply to the other fixture member's comment";

  async function submit(sdk, accountId, source, command) {
    const handle = await sdk.prepare({ accountId, source, command });
    assert.equal(handle.kind, "prepared", JSON.stringify(handle));
    const posts = () => trace.filter(request => request.method === "POST").length;
    const before = posts();
    assert.equal((await sdk.submit(handle, { deliberate: false })).kind, "invalid");
    assert.equal(posts(), before);
    const result = await sdk.submit(handle, { deliberate: true });
    assert.equal(posts(), before + 1);
    assert.equal((await sdk.submit(handle, { deliberate: true })).kind, "stale");
    assert.equal(posts(), before + 1);
    return result;
  }
  async function read(sdk, source, view) {
    const result = await sdk.read(source);
    assert.equal(result.kind, "page", JSON.stringify(result));
    assert.equal(result.view, view);
    return result;
  }

  const empty = await read(author, own, "statuses");
  assert.deepEqual(empty.entries, []);
  const posted = await submit(author, "1", own, { action: "post-status", message: opening });
  const stored = fixture("state");
  assert.deepEqual(stored.statuses.map(row => [row.uid, row.message]), [["1", opening]]);
  const [status] = stored.statuses;
  const original = await read(author, own, "statuses");
  assert.deepEqual(original.entries.map(row => [row.id, row.text]), [[status.doid, opening]]);
  assert.equal(posted.kind, "confirmed", JSON.stringify({ posted, last: trace.at(-2) }));
  const replies = original.entries[0].links.find(link => link.relation === "comments")?.url;
  assert.ok(replies, "The native status must expose its exact reply list");
  assert.deepEqual((await read(reader, replies, "status-replies")).entries, []);

  const replied = await submit(reader, "2", replies, { action: "reply-status", statusId: status.doid, message: reply });
  if (!replyDefaults) {
    assert.equal(replied.kind, "uncertain");
    assert.equal(trace.at(-1).status, 503);
    assert.deepEqual(fixture("state").replies, []);
    assert.equal(appRequests, 0);
    return { replyDefaults, replyPersisted: false, appRequests, nativeSDKRequests: trace.length, trace };
  }
  assert.equal(replied.kind, "confirmed", JSON.stringify({ replied, last: trace.at(-1), stored: fixture("state") }));
  const [parent] = fixture("state").replies;
  assert.deepEqual([parent.uid, parent.doid, parent.upid, parent.message], ["2", status.doid, "0", reply]);
  assert.ok((await read(author, replies, "status-replies")).entries.some(row => row.id === parent.id && row.text === reply));

  const nestedResult = await submit(author, "1", replies, {
    action: "reply-status", statusId: status.doid, replyId: parent.id, message: nested,
  });
  assert.equal(nestedResult.kind, "confirmed");
  const [, child] = fixture("state").replies;
  assert.deepEqual([child.uid, child.doid, child.upid, child.message], ["1", status.doid, parent.id, nested]);
  assert.ok((await read(reader, replies, "status-replies")).entries.some(row => row.id === child.id && row.text?.includes(nested)));

  const removed = await submit(author, "1", replies, { action: "delete-status", statusId: status.doid, replyId: child.id });
  assert.equal(removed.kind, "confirmed", JSON.stringify(removed));
  const afterReplyDelete = await read(reader, replies, "status-replies");
  assert.ok(afterReplyDelete.entries.some(row => row.id === parent.id && row.text === reply));
  assert.ok(afterReplyDelete.entries.every(row => row.id !== child.id || row.deleted));
  assert.deepEqual(fixture("state").replies.map(row => [row.id, row.uid, row.message]), [[parent.id, "2", reply], [child.id, "0", ""]]);

  const deleted = await submit(author, "1", own, { action: "delete-status", statusId: status.doid });
  assert.equal(deleted.kind, "confirmed", JSON.stringify(deleted));
  assert.deepEqual((await read(author, own, "statuses")).entries, []);
  assert.deepEqual(fixture("state"), { statuses: [], replies: [] });
  assert.equal(appRequests, 0);
  return { replyDefaults, replyPersisted: true, appRequests, nativeSDKRequests: trace.length, trace };
}
