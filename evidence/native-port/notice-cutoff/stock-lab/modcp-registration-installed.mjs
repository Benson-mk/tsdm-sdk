import assert from "node:assert/strict";
import { createAccountClient, createModeratorPanelClient } from "tsdm-sdk";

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
  const directRejectedVerdicts = process.env.TSDM_NATIVE_STOCK_REJECTED_VERDICTS === "1"
    ? await checkRejectedVerdicts({ origin, founder, rejected, rejectedPath, pending: open, observe })
    : undefined;
  const reentry = process.env.TSDM_NATIVE_STOCK_REGISTRATION_REENTRY === "1"
    ? await resubmitRejectedApplicant({ origin, rejected, active, activeGroup, loginApplicant, state, observe,
      pending: open, panel, expect, sendVerdict: candidate => { approved = candidate; }, dispatches })
    : undefined;
  assert.equal(appAttempts, 0);
  return { modcpRegistration: { requests, controls, appAttempts, outsiderQueueStatus: outsiderQueue.status,
    before, afterApprove, afterIgnore, afterDelete, refusedChangedApplication: true, outcomes,
    ...(reentry && { reentry }), ...(directRejectedVerdicts && { directRejectedVerdicts }) } };
}

// Failures: the wrong applicant's form is offered, an unapproved or stale review
// posts, or a duplicate dispatch changes the application twice. A receipt can
// also be misleading if the wrong pending row or member is changed in storage.
async function resubmitRejectedApplicant({ origin, rejected, active, activeGroup, loginApplicant, state,
  observe, pending, panel, expect, sendVerdict, dispatches }) {
  const profilePath = "/home.php?mod=spacecp&ac=profile";
  const submitPath = "/member.php?mod=regverify";
  const message = "Revised application: I read the rules & can contribute <archive notes> + 中文";
  const storedMessage = message.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
  const trace = [];
  const sessions = new Map([
    ["rejected-applicant", await loginApplicant(rejected.name)],
    ["active-applicant", await loginApplicant(active.name)],
  ]);
  let continuity = "rejected-applicant";
  let appAttempts = 0;
  let fault;
  let approval = false;
  let malformedAction = false;
  const client = createAccountClient({ origin, session: () => continuity, transport: { async request(destination, request) {
    const url = new URL(destination);
    const route = url.pathname + url.search;
    try {
      if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) appAttempts++;
      assert.equal(appAttempts, 0);
      assert.equal(url.origin, origin);
      assert.equal(request.session, continuity);
      assert.equal(request.fresh, true);
      if (request.method === "POST") {
        assert.equal(approval, true, "The exact applicant and message require explicit approval");
        approval = false;
        assert.equal(continuity, "rejected-applicant");
        assert.equal(route, submitPath);
        assert.equal(request.effect, true);
        assert.equal(request.headers?.Referer, origin + profilePath);
        const form = new URLSearchParams(request.body);
        assert.equal(form.size, 3);
        assert.match(form.get("formhash"), /^[a-f0-9]{8}$/);
        assert.equal(form.get("regmessagenew"), message);
        assert.equal(form.get("verifysubmit"), "true");
      } else {
        assert.equal(request.method, "GET");
        assert.equal(route, profilePath);
        assert.equal(request.effect, false);
        assert.equal(request.body, undefined);
      }
    } catch (error) { fault = error; throw error; }
    const response = await sessions.get(request.session).request(route,
      { method: request.method, body: request.body, referer: request.headers?.Referer });
    trace.push({ method: request.method, route, session: request.session, status: response.status });
    const body = malformedAction && request.method === "GET"
      ? response.body.replace('action="member.php?mod=regverify"', 'action="member.php?mod=regverify&amp;tsdmform=1"')
      : response.body;
    return { status: response.status, url: destination, contentType: String(response.headers["content-type"]),
      body, headers: response.headers, redirect: "none" };
  } } });
  function expectAccount(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }
  const open = async () => expectAccount(await client.openNativeRegistrationResubmission(rejected.id), "registration-resubmission-form");
  const submit = (form, confirmed, value = message) => client.submitNativeRegistrationResubmission(form, value, confirmed);
  const before = observe();
  const rejectedRow = before.validations.find(row => row.uid === rejected.id);
  assert.equal(rejectedRow.status, 1);
  assert.ok(!(await pending()).items.some(row => row.id === rejected.id));

  expectAccount(await client.openNativeRegistrationResubmission(active.id), "invalid");
  continuity = "active-applicant";
  expectAccount(await client.openNativeRegistrationResubmission(active.id), "resubmission-unavailable");
  continuity = "rejected-applicant";
  const old = await open();
  assert.deepEqual(old, { kind: "registration-resubmission-form", memberId: rejected.id, remark: reason,
    messageLabel: "Registration Reason", submitLabel: "Resubmit Application" });
  const start = trace.length;
  expectAccount(await submit(old, false), "not-confirmed");
  expectAccount(await submit({ ...old }, true), "invalid");
  expectAccount(await submit(old, true, "invalid\nmessage"), "invalid");
  continuity = "active-applicant";
  expectAccount(await submit(old, true), "session-changed");
  continuity = "rejected-applicant";
  assert.equal(trace.length, start);

  state("change-native-modcp-registration", rejected.id, "A moderator revised the rejection reason", "remark");
  expectAccount(await submit(old, true), "invalid");
  assert.deepEqual(trace.slice(start).map(row => row.method), ["GET"]);
  state("change-native-modcp-registration", rejected.id, rejectedRow.remark, "remark");
  const staleAction = await open();
  malformedAction = true;
  expectAccount(await submit(staleAction, true), "invalid");
  malformedAction = false;
  assert.ok(trace.every(row => row.method === "GET"));
  assert.deepEqual(observe(), before);

  const form = await open();
  const secondForm = await open();
  const submitFrom = trace.length;
  approval = true;
  const first = submit(form, true);
  expectAccount(await submit(form, true), "invalid");
  expectAccount(await submit(secondForm, true), "invalid");
  expectAccount(await first, "registration-resubmission-acknowledged");
  expectAccount(await submit(form, true), "invalid");
  assert.equal(approval, false);
  assert.deepEqual(trace.slice(submitFrom).map(row => row.method), ["GET", "POST"]);
  const after = observe();
  const reentered = after.validations.find(row => row.uid === rejected.id);
  assert.ok(reentered.submitdate > rejectedRow.submitdate);
  assert.deepEqual(after, { ...before, validations: before.validations.map(row => row.uid === rejected.id ? {
    ...row, status: 0, message: storedMessage, submittimes: row.submittimes + 1, submitdate: reentered.submitdate,
  } : row) });
  const reentryPage = await pending();
  const row = reentryPage.items.find(row => row.id === rejected.id);
  assert.equal(row.author, rejected.name);
  // Stock escapes the stored application again when rendering the queue.
  assert.equal(row.message, storedMessage);
  assert.ok(row.actions.includes("validate"));
  expectAccount(await client.openNativeRegistrationResubmission(rejected.id), "resubmission-unavailable");

  const verdictCount = dispatches();
  sendVerdict({ ...rejected, verdict: "validate" });
  const review = expect(await panel.moderateQueue(reentryPage, rejected.id, "validate", reason, true), "completed");
  assert.deepEqual(review.confirmedIds, [rejected.id]);
  assert.equal(dispatches(), verdictCount + 1);
  assert.ok(!(await pending()).items.some(item => item.id === rejected.id));
  const reviewed = observe();
  assert.deepEqual(reviewed, { ...after, validations: after.validations.filter(item => item.uid !== rejected.id),
    members: after.members.map(member => member.uid === rejected.id ? { ...member, groupid: activeGroup, freeze: 0 } : member) });
  const independent = await (await loginApplicant(rejected.name)).request(profilePath);
  assert.equal(independent.status, 200);
  assert.ok(independent.body.includes(`discuz_uid = '${rejected.id}'`));
  assert.ok(!independent.body.includes('name="regmessagenew"'));
  assert.equal(appAttempts, 0);
  return { trace, appAttempts, before, after, reviewed, review, pendingRow: row,
    independentProfile: { route: profilePath, status: independent.status, signedInUid: rejected.id, resubmission: false },
    refusedBeforeDispatch: ["wrong-member", "declined", "copied-form", "multiline-message", "changed-session",
      "changed-remark", "changed-action", "duplicate-approval", "concurrent-offer"] };
}

// Stock-only control. Follow the rejected row's offered actions with one
// disposable UID. An error receipt alone does not establish zero effects.
async function checkRejectedVerdicts({ origin, founder, rejected, rejectedPath, pending, observe }) {
  const requests = [];
  const path = url => url.pathname + url.search;
  const destination = raw => {
    const url = new URL(raw.replaceAll("&amp;", "&"), origin);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/forum.php");
    assert.equal(url.searchParams.get("mod"), "modcp");
    assert.equal(url.searchParams.get("action"), "moderate");
    assert.equal(url.searchParams.get("op"), "members");
    assert.doesNotMatch(decodeURIComponent(url.href), /tsdmapp|tsdmform|tsdmv|nodoc/i);
    return url;
  };
  const before = observe();
  const memberStatus = before.members.find(row => row.uid === rejected.id).status;
  const validationStatus = before.validations.find(row => row.uid === rejected.id).status;
  assert.deepEqual([memberStatus, validationStatus], [0, 1]);
  const outcomes = [];
  for (const verdict of ["validate", "ignore", "delete"]) {
    const listed = await founder.request(rejectedPath);
    assert.equal(listed.status, 200);
    requests.push({ method: "GET", route: rejectedPath, status: listed.status });
    const row = listed.body.match(new RegExp(`<tr id="pid_${rejected.id}"[^>]*>([\\s\\S]*?)</tr>`))?.[1];
    assert.ok(row?.includes(rejected.name));
    const links = [...row.matchAll(/<a href="([^"]+)" onclick="showWindow\('mods', this\.href\)">/g)]
      .map(match => destination(match[1])).filter(url => url.searchParams.get("modact") === verdict);
    assert.equal(links.length, 1);
    const [dialog] = links;
    assert.equal(dialog.searchParams.get("moderate[]"), rejected.id);
    assert.equal(dialog.searchParams.get("filter"), "1");
    assert.equal(dialog.searchParams.get("dosubmit"), "1");
    for (const [key, value] of Object.entries({ infloat: "yes", handlekey: "mods", inajax: "1", ajaxtarget: "fwin_content_mods" }))
      dialog.searchParams.set(key, value);
    const form = await founder.request(dialog.href);
    assert.equal(form.status, 200);
    requests.push({ method: "GET", route: path(dialog), status: form.status });
    const markup = form.body.match(/<form id="moderateform" method="post"[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/);
    assert.ok(markup);
    const action = destination(markup[1]);
    assert.equal(action.searchParams.get("infloat"), "yes");
    action.searchParams.set("inajax", "1");
    const fields = new URLSearchParams([...markup[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)]
      .map(match => [match[1], match[2]]));
    assert.equal(fields.size, 6);
    assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
    assert.deepEqual(Object.fromEntries([...fields].filter(([key]) => key !== "formhash")), {
      filter: "1", modact: verdict, modsubmit: "1", handlekey: "mods", "moderate[]": rejected.id,
    });
    assert.match(markup[2], /<input type="checkbox" name="sendemail" id="sendemail" class="pc" value="1"\s*\/>/);
    fields.set("reason", "Disposable rejected-list verdict probe");
    const receipt = await founder.request(action.href, { method: "POST", body: fields.toString(), referer: origin + rejectedPath });
    assert.equal(receipt.status, 200);
    requests.push({ method: "POST", route: path(action), status: receipt.status, verdict, uid: rejected.id });
    assert.match(receipt.body, /Review failed, corresponding user not found/);
    assert.doesNotMatch(receipt.body, /Moderation processing completed/);
    assert.deepEqual(observe(), before);
    const reloaded = await founder.request(rejectedPath);
    assert.equal(reloaded.status, 200);
    assert.ok(reloaded.body.includes(`id="pidcheck_${rejected.id}"`));
    requests.push({ method: "GET", route: rejectedPath, status: reloaded.status });
    outcomes.push({ verdict, receipt: "Review failed, corresponding user not found", rejectedRowStillPresent: true, storageUnchanged: true });
  }
  assert.ok(!(await pending()).items.some(row => row.id === rejected.id));
  return { uid: rejected.id, memberStatus, validationStatus, requests, outcomes };
}
