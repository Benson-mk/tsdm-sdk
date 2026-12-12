import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

const origin = "https://forum.test";
const owner = Object.freeze({ memberId: "1", continuity: "disposable-post-bin" });

export async function modcpPostBinInstalled({ founder, credentials, state }) {
  const { fid } = state("seed-native-authored-posts");
  state("configure-exact-modcp-recycle", String(fid));
  state("seed-native-modcp-post-bin");
  const before = state("observe-exact-modcp-recycle", String(fid));
  const defaultTable = process.env.TSDM_NATIVE_STOCK_MODCP_POST_BIN_DEFAULT === "1";
  const expectedSlot = defaultTable ? "0" : "1";
  const requests = [];
  let fault;
  let approved;
  let appAttempts = 0;
  const client = createModeratorPanelClient({ origin, session: () => owner, transport: { async request(destination, request) {
    const url = new URL(destination);
    const action = url.searchParams.get("action");
    const fields = new URLSearchParams(request.body);
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the native post bin");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(url.hash, "");
      assert.equal(url.searchParams.get("mod"), "modcp");
      assert.ok(["home", "login", "recyclebinpost"].includes(action));
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (request.method === "POST") {
        assert.equal(request.effect, true);
        assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
        if (action === "recyclebinpost") {
          const slot = fields.get("posttableid");
          assert.equal(slot, expectedSlot);
          const values = Object.fromEntries([...fields].filter(([key]) => key !== "formhash"));
          assert.equal(fields.size - 1, Object.keys(values).length);
          if (url.searchParams.get("op") === "search") {
            assert.deepEqual(values, { fid: String(fid), users: "labmember", posttableid: expectedSlot, searchsubmit: "true" });
          } else {
            assert.ok(approved, "A bin change must have an explicitly approved post");
            assert.equal(url.searchParams.get("fid"), String(fid));
            const { id, op } = approved;
            assert.deepEqual(values, { posttableid: expectedSlot, op, oldop: "list", dosubmit: "submit", "moderate[0]": id });
            dispatch = { id, op, slot };
            approved = null;
          }
        } else {
          assert.equal(action, "login");
        }
      } else {
        assert.equal(request.method, "GET");
        assert.equal(request.effect, false);
        assert.equal(request.body, undefined);
        if (action === "recyclebinpost") {
          assert.equal(url.searchParams.get("fid"), String(fid));
          if (defaultTable) {
            const earlierLists = requests.filter(row => row.method === "GET" && row.query.action === "recyclebinpost");
            assert.equal(url.searchParams.get("posttableid"), earlierLists.length >= 2 ? "0" : null);
          }
          else assert.ok(["0", "1", "2", "19"].includes(url.searchParams.get("posttableid")));
        }
      }
    } catch (error) { fault = error; throw error; }
    const response = await founder.request(url.pathname + url.search, {
      method: request.method, body: request.body, referer: origin + "/", headers: { Host: "forum.test" },
    });
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), status: response.status,
      method: request.method, effect: request.effect, dispatch });
    if (dispatch?.op === "delete") throw new Error("Deliberately discarded stock purge response after dispatch");
    return { status: response.status, body: response.body, url: destination, redirect: "none",
      contentType: String(response.headers["content-type"]), headers: response.headers };
  } } });
  function expect(result, expected) {
    if (fault) throw fault;
    assert.equal(result.kind, expected, JSON.stringify({ result, requests }));
    return result;
  }
  // The omitted-table route must keep native mode through separate panel login,
  // the served default slot, search preparation, and the final bin readback.
  const readDefault = () => client.readRecycleBin("posts", String(fid), 1, "native");
  const offer = expect(await (defaultTable ? readDefault() : client.readDashboard({ representation: "native" })), "panel-login");
  expect(await client.login(offer.form, credentials.key, true), "dashboard");
  const read = (slot, page = 1) => client.readRecycleBin("posts", String(fid), page, "native", slot);
  const entries = page => page.items.map(({ id, threadId, authorId }) => [id, threadId, authorId]);
  const base = expect(await (defaultTable ? readDefault() : read("0")), "recycle-bin").page;
  assert.equal(base.postTableId, "0");
  assert.deepEqual(entries(base), [["12102", "12100", "2"]]);
  if (defaultTable) {
    assert.equal(base.canSearch, true);
    expect(await client.searchRecycleBin(base, { users: "labmember" }, false), "not-confirmed");
    const found = expect(await client.searchRecycleBin(base, { users: "labmember" }, true), "recycle-bin").page;
    assert.equal(found.postTableId, "0");
    assert.deepEqual(entries(found), [["12102", "12100", "2"]]);
    expect(await client.restoreFromRecycleBin(found, ["12102"], false), "not-confirmed");
    approved = { id: "12102", op: "restore" };
    const restored = expect(await client.restoreFromRecycleBin(found, [approved.id], true), "completed");
    assert.deepEqual(restored.confirmedIds, ["12102"]);
    expect(await client.restoreFromRecycleBin(found, ["12102"], true), "stale");
    const after = state("observe-exact-modcp-recycle", String(fid));
    assert.deepEqual(after.tables, before.tables.map(table => table.tableId === "0" ? {
      ...table, posts: table.posts.map(post => post.pid === 12102 ? { ...post, invisible: 0 } : post),
    } : table));
    assert.deepEqual(after.credit, before.credit.map(row => row.uid === 2 ? { ...row, extcredits2: row.extcredits2 + 1 } : row));
    assert.deepEqual(after.threads, before.threads.map(thread => thread.tid === 12100 ? { ...thread, replies: thread.replies + 1 } : thread));
    assert.equal(requests.filter(row => row.dispatch).length, 1);
    assert.equal(approved, null);
    assert.equal(appAttempts, 0);
    return { modcpDefaultPostBin: { requests, before, after, restored, appAttempts } };
  }
  const empty = expect(await read("2"), "recycle-bin").page;
  assert.equal(empty.postTableId, "2");
  assert.deepEqual(entries(empty), []);
  assert.equal(empty.canRestore, false);
  expect(await read("19"), "invalid-response");
  const split = expect(await read("1"), "recycle-bin").page;
  assert.equal(split.postTableId, "1");
  assert.deepEqual(entries(split), [["12228", "12200", "3"], ["12204", "12200", "2"]]);
  assert.equal(split.hasNext, true);
  const second = expect(await read("1", 2), "recycle-bin").page;
  assert.equal(second.postTableId, "1");
  assert.equal(second.number, 2);
  assert.equal(second.hasNext, false);
  assert.deepEqual(entries(second), [["12203", "12200", "2"], ["12202", "12200", "2"]]);
  const writes = requests.filter(row => row.dispatch).length;
  state("hide-native-modcp-post-bin-target");
  expect(await client.restoreFromRecycleBin(split, ["12204"], true), "stale");
  assert.equal(requests.filter(row => row.dispatch).length, writes);
  state("return-native-modcp-post-bin-target");
  assert.deepEqual(state("observe-exact-modcp-recycle", String(fid)), before);
  const renewed = expect(await read("1"), "recycle-bin").page;
  assert.equal(split.canSearch, true);
  expect(await client.searchRecycleBin(renewed, { users: "labmember" }, false), "not-confirmed");
  const found = expect(await client.searchRecycleBin(renewed, { users: "labmember" }, true), "recycle-bin").page;
  assert.equal(found.postTableId, "1");
  assert.equal(found.hasNext, true);
  assert.deepEqual(entries(found), [["12204", "12200", "2"], ["12203", "12200", "2"]]);
  const start = requests.length;
  expect(await client.restoreFromRecycleBin(found, ["12203"], false), "not-confirmed");
  expect(await client.restoreFromRecycleBin({ ...found }, ["12203"], true), "stale");
  expect(await client.permanentlyDeleteFromRecycleBin(found, ["12102"], true), "invalid-input");
  assert.equal(requests.length, start);
  approved = { id: "12203", op: "restore" };
  const restored = expect(await client.restoreFromRecycleBin(found, [approved.id], true), "completed");
  assert.deepEqual(restored.confirmedIds, ["12203"]);
  expect(await client.restoreFromRecycleBin(found, ["12203"], true), "stale");
  const afterRestore = state("observe-exact-modcp-recycle", String(fid));
  const previous = before.tables.find(table => table.tableId === "1").posts;
  assert.deepEqual(afterRestore.tables.find(table => table.tableId === "1").posts,
    previous.map(post => post.pid === 12203 ? { ...post, invisible: 0 } : post));
  assert.deepEqual(afterRestore.tables[0], before.tables[0]);
  assert.deepEqual(afterRestore.credit, before.credit.map(row => row.uid === 2 ? { ...row, extcredits2: row.extcredits2 + 1 } : row));
  assert.deepEqual(afterRestore.threads, before.threads.map(thread => thread.tid === 12200 ? { ...thread, replies: thread.replies + 1 } : thread));
  const forPurge = expect(await read("1", 2), "recycle-bin").page;
  assert.equal(forPurge.canPermanentlyDelete, true);
  approved = { id: "12202", op: "delete" };
  const deleted = expect(await client.permanentlyDeleteFromRecycleBin(forPurge, [approved.id], true), "completed");
  assert.deepEqual(deleted.confirmedIds, ["12202"]);
  expect(await client.permanentlyDeleteFromRecycleBin(forPurge, ["12202"], true), "stale");
  const afterPurge = state("observe-exact-modcp-recycle", String(fid));
  assert.deepEqual(afterPurge.tables.find(table => table.tableId === "1").posts,
    afterRestore.tables.find(table => table.tableId === "1").posts.filter(post => post.pid !== 12202));
  assert.deepEqual(afterPurge.tables[0], before.tables[0]);
  assert.deepEqual(afterPurge.threads, afterRestore.threads);
  assert.deepEqual(afterPurge.credit, afterRestore.credit);
  assert.equal(requests.filter(row => row.dispatch).length, 2);
  assert.equal(approved, null);
  assert.equal(appAttempts, 0);
  return { modcpPostBin: { requests, before, afterRestore, afterPurge, restored, deleted, appAttempts } };
}
