import assert from "node:assert/strict";
import { createModeratorPanelClient, createNoticeClient } from "tsdm-sdk";

// Failures: App fallback, wrong viewer or board, incomplete pagination, altered review,
// unapproved or duplicate dispatch, wrong stored report or credit, and missed recipient delivery.
const id = "803";
const reportCases = {
  positive: { credit: 5, message: "Disposable moderator reviewed this & followed up", systemNotice: true },
  negative: { credit: -5, message: "", systemNotice: true },
  message: { credit: 0, message: "Disposable moderator sent this & applied no credit", systemNotice: false },
};
const view = { representation: "native" };
const noticePath = "/home.php?mod=space&do=notice";

export async function modcpReportsInstalled({ origin, founder, member, observer, credentials, state, checkHeader }) {
  const variant = process.env.TSDM_NATIVE_STOCK_MODCP_REPORT_VARIANT ?? "positive";
  assert.ok(Object.hasOwn(reportCases, variant), `Unknown native report case ${variant}`);
  const { credit, message, systemNotice } = reportCases[variant];
  state("seed-native-credit-set");
  const { fid } = state("seed-native-reports", "modcp");
  const forumId = String(fid);
  const reports = () => state("observe-native-reports").rows;
  const reward = () => state("observe-native-report-reward");
  const before = { reports: reports(), reward: reward() };
  assert.deepEqual(before.reward.rpc, []);
  assert.deepEqual(before.reward.notices, []);
  const pending = before.reports.filter(row => row.opuid === 0 && row.fid === fid).map(row => row.id).reverse();
  assert.equal(pending.length, 23);
  const withdrawal = "Fixture reason changed after review";
  const requests = [];
  let approved = false;
  let fault;
  let appAttempts = 0;

  function transport(jar, owner) {
    return { async request(destination, request) {
      const url = new URL(destination);
      const action = url.searchParams.get("action");
      const fields = new URLSearchParams(request.body);
      let dispatch = null;
      try {
        if (/tsdmapp|tsdmform|tsdmv|nodoc/i.test(decodeURIComponent(url.href))) {
          appAttempts++;
          throw new Error("Attempted App request in the ModCP report replay");
        }
        assert.equal(url.origin, origin);
        assert.equal(url.hash, "");
        assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
        assert.equal(request.fresh, true);
        assert.deepEqual(request.session, owner);
        if (owner.memberId === "1") {
          assert.equal(url.pathname, "/forum.php");
          assert.equal(url.searchParams.get("mod"), "modcp");
          assert.ok(["home", "login", "report"].includes(action));
          assert.ok([...url.searchParams.keys()].every(key => ["mod", "action", "fid", "page"].includes(key)));
          assert.ok([null, forumId].includes(url.searchParams.get("fid")));
          assert.ok([null, "2"].includes(url.searchParams.get("page")));
          if (request.method === "POST") {
            assert.equal(request.effect, true);
            assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
            if (action === "report") {
              assert.equal(approved, true);
              assert.equal(url.searchParams.get("fid"), forumId);
              assert.equal(url.searchParams.has("page"), false);
              const supplied = [...fields].filter(([key]) => key !== "formhash");
              const expected = { reportsubmit: "true", "reportids[]": id, [`reportuids[${id}]`]: "2" };
              if (credit) expected[`creditsvalue[${id}]`] = String(credit);
              if (message) expected[`msg[${id}]`] = message;
              assert.equal(fields.size, 1 + Object.keys(expected).length);
              assert.deepEqual(Object.fromEntries(supplied), expected);
              approved = false;
              dispatch = { id, recipient: "2", credit, message };
            } else {
              assert.equal(action, "login");
            }
          } else {
            assert.equal(request.method, "GET");
            assert.equal(request.effect, false);
            assert.equal(request.body, undefined);
          }
        } else {
          assert.equal(url.pathname + url.search, noticePath);
          assert.equal(request.method, "GET");
          assert.equal(request.effect, true);
          assert.equal(request.body, undefined);
        }
      } catch (error) { fault = error; throw error; }
      const reply = await jar.request(url.href, { method: request.method, body: request.body, referer: origin + "/" });
      requests.push({ member: owner.memberId, method: request.method, route: url.pathname + url.search,
        status: reply.status, effect: request.effect, dispatch });
      return { status: reply.status, body: reply.body, url: destination, redirect: "none",
        contentType: String(reply.headers["content-type"]), headers: reply.headers };
    } };
  }
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, requests }));
    return result;
  }
  const owner = { memberId: "1", continuity: "disposable-modcp-reports" };
  const panel = createModeratorPanelClient({ origin, session: () => owner, transport: transport(founder, owner) });
  const login = expect(await panel.readDashboard(view), "panel-login");
  expect(await panel.login(login.form, credentials.key, true), "dashboard");
  const selector = expect(await panel.readReports("0", 1, view), "reports").page;
  assert.equal(selector.forumId, "0");
  assert.deepEqual(selector.items, []);
  assert.equal(selector.canResolve, false);
  assert.ok(selector.forums.some(board => board.id === forumId));
  assert.deepEqual(await panel.readReports("99999", 1, view), { kind: "refused", code: "report-forum-unavailable" });
  const read = async number => expect(await panel.readReports(forumId, number, view), "reports").page;
  const first = await read(1);
  const second = await read(2);
  assert.deepEqual([first.pages, second.page, second.pages], [2, 2, 2]);
  assert.deepEqual(first.items.map(item => item.id), pending.slice(0, 20));
  assert.deepEqual(second.items.map(item => item.id), pending.slice(20));
  assert.deepEqual(second.items[0], { id, reporterId: "2", threadId: "12100", postId: "12103", message: "Fixture report 803" });
  assert.deepEqual(second.reward, { min: -5, max: 5, values: [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5], currency: "Fixture Coins" });

  const decision = { id, credit, message };
  const dispatches = () => requests.filter(row => row.dispatch);
  const requestCount = requests.length;
  expect(await panel.resolveReport(second, decision, false), "not-confirmed");
  expect(await panel.resolveReport({ ...second }, decision, true), "stale");
  expect(await panel.resolveReport(second, { ...decision, credit: 6 }, true), "invalid-input");
  assert.equal(requests.length, requestCount);
  assert.deepEqual({ reports: reports(), reward: reward() }, before);

  state("change-native-modcp-report", withdrawal);
  assert.deepEqual(await panel.resolveReport(second, decision, true), { kind: "refused", code: "report-changed" });
  assert.equal(dispatches().length, 0);
  assert.deepEqual(reports(), before.reports.map(row => row.id === id ? { ...row, message: withdrawal } : row));
  assert.deepEqual(reward(), before.reward);
  const updated = await read(2);
  assert.equal(updated.items.find(item => item.id === id).message, withdrawal);
  approved = true;
  const result = await panel.resolveReport(updated, decision, true);
  expect(result, "acknowledged");
  assert.deepEqual(result, { kind: "acknowledged", id, code: "modcp_report_success", pending: "absent" });
  assert.equal(approved, false);
  assert.equal(dispatches().length, 1);
  const dispatch = dispatches()[0];
  assert.equal(dispatch.status, 200);
  assert.deepEqual(requests.slice(requests.indexOf(dispatch) + 1).map(row => row.route), [
    `/forum.php?mod=modcp&action=report&fid=${fid}`,
    `/forum.php?mod=modcp&action=report&fid=${fid}&page=2`,
  ]);
  expect(await panel.resolveReport(updated, decision, true), "stale");
  assert.equal(dispatches().length, 1);

  const after = { reports: reports(), reward: reward() };
  const original = before.reports.find(row => row.id === id);
  const resolved = after.reports.find(row => row.id === id);
  assert.ok(resolved.optime > original.dateline);
  assert.deepEqual(after.reports, before.reports.map(row => row === original ? {
    ...row, message: withdrawal, opuid: 1, opname: "labfounder", optime: resolved.optime, opresult: credit ? `1\t${credit}` : "ignore",
  } : row));
  assert.deepEqual(after.reward.balances, before.reward.balances.map(row => row.uid === 2 ?
    { ...row, extcredits1: row.extcredits1 + credit } : row));
  if (credit) {
    assert.equal(after.reward.rpc.length, 1);
    const [{ logid, ...ledger }] = after.reward.rpc;
    assert.ok(logid > 0);
    assert.deepEqual(ledger, { uid: 2, relatedid: Number(id), extcredits1: credit, extcredits2: 0 });
  } else {
    assert.deepEqual(after.reward.rpc, []);
  }
  const storedNotice = after.reward.notices.find(row => row.type === "report");
  assert.ok(storedNotice);
  const displayedCredit = credit > 0 ? `+${credit}` : String(credit);
  if (credit) assert.ok(storedNotice.note.includes(`Fixture Coins&nbsp;${displayedCredit}`));
  else assert.ok(!storedNotice.note.includes("Fixture Coins"));
  if (message) assert.ok(storedNotice.note.includes(message.replace("&", "&amp;")));
  else assert.ok(!storedNotice.note.includes("Disposable moderator"));
  const expectedNotices = [["report", 2, 1]];
  if (systemNotice) expectedNotices.push(["system", 2, 1]);
  assert.deepEqual(after.reward.notices.map(row => [row.type, row.uid, row.new]).sort(), expectedNotices);
  assert.deepEqual(after.reward.prompts, before.reward.prompts.map(row => row.uid === 2 ?
    { ...row, newprompt: row.newprompt + expectedNotices.length } : row));

  async function recipientPage(jar, memberId) {
    const viewer = { memberId, continuity: "independent-recipient" };
    const client = createNoticeClient({ origin, session: () => viewer, transport: transport(jar, viewer) });
    const handoff = client.prepareNativeNoticePage(new URL(noticePath, origin).href);
    expect(handoff, "handoff");
    return expect(await client.openNativeNoticePage(handoff), "notices");
  }
  await checkHeader(member, expectedNotices.length, null, 0);
  await checkHeader(observer, 0, null, 0);
  const recipient = await recipientPage(member, "2");
  const bystander = await recipientPage(observer, "3");
  const notice = recipient.entries.find(row => row.id === storedNotice.id);
  assert.ok(notice);
  if (message) assert.ok(JSON.stringify(notice).includes(message));
  if (credit) assert.ok(JSON.stringify(notice).includes(displayedCredit));
  assert.equal(recipient.readEffect, "possible");
  assert.deepEqual(bystander.entries, []);
  const afterOpening = reward();
  assert.deepEqual(afterOpening.notices, after.reward.notices.map(row => ({ ...row, new: 0 })));
  assert.equal(appAttempts, 0);
  return { modcpReports: { variant, requests, appAttempts, selected: resolved, unchangedReportRows: before.reports.length - 1,
    selectedBoard: forumId, formerPageSizes: [first.items.length, second.items.length], refusedChangedReason: true,
    rejectedUnconfirmedAndDuplicate: true, oneDispatch: true, pendingAbsent: result.pending,
    balanceBefore: before.reward.balances, balanceAfter: after.reward.balances, ledger: after.reward.rpc,
    delivered: { id: storedNotice.id, memberId: "2", message }, bystanderNotices: bystander.entries.length,
    openingAcknowledged: true } };
}
