import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

const origin = "https://forum.test";
const owner = Object.freeze({ memberId: "1", continuity: "disposable-thread-bin" });

export async function modcpThreadBinInstalled({ founder, credentials, state }) {
  const { fid } = state("seed-native-authored-posts");
  state("configure-exact-modcp-recycle", String(fid));
  state("seed-native-modcp-thread-bin", String(fid));
  const observe = () => state("observe-native-modcp-thread-bin", String(fid));
  const before = observe();
  const requests = [];
  let fault;
  let approved;
  let appAttempts = 0;
  const client = createModeratorPanelClient({ origin, session: () => owner, transport: { async request(destination, request) {
    const url = new URL(destination);
    const query = Object.fromEntries(url.searchParams);
    const fields = new URLSearchParams(request.body);
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the native thread bin");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(url.hash, "");
      assert.equal(url.searchParams.size, Object.keys(query).length);
      assert.equal(query.mod, "modcp");
      assert.ok(["home", "login", "recyclebin"].includes(query.action));
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (request.method === "POST") {
        assert.equal(request.effect, true);
        assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
        if (query.action === "recyclebin") {
          const values = Object.fromEntries([...fields].filter(([key]) => key !== "formhash"));
          assert.equal(fields.size - 1, Object.keys(values).length);
          if (query.op === "search") {
            assert.deepEqual(values, { fid: String(fid), keywords: "restore-target", searchsubmit: "true" });
          } else {
            assert.ok(approved, "A bin change must have an explicitly approved whole thread");
            assert.equal(query.fid, String(fid));
            const { id, op } = approved;
            assert.deepEqual(values, { op, oldop: "list", dosubmit: "submit", "moderate[0]": id });
            dispatch = { id, op };
            approved = null;
          }
        } else {
          assert.equal(query.action, "login");
        }
      } else {
        assert.equal(request.method, "GET");
        assert.equal(request.effect, false);
        assert.equal(request.body, undefined);
        if (query.action === "recyclebin") assert.equal(query.fid, String(fid));
      }
      assert.equal(query.posttableid, undefined);
      assert.equal(fields.has("posttableid"), false);
    } catch (error) { fault = error; throw error; }
    const response = await founder.request(url.pathname + url.search, {
      method: request.method, body: request.body, referer: origin + "/", headers: { Host: "forum.test" },
    });
    requests.push({ path: url.pathname, query, status: response.status, method: request.method, effect: request.effect, dispatch });
    if (dispatch?.op === "delete") throw new Error("Deliberately discarded stock whole-thread purge response");
    return { status: response.status, body: response.body, url: destination, redirect: "none",
      contentType: String(response.headers["content-type"]), headers: response.headers };
  } } });
  function expect(result, expected) {
    if (fault) throw fault;
    assert.equal(result.kind, expected, JSON.stringify({ result, requests }));
    return result;
  }
  const offer = expect(await client.readDashboard({ representation: "native" }), "panel-login");
  expect(await client.login(offer.form, credentials.key, true), "dashboard");
  const read = (page = 1) => client.readRecycleBin("threads", String(fid), page, "native");
  const entries = page => page.items.map(({ id, threadId, authorId }) => [id, threadId, authorId]);
  const recent = expect(await read(), "recycle-bin").page;
  assert.equal(recent.hasNext, true);
  assert.deepEqual(entries(recent), [["12300", "12300", "3"], ["12200", "12200", "3"]]);
  const next = expect(await read(2), "recycle-bin").page;
  assert.equal(next.hasNext, false);
  assert.deepEqual(entries(next), [["12100", "12100", "3"]]);
  assert.equal(recent.canSearch, true);
  state("hide-native-modcp-thread-bin-target");
  expect(await client.restoreFromRecycleBin(recent, ["12300"], true), "stale");
  assert.equal(requests.filter(row => row.dispatch).length, 0);
  state("return-native-modcp-thread-bin-target");
  assert.deepEqual(observe(), before);
  const fresh = expect(await read(), "recycle-bin").page;
  expect(await client.searchRecycleBin(fresh, { keywords: "restore-target" }, false), "not-confirmed");
  const found = expect(await client.searchRecycleBin(fresh, { keywords: "restore-target" }, true), "recycle-bin").page;
  assert.deepEqual(entries(found), [["12100", "12100", "3"]]);
  expect(await client.permanentlyDeleteFromRecycleBin(found, ["12200"], true), "invalid-input");
  expect(await client.restoreFromRecycleBin(found, ["12100"], false), "not-confirmed");
  approved = { id: "12100", op: "restore" };
  const restored = expect(await client.restoreFromRecycleBin(found, [approved.id], true), "completed");
  assert.deepEqual(restored.confirmedIds, ["12100"]);
  expect(await client.restoreFromRecycleBin(found, ["12100"], true), "stale");
  const afterRestore = observe();
  assert.deepEqual(afterRestore.threads, before.threads.map(row => row.tid === 12100 ? { ...row, displayorder: 0 } : row));
  assert.deepEqual(afterRestore.posts, before.posts.map(row => row.tid === 12100 ? { ...row, invisible: 0 } : row));
  const gains = new Map([[2, { credits: 22, posts: 22, threads: 0 }], [3, { credits: 3, posts: 2, threads: 1 }]]);
  assert.deepEqual(afterRestore.credit, before.credit.map(row => {
    const gain = gains.get(row.uid);
    return gain ? { ...row, extcredits2: row.extcredits2 + gain.credits, posts: row.posts + gain.posts,
      threads: row.threads + gain.threads } : row;
  }));
  const destructive = expect(await read(), "recycle-bin").page;
  assert.equal(destructive.canPermanentlyDelete, true);
  approved = { id: "12200", op: "delete" };
  const deleted = expect(await client.permanentlyDeleteFromRecycleBin(destructive, [approved.id], true), "completed");
  assert.deepEqual(deleted.confirmedIds, ["12200"]);
  expect(await client.permanentlyDeleteFromRecycleBin(destructive, ["12200"], true), "stale");
  const afterPurge = observe();
  assert.deepEqual(afterPurge.threads, afterRestore.threads.filter(row => row.tid !== 12200));
  assert.deepEqual(afterPurge.posts, afterRestore.posts.filter(row => row.tid !== 12200));
  assert.deepEqual(afterPurge.credit, afterRestore.credit);
  assert.equal(requests.filter(row => row.dispatch).length, 2);
  assert.equal(approved, null);
  assert.equal(appAttempts, 0);
  return { modcpThreadBin: { requests, before, afterRestore, afterPurge, restored, deleted, appAttempts } };
}
