import assert from "node:assert/strict";
import { createModeratorPanelClient } from "tsdm-sdk";

// Failures: the wrong or ineligible member is selected, optional email is sent,
// the pending list misstates a verdict, or local deletion removes the UCenter identity.
const native = { representation: "native" };
const queuePath = "/forum.php?mod=modcp&action=moderate&op=members&filter=0";
const reason = "Disposable application review & exact decision";

export async function modcpRegistrationInstalled({ origin, founder, observer, credentials, state, loginApplicant }) {
  const { candidates, activeGroup } = state("seed-native-modcp-registration");
  const select = verdict => candidates.find(candidate => candidate.verdict === verdict);
  const observe = () => state("observe-native-modcp-registration");
  const owner = Object.freeze({ memberId: "1", continuity: "disposable-registration-review" });
  const requests = [];
  const controls = [];
  let fault;
  let approved;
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
        throw new Error("Attempted App request in the native registration queue replay");
      }
      assert.equal(url.origin, origin);
      assert.equal(url.pathname, "/forum.php");
      assert.equal(params.size, new Set(params.keys()).size);
      assert.equal(params.get("mod"), "modcp");
      assert.ok(["home", "login", "moderate"].includes(action));
      assert.equal(request.fresh, true);
      assert.deepEqual(request.session, owner);
      if (action === "moderate") {
        assert.equal(params.get("op"), "members");
        assert.equal(params.has("fid"), false);
        assert.equal(params.has("posttableid"), false);
        if (request.method === "POST") {
          assert.ok(approved, "A fixture verdict requires an exact separate approval");
          assert.equal(params.get("inajax"), "1");
          assert.equal(params.get("infloat"), "yes");
          assert.equal(request.effect, true);
          const fields = new URLSearchParams(request.body);
          assert.equal(fields.size, 7);
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
          assert.deepEqual(Object.fromEntries([...fields].filter(([key]) => key !== "formhash")), {
            filter: "0", modact: approved.verdict, modsubmit: "1", handlekey: "mods", "moderate[]": approved.id, reason,
          });
          dispatch = { id: approved.id, verdict: approved.verdict };
          approved = null;
        } else {
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
          assert.equal(request.body, undefined);
          assert.equal(params.get("filter"), "0");
          if (dialog) {
            assert.ok(approved);
            assert.equal(params.get("moderate[]"), approved.id);
            assert.equal(params.get("modact"), approved.verdict);
            assert.equal(params.get("inajax"), "1");
          } else {
            assert.equal(url.pathname + url.search, queuePath);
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
  const open = async () => expect(await panel.readQueue("members", "0", 1, native), "queue").page;
  const initial = await open();
  assert.equal(initial.hasNext, false);
  assert.deepEqual(initial.items.map(row => row.id), before.validations.map(row => row.uid).reverse());
  for (const candidate of candidates) {
    const listed = initial.items.find(row => row.id === candidate.id);
    assert.equal(listed.author, candidate.name);
    assert.equal(listed.message, `Disposable application ${candidate.name}`);
    const stored = before.members.find(row => row.uid === candidate.id);
    assert.deepEqual([stored.status, stored.groupid, stored.freeze],
      candidate.verdict === "freeze" ? [0, activeGroup, 2] : [0, 8, 0]);
    assert.deepEqual(listed.actions, candidate.verdict === "freeze" ? ["validate", "ignore"] : ["validate", "ignore", "delete"]);
  }
  const outsiderQueue = await observer.request(queuePath);
  assert.ok(candidates.every(candidate => !outsiderQueue.body.includes(`pidcheck_${candidate.id}`)));
  const start = requests.length;
  expect(await panel.moderateQueue(initial, select("validate").id, "validate", reason, false), "not-confirmed");
  expect(await panel.moderateQueue({ ...initial }, select("validate").id, "validate", reason, true), "stale");
  assert.deepEqual(await panel.moderateQueue(initial, select("freeze").id, "delete", reason, true),
    { kind: "refused", code: "queue-action-unavailable" });
  assert.equal(requests.length, start);
  assert.deepEqual(observe(), before);
  const edited = select("validate");
  const originalMessage = before.validations.find(row => row.uid === edited.id).message;
  const changedMessage = "Disposable application changed after review";
  state("change-native-modcp-registration", edited.id, changedMessage);
  const beforeRefresh = requests.length;
  assert.deepEqual(await panel.moderateQueue(initial, edited.id, "validate", reason, true),
    { kind: "refused", code: "queue-item-changed" });
  assert.deepEqual(requests.slice(beforeRefresh), [{ method: "GET", route: queuePath, dispatch: null, status: 200 }]);
  assert.deepEqual(observe(), { ...before, validations: before.validations.map(row => row.uid === edited.id ?
    { ...row, message: changedMessage } : row) });
  state("change-native-modcp-registration", edited.id, originalMessage);
  assert.deepEqual(observe(), before);

  const outcomes = [];
  const snapshots = [];
  const remaining = new Set(initial.items.map(row => row.id));
  const dispatches = () => requests.filter(row => row.dispatch).length;
  for (const verdict of ["validate", "ignore", "delete"]) {
    const candidate = select(verdict);
    const page = await open();
    assert.ok(page.items.some(row => row.id === candidate.id && row.actions.includes(verdict)));
    const count = dispatches();
    approved = candidate;
    const result = await panel.moderateQueue(page, candidate.id, verdict, reason, true);
    expect(result, "completed");
    assert.deepEqual(result.confirmedIds, [candidate.id]);
    assert.equal(approved, null);
    assert.equal(dispatches(), count + 1);
    expect(await panel.moderateQueue(page, candidate.id, verdict, reason, true), "stale");
    assert.equal(dispatches(), count + 1);
    remaining.delete(candidate.id);
    assert.deepEqual((await open()).items.map(row => row.id), [...remaining]);
    outcomes.push({ id: candidate.id, verdict, result });
    snapshots.push(observe());
  }
  const [afterApprove, afterIgnore, afterDelete] = snapshots;
  const active = select("validate");
  const rejected = select("ignore");
  const deleted = select("delete");
  assert.deepEqual(afterApprove, { ...before,
    members: before.members.map(row => row.uid === active.id ? { ...row, groupid: activeGroup, freeze: 0 } : row),
    validations: before.validations.filter(row => row.uid !== active.id) });
  const ignoredValidation = afterIgnore.validations.find(row => row.uid === rejected.id);
  assert.ok(ignoredValidation.moddate > 0);
  assert.deepEqual(afterIgnore, { ...afterApprove, validations: afterApprove.validations.map(row => row.uid === rejected.id ? {
    ...row, status: 1, admin: "labfounder", moddate: ignoredValidation.moddate, remark: reason.replace("&", "&amp;"),
  } : row) });
  assert.deepEqual(afterDelete, { ...afterIgnore, members: afterIgnore.members.filter(row => row.uid !== deleted.id),
    validations: afterIgnore.validations.filter(row => row.uid !== deleted.id),
    related: Object.fromEntries(Object.entries(afterIgnore.related).map(([table, ids]) => [table, ids.filter(id => id !== deleted.id)])) });
  assert.ok(before.ucenter.includes(deleted.id) && afterDelete.ucenter.includes(deleted.id));
  assert.ok(Object.values(before.related).every(ids => ids.includes(deleted.id)));

  const rejectedPath = queuePath.replace("filter=0", "filter=1");
  const rejectedList = await founder.request(rejectedPath);
  assert.equal(rejectedList.status, 200);
  assert.match(rejectedList.body, /<option value="1" selected>Rejected Users/);
  assert.deepEqual([...rejectedList.body.matchAll(/id="pidcheck_(\d+)"/g)].map(([, uid]) => uid), [rejected.id]);
  controls.push({ route: rejectedPath, status: rejectedList.status, ids: [rejected.id] });

  const profilePath = "/home.php?mod=spacecp&ac=profile";
  for (const candidate of [active, rejected]) {
    const session = await loginApplicant(candidate.name);
    const profile = await session.request(profilePath);
    assert.equal(profile.status, 200);
    assert.ok(profile.body.includes(`discuz_uid = '${candidate.id}'`));
    const resubmission = profile.body.includes('name="regmessagenew"');
    assert.equal(resubmission, candidate === rejected);
    if (resubmission) assert.ok(profile.body.includes(reason.replace("&", "&amp;")));
    controls.push({ route: profilePath, status: profile.status, signedInUid: candidate.id, resubmission });
  }
  const deletedPath = `/home.php?mod=space&do=profile&uid=${deleted.id}`;
  const missing = await observer.request(deletedPath);
  assert.match(missing.body, /Sorry, the specified user space does not exist/);
  controls.push({ route: deletedPath, status: missing.status, profileMissing: true });
  assert.equal(appAttempts, 0);
  return { modcpRegistration: { requests, controls, appAttempts, outsiderQueueStatus: outsiderQueue.status,
    before, afterApprove, afterIgnore, afterDelete, refusedChangedApplication: true, outcomes } };
}
