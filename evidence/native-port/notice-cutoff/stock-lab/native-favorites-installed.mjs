import assert from "node:assert/strict";
import { createForumClient, createMemberClient } from "tsdm-sdk";

// Use the served dialogs and separate native list sessions, then compare the
// exact saved record IDs, notes, ownership and counters in independent storage.
export async function nativeFavoritesInstalled({ origin, member, observer, loginApplicant, state }) {
  const { fid, tid } = state("seed-native-stock-favorites");
  const observe = () => state("observe-native-stock-favorites", fid);
  const initial = observe();
  const native = { representation: "native" };
  const trace = [];
  const projection = /tsdmapp|tsdmform|tsdmv|nodoc/i;
  const settings = "/home.php?mod=spacecp";
  let approved;
  let fault;
  const savedFields = (row) => [row.recordId, row.targetId];
  const postCount = () => trace.filter(row => row.method === "POST").length;
  const accountJar = await loginApplicant("labmember");
  function transport(jar, actor, continuity) {
    return { async request(destination, request) {
      const url = new URL(destination);
      const query = url.searchParams;
      const path = url.pathname + url.search;
      const method = request?.method ?? "GET";
      let loseResponse = false;
      trace.push({ actor, path, method });
      try {
        assert.equal(url.origin, origin);
        assert.equal(url.protocol, "https:");
        assert.equal(url.pathname, "/home.php");
        assert.doesNotMatch(decodeURIComponent(url.href), projection);
        assert.equal(query.size, new Set(query.keys()).size);
        if (request?.session !== undefined) assert.equal(request.session, continuity);
        if (path === settings) {
          assert.equal(method, "GET");
        } else if (query.get("do") === "favorite") {
          assert.equal(method, "GET");
          assert.equal(query.get("mod"), "space");
          assert.ok(["thread", "forum"].includes(query.get("type")));
        } else {
          assert.equal(actor, "owner");
          assert.equal(query.get("mod"), "spacecp");
          assert.equal(query.get("ac"), "favorite");
          assert.equal(query.get("inajax"), "1");
          const removing = query.get("op") === "delete";
          const kind = query.get("type");
          assert.ok(["thread", "forum"].includes(kind));
          assert.equal(query.get("formhash"), null, "A favourite dialog GET must be read only");
          if (method === "POST") {
            assert.ok(approved);
            assert.equal(request.effect, true);
            assert.equal(kind, approved.kind);
            assert.equal(removing, approved.recordId !== undefined);
            const fields = new URLSearchParams(request.body);
            assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
            assert.equal(fields.get(removing ? "deletesubmit" : "favoritesubmit"), "true");
            assert.ok(fields.get("handlekey"));
            if (removing) {
              assert.equal(query.get("favid"), approved.recordId);
              assert.equal(query.get("id"), null);
              assert.equal(fields.get("description"), null);
            } else {
              assert.equal(query.get("id"), approved.targetId);
              assert.equal(query.get("spaceuid"), "0");
              assert.equal(fields.get("description"), approved.description);
            }
            loseResponse = approved.loseResponse === true;
            approved = undefined;
          } else {
            assert.equal(method, "GET");
            assert.equal(request.effect, false);
            assert.equal(request.body, undefined);
          }
        }
      } catch (error) {
        fault = error;
        throw error;
      }
      const response = await jar.request(url.href, { method, body: request?.body, referer: `${origin}/home.php?mod=spacecp` });
      trace.at(-1).status = response.status;
      if (loseResponse) {
        trace.at(-1).responseLost = true;
        throw Error("The lab dropped the acknowledgement after stock dispatch");
      }
      return { status: response.status, url: destination, redirect: "none", body: response.body, contentType: response.headers["content-type"] };
    } };
  }
  const ownerSession = "disposable-favorite-owner";
  const owner = createMemberClient({ origin, session: () => ownerSession, transport: transport(member, "owner", ownerSession) });
  const ownersRead = createForumClient({ origin, transport: transport(accountJar, "independent-owner-reader") });
  const observerRead = createForumClient({ origin, transport: transport(observer, "independent-other-member") });
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }
  const read = async (sdk, accountId, kind) => expect(await sdk.readFavorites({ accountId, kind }, native), "favorites").items;
  const runs = [];
  for (const [kind, idtype, targetId] of [["thread", "tid", String(tid)], ["forum", "fid", String(fid)]]) {
    const target = { accountId: "2", kind, targetId };
    const description = `Disposable exact ${kind} favourite`;
    const before = observe();
    assert.deepEqual(await read(ownersRead, "2", kind), []);
    const otherBefore = await read(observerRead, "3", kind);
    assert.equal(otherBefore.length, 1);
    const posts = postCount();
    approved = { ...target, description };
    const added = expect(await owner.addFavorite(approved, native), "added");
    assert.equal(approved, undefined);
    assert.equal(postCount(), posts + 1);
    const readback = await read(ownersRead, "2", kind);
    assert.deepEqual(readback.map(savedFields), [[added.recordId, targetId]]);
    const stored = observe();
    const row = stored.rows.find(entry => String(entry.favid) === added.recordId);
    assert.deepEqual([row.uid, row.idtype, String(row.id), row.description, row.title], [2, idtype, targetId, description, readback[0].title]);
    assert.deepEqual(stored.rows.filter(entry => entry.uid === 3), before.rows);
    assert.deepEqual(stored.counters, { ...before.counters, [kind]: before.counters[kind] + 1 });
    const repeated = expect(await owner.addFavorite({ ...target, description }, native), "already-saved");
    assert.equal(repeated.recordId, added.recordId);
    expect(await owner.removeFavorite({ ...target, recordId: otherBefore[0].recordId }, native), "invalid");
    assert.equal(postCount(), posts + 1);
    assert.deepEqual(observe(), stored);
    approved = { ...target, recordId: added.recordId };
    const removed = expect(await owner.removeFavorite(approved, native), "removed");
    assert.equal(removed.recordId, added.recordId);
    assert.equal(approved, undefined);
    assert.deepEqual(await read(ownersRead, "2", kind), []);
    assert.deepEqual((await read(observerRead, "3", kind)).map(savedFields), otherBefore.map(savedFields));
    expect(await owner.removeFavorite({ ...target, recordId: added.recordId }, native), "already-absent");
    assert.equal(postCount(), posts + 2);
    assert.deepEqual(observe(), before);
    runs.push({ kind, targetId, added, repeated, removed, stored, after: observe() });
  }
  const target = { accountId: "2", kind: "thread", targetId: String(tid) };
  const otherSession = "disposable-wrong-viewer";
  const other = createMemberClient({ origin, session: () => otherSession, transport: transport(observer, "wrong-viewer", otherSession) });
  expect(await other.addFavorite(target, native), "stale");
  assert.equal(postCount(), 4);
  const description = "Disposable exact favourite with an uncertain receipt";
  approved = { ...target, description, loseResponse: true };
  const uncertain = expect(await owner.addFavorite({ ...target, description }, native), "uncertain");
  assert.equal(approved, undefined);
  assert.equal(postCount(), 5);
  const [persisted, ...extra] = await read(ownersRead, "2", target.kind);
  assert.equal(extra.length, 0);
  assert.equal(persisted.targetId, target.targetId);
  const afterLostReply = observe();
  assert.equal(afterLostReply.rows.find(row => String(row.favid) === persisted.recordId && row.uid === 2).description, description);
  assert.deepEqual(afterLostReply.counters, { ...initial.counters, thread: initial.counters.thread + 1 });
  approved = { ...target, recordId: persisted.recordId };
  expect(await owner.removeFavorite(approved, native), "removed");
  assert.equal(approved, undefined);
  assert.equal(postCount(), 6);
  assert.deepEqual(observe(), initial);
  return { stockFavorites: { trace, postCount: postCount(), appAttempts: 0, initial, runs,
    lostAcknowledgement: { result: uncertain, independentRecord: persisted, afterLostReply } } };
}
