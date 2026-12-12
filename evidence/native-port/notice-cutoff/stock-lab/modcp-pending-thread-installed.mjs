import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

// Failures: incomplete board queue, approval applied to a changed row, hidden side
// effects, stale or duplicate dispatch, or apparent queue removal without publication.
const native = { representation: "native" };
const id = "14100";
const opener = "14101";
const reason = "Disposable moderator approved the exact opener & thread";
const modified = "Changed pending thread content after review";

export async function modcpPendingThreadInstalled({ origin, founder, observer, credentials, state }) {
  const { fid } = state("seed-native-modcp-pending-thread");
  const forumId = String(fid);
  const observe = () => state("observe-native-modcp-pending-thread");
  const owner = Object.freeze({ memberId: "1", continuity: "disposable-pending-thread" });
  const requests = [];
  let fault;
  let approved = false;
  let appAttempts = 0;
  const panel = createModeratorPanelClient({ origin, session: () => owner, transport: { async request(destination, request) {
    const url = new URL(destination);
    const params = url.searchParams;
    const action = params.get("action");
    const dialog = params.get("dosubmit") === "1";
    let dispatch = null;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
        appAttempts++;
        throw new Error("Attempted App request in the native pending queue replay");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(params.size, new Set(params.keys()).size);
      assert.equal(params.get("mod"), "modcp");
      assert.ok(["home", "login", "moderate"].includes(action));
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (action === "moderate") {
        assert.equal(params.get("op"), "threads");
        assert.equal(params.get("fid"), forumId);
        if (request.method === "POST") {
          assert.equal(approved, true);
          assert.equal(params.get("inajax"), "1");
          assert.equal(params.get("infloat"), "yes");
          assert.equal(request.effect, true);
          const fields = new URLSearchParams(request.body);
          assert.equal(fields.size, 7);
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
          assert.deepEqual(Object.fromEntries([...fields].filter(([key]) => key !== "formhash")), {
            filter: "0", modact: "validate", modsubmit: "1", handlekey: "mods", "moderate[]": id, reason,
          });
          approved = false;
          dispatch = { id, reason };
        } else {
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
          assert.equal(request.body, undefined);
          assert.equal(params.get("filter"), "0");
          if (dialog) {
            assert.equal(params.get("moderate[]"), id);
            assert.equal(params.get("modact"), "validate");
            assert.equal(params.get("inajax"), "1");
          } else {
            assert.ok([null, "2"].includes(params.get("page")));
          }
        }
      }
    } catch (error) { fault = error; throw error; }
    const response = await founder.request(url.href, { method: request.method, body: request.body, referer: origin + "/" });
    requests.push({ method: request.method, route: url.pathname + url.search, dispatch, status: response.status });
    return { status: response.status, url: destination, contentType: String(response.headers["content-type"]),
      body: response.body, headers: response.headers, redirect: "none" };
  } } });
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  const access = expect(await panel.readDashboard(native), "panel-login");
  expect(await panel.login(access.form, credentials.key, true), "dashboard");
  const before = observe();
  const read = async number => expect(await panel.readQueue("threads", forumId, number, native), "queue").page;
  const first = await read(1);
  const second = await read(2);
  assert.equal(first.hasNext, true);
  assert.equal(second.hasNext, false);
  assert.deepEqual(first.items.map(item => item.id), before.pending.map(row => row.id).slice(0, 10));
  assert.deepEqual(second.items.map(item => item.id), [id]);
  assert.equal(second.items[0].authorId, "2");
  assert.ok(second.items[0].actions.includes("validate"));
  async function publicOpen() {
    const response = await observer.request(`/forum.php?mod=viewthread&tid=${id}`);
    return { status: response.status, opener: response.body.includes(`id="post_${opener}"`) };
  }
  const publicBefore = await publicOpen();
  assert.equal(publicBefore.opener, false);
  assert.deepEqual(observe(), before);
  const execute = (page, confirmed) => panel.moderateQueue(page, id, "validate", reason, confirmed);
  const dispatches = () => requests.filter(row => row.dispatch);
  const start = requests.length;
  expect(await execute(second, false), "not-confirmed");
  expect(await execute({ ...second }, true), "stale");
  assert.equal(requests.length, start);
  state("change-native-modcp-pending-thread", modified);
  const changed = observe();
  assert.deepEqual(await execute(second, true), { kind: "refused", code: "queue-item-changed" });
  assert.equal(dispatches().length, 0);
  assert.deepEqual(observe(), changed);
  const refreshed = await read(2);
  assert.ok(refreshed.items.find(item => item.id === id).message.includes(modified));
  approved = true;
  const result = await execute(refreshed, true);
  expect(result, "completed");
  assert.deepEqual(result.confirmedIds, [id]);
  assert.equal(dispatches().length, 1);
  assert.equal(approved, false);
  expect(await execute(refreshed, true), "stale");
  const after = observe();
  assert.deepEqual(after.pending, changed.pending.filter(row => row.id !== id));
  assert.deepEqual(after.threads, changed.threads.map(row => row.tid === Number(id) ? { ...row, displayorder: 0, moderated: 1 } : row));
  assert.deepEqual(after.posts, changed.posts.map(row => row.pid === Number(opener) ? { ...row, invisible: 0 } : row));
  const publicAfter = await publicOpen();
  assert.deepEqual(publicAfter, { status: 200, opener: true });
  assert.equal(appAttempts, 0);
  return { modcpPendingThread: { requests, appAttempts, before, changed, after, result, publicBefore, publicAfter } };
}
