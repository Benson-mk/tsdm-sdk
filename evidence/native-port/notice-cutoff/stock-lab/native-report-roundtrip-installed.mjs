import assert from "node:assert/strict";
import { createActivityClient, createModeratorPanelClient } from "tsdm-sdk";

// Failures: the wrong signed-in member, post, or board is bound, stale or
// unapproved submissions are sent, or the receipt, aggregate, and queue disagree.
export async function nativeReportRoundtripInstalled({ origin, founder, member, observer, credentials, state }) {
  const { fid } = state("seed-native-report-roundtrip");
  const boardId = String(fid);
  const threadId = "14700";
  const reportedPostId = "14702";
  const id = "802";
  const threadURL = `${origin}/forum.php?mod=viewthread&tid=${threadId}`;
  const queuePath = `/forum.php?mod=modcp&action=report&fid=${boardId}`;
  const reportedPath = `/forum.php?mod=redirect&goto=findpost&ptid=0&pid=${reportedPostId}`;
  const native = { representation: "native" };
  const observe = () => state("observe-native-report-roundtrip");
  const messages = ["Disposable floor report & first detail", "Disposable second witness"];
  const resolution = { id, credit: 0, message: "Disposable exact report was reviewed" };
  const requests = [];
  let fault;
  let approved;
  let changeForm = false;
  let appAttempts = 0;
  const firstOwner = Object.freeze({ memberId: "2", continuity: "disposable-first-reporter" });
  const secondOwner = Object.freeze({ memberId: "3", continuity: "disposable-second-reporter" });
  const moderator = Object.freeze({ memberId: "1", continuity: "disposable-report-moderator" });
  let selected = firstOwner;

  function transport(jar, owner) {
    return { async request(destination, request) {
      const url = new URL(destination);
      const params = url.searchParams;
      const route = url.pathname + url.search;
      let dispatch = null;
      try {
        if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) appAttempts++;
        assert.equal(appAttempts, 0, "A native report may only use ordinary forum routes");
        assert.equal(url.origin, origin);
        assert.equal(url.hash, "");
        assert.equal(params.size, new Set(params.keys()).size);
        assert.equal(request.fresh, true);
        assert.deepEqual(request.session, owner());
        if (request.session.memberId === "1") {
          assert.equal(url.pathname, "/forum.php");
          assert.equal(params.get("mod"), "modcp");
          const action = params.get("action");
          assert.ok(["home", "login", "report"].includes(action));
          assert.ok([null, boardId].includes(params.get("fid")));
          assert.ok([...params.keys()].every(key => ["mod", "action", "fid"].includes(key)));
          if (request.method === "POST") {
            assert.equal(request.effect, true);
            if (action === "report") {
              assert.deepEqual(approved, { action: "resolve", memberId: "1", id });
              assert.equal(route, queuePath);
              const fields = new URLSearchParams(request.body);
              assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
              fields.delete("formhash");
              assert.deepEqual([...fields.keys()].sort(), ["reportsubmit", "reportids[]", `reportuids[${id}]`, `msg[${id}]`].sort());
              assert.deepEqual(Object.fromEntries(fields), {
                reportsubmit: "true", "reportids[]": id, [`reportuids[${id}]`]: "2", [`msg[${id}]`]: resolution.message,
              });
              dispatch = { ...approved };
              approved = undefined;
            } else assert.equal(action, "login");
          } else assert.equal(request.effect, false);
        } else if (url.pathname === "/misc.php") {
          assert.equal(params.get("mod"), "report");
          if (request.method === "POST") {
            assert.equal(request.effect, true);
            assert.equal(route, "/misc.php?mod=report");
            assert.equal(approved?.action, "file");
            assert.equal(approved?.memberId, request.session.memberId);
            const fields = new URLSearchParams(request.body);
            assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
            fields.delete("formhash");
            assert.deepEqual(Object.fromEntries(fields), {
              referer: threadURL, reportsubmit: "true", rtype: "post", rid: reportedPostId, fid: boardId,
              url: "", inajax: "1", handlekey: `miscreport${reportedPostId}`, message: approved.message,
            });
            assert.equal(fields.size, 9);
            dispatch = { ...approved, postId: reportedPostId };
            approved = undefined;
          } else {
            assert.equal(request.effect, false);
            assert.equal(params.get("tid"), threadId);
            assert.equal(params.get("fid"), boardId);
            assert.equal(params.get("rid"), reportedPostId);
            assert.equal(params.get("rtype"), "post");
            assert.equal(params.get("inajax"), "1");
            assert.equal(params.get("handlekey"), `miscreport${reportedPostId}`);
          }
        } else {
          assert.equal(url.href, threadURL);
          assert.equal(request.method, "GET");
          assert.equal(request.effect, false);
        }
      } catch (error) { fault = error; throw error; }
      const response = await jar.request(url.href, { method: request.method, body: request.body, referer: threadURL });
      requests.push({ memberId: request.session.memberId, route, method: request.method, status: response.status, dispatch });
      let body = response.body;
      if (changeForm && request.method === "GET" && url.pathname === "/misc.php") {
        const offered = `name="rid" value="${reportedPostId}"`;
        assert.ok(body.includes(offered));
        body = body.replace(offered, 'name="rid" value="14701"');
      }
      return { status: response.status, body, url: destination, redirect: "none",
        contentType: String(response.headers["content-type"]), headers: response.headers };
    } };
  }
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  const first = createActivityClient({ origin, session: () => selected, transport: transport(member, () => selected) });
  const second = createActivityClient({ origin, session: () => secondOwner, transport: transport(observer, () => secondOwner) });
  const panel = createModeratorPanelClient({ origin, session: () => moderator, transport: transport(founder, () => moderator) });
  const before = observe();
  const access = expect(await panel.readDashboard(native), "panel-login");
  expect(await panel.login(access.form, credentials.key, true), "dashboard");
  const read = async () => expect(await panel.readReports(boardId, 1, native), "reports").page;
  assert.deepEqual((await read()).items.map(row => row.id), ["801"]);
  const target = { action: "report", threadURL, postId: reportedPostId };
  const prepare = async sdk => expect(await sdk.prepareActivity(target, native), "prepared").prepared;
  expect(await first.prepareActivity({ ...target, postId: "14703" }, native), "refused");
  const form = await prepare(first);
  assert.deepEqual(form.target, target);
  assert.equal(form.maxLength, 200);
  assert.ok(form.reasons.includes("Spam/Advertising"));
  const intent = { action: "report", message: messages[0] };
  const effects = () => requests.filter(row => row.dispatch);
  expect(await first.submitActivity({ ...form }, intent), "invalid");
  expect(await first.submitActivity(form, { ...intent, message: "X".repeat(201) }), "invalid");
  selected = { ...firstOwner, continuity: "replacement-report-jar" };
  expect(await first.submitActivity(form, intent), "session-changed");
  selected = firstOwner;
  assert.deepEqual(observe(), before);
  assert.equal(effects().length, 0);
  approved = { action: "file", memberId: "2", message: messages[0] };
  const receipt = expect(await first.submitActivity(form, intent), "accepted");
  assert.equal(approved, undefined);
  assert.equal(effects().length, 1);
  expect(await first.submitActivity(form, intent), "invalid");

  const afterFirst = observe();
  const record = afterFirst.reports.find(row => row.id === id);
  assert.equal(record.url, reportedPath.slice(1));
  assert.deepEqual([record.uid, record.num, record.opuid, record.fid], [2, 1, 0, fid]);
  assert.equal(record.message, `labmember&nbsp;:&nbsp;${messages[0].replace("&", "&amp;")}`);
  assert.deepEqual(afterFirst.reports.filter(row => row.id !== id), before.reports);
  assert.equal(afterFirst.notices.length, 1);
  assert.deepEqual([afterFirst.notices[0].uid, afterFirst.notices[0].from_idtype], [1, "newreport"]);
  const reviewed = await read();
  const row = reviewed.items.find(item => item.id === id);
  assert.deepEqual([row.reporterId, row.threadId, row.postId], ["2", null, reportedPostId]);
  assert.equal(row.message, `labmember : ${messages[0]}`);

  const servedTarget = await founder.request(reportedPath);
  assert.equal(servedTarget.status, 301);
  const destination = new URL(servedTarget.headers.location, origin);
  assert.equal(destination.origin, origin);
  assert.equal(destination.pathname, "/forum.php");
  assert.equal(destination.searchParams.get("tid"), threadId);
  assert.equal(destination.hash, `#pid${reportedPostId}`);
  const independentlyRead = await observer.request(destination.href);
  assert.equal(independentlyRead.status, 200);
  assert.ok(independentlyRead.body.includes('id="postmessage_14702"'));
  assert.ok(independentlyRead.body.includes("Disposable reported reply"));

  const secondIntent = { action: "report", message: messages[1] };
  const stale = await prepare(second);
  changeForm = true;
  expect(await second.submitActivity(stale, secondIntent), "invalid");
  changeForm = false;
  assert.equal(effects().length, 1);
  assert.deepEqual(observe(), afterFirst);
  const secondForm = await prepare(second);
  approved = { action: "file", memberId: "3", message: messages[1] };
  const secondReceipt = expect(await second.submitActivity(secondForm, secondIntent), "accepted");
  assert.equal(approved, undefined);
  assert.equal(effects().length, 2);
  const aggregated = observe();
  assert.deepEqual(aggregated, { ...afterFirst, reports: afterFirst.reports.map(item => item.id === id ? {
    ...item, num: 2, message: `${item.message}<br>labthird&nbsp;:&nbsp;${messages[1]}`,
  } : item) });
  expect(await panel.resolveReport(reviewed, resolution, false), "not-confirmed");
  assert.deepEqual(await panel.resolveReport(reviewed, resolution, true), { kind: "refused", code: "report-changed" });
  assert.equal(effects().length, 2);
  const fresh = await read();
  const combined = fresh.items.find(item => item.id === id);
  assert.equal(combined.message, `${row.message}\nlabthird : ${messages[1]}`);
  assert.equal(combined.reporterId, "2");
  approved = { action: "resolve", memberId: "1", id };
  const resolved = expect(await panel.resolveReport(fresh, resolution, true), "acknowledged");
  assert.deepEqual(resolved, { kind: "acknowledged", id, code: "modcp_report_success", pending: "absent" });
  assert.equal(approved, undefined);
  assert.deepEqual((await read()).items.map(item => item.id), ["801"]);
  assert.equal(effects().length, 3);

  const final = observe();
  const closed = final.reports.find(item => item.id === id);
  assert.ok(closed.optime >= closed.dateline);
  assert.deepEqual(final.reports, aggregated.reports.map(item => item.id === id ? { ...item,
    opuid: 1, opname: "labfounder", optime: closed.optime, opresult: "ignore",
  } : item));
  assert.deepEqual(final.posts, before.posts);
  assert.deepEqual(final.creditLog, before.creditLog);
  assert.equal(final.notices.length, 2);
  assert.deepEqual(final.notices.map(item => item.uid), [1, 2]);
  assert.ok(final.notices[1].note.includes(resolution.message));
  assert.equal(appAttempts, 0);
  return { nativeReportRoundtrip: { appAttempts, requests, receipt, secondReceipt, resolved, before, afterFirst, aggregated, final,
    firstReview: row, combined, independentTarget: { status: servedTarget.status, destination: destination.pathname + destination.search + destination.hash,
      postStatus: independentlyRead.status, postId: reportedPostId } } };
}
