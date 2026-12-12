import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createModeratorPanelClient } from "tsdm-sdk";

const origin = "https://native-reports.test";
const reports = `${origin}/forum.php?mod=modcp&action=report`;
const board = `${reports}&fid=10`;
const second = `${board}&page=2`;
const native = { representation: "native" };
const owner = { memberId: "31", continuity: "fixture-report-moderator" };
const oldToken = "feedbeef";
const currentToken = "beefabcd";
const escape = (url) => url.replaceAll("&", "&amp;");
const html = (markup, viewer = "31") => `<html><head><script>var discuz_uid = '${viewer}';</script></head><body>${markup}</body></html>`;
const pendingItems = '<h2 class="mtm mbm">Reports Pending Processing</h2>';
const empty = 'No new reports or no forum selected';
const itemURL = `${origin}/forum.php?mod=redirect&goto=findpost&ptid=80&pid=81`;
const row = ({ reportId = "501", reporter = "77", hiddenReporter = reporter, postURL = itemURL,
  message = "Reporter: Report text<br>Another reporter: Follow-up", rewards = [-3, 2, 7] } = {}) =>
  `<tr><td><input id="report_${reportId}" type="checkbox" name="reportids[]" value="${reportId}">
  <input id="reportuids_${reportId}" type="hidden" name="reportuids[${reportId}]" value="${hiddenReporter}"></td>
  <td><strong>Report Post:</strong><a href="${escape(postURL)}">${escape(postURL)}</a><br><strong>Report Reason:</strong>${message}<br><strong>Report Time:</strong>2026-12-11 08:15</td>
  <td><a href="home.php?mod=space&amp;uid=${reporter}">Fixture reporter</a></td><td>${rewards ?
  `Forum credits:&nbsp;<select name="creditsvalue[${reportId}]">${rewards.map((value) => `<option value="${value}">${value}</option>`).join("")}</select><br><br>Note:&nbsp;<input type="text" name="msg[${reportId}]" value="">` : ""}</td></tr>`;
const pagerURL = (page) => page === 1 ? `${board}&lpp=20` : `${board}&lpp=20&page=${page}`;
const pager = (current, total = 2, nextURL = pagerURL(current + 1)) => `<div class="pg">${Array.from({ length: total }, (_, offset) => {
  const page = offset + 1;
  return page === current ? `<strong>${page}</strong>` : `<a href="${escape(pagerURL(page))}">${page}</a>`;
}).join("")}<label><input name="custompage" value="${current}"><span title="Total ${total} pages"> / ${total} pages</span></label>${current < total ? `<a class="nxt" href="${escape(nextURL)}">Next</a>` : ""}</div>`;
function reportPage({ fid = "10", target = board, rows = row(), token = oldToken, pages = "", caption = empty,
  viewer = "31", allowed = ["10", "11"], active = true } = {}) {
  return html(`<div id="ct"><div class="mn"><div class="bm bw0 mdcp"><h1 class="mt">Manage Reports</h1>
  <form method="post" action="${escape(reports)}"><input type="hidden" name="do" value="search"><input type="hidden" name="formhash" value="${oldToken}">
  <select name="fid" id="fid"><option value="">Select a board</option>${allowed.map((id) =>
    `<option value="${id}"${fid === id ? " selected" : ""}>Board ${id}</option>`).join("")}</select>
  <input name="lpp" type="text" value="20"><button type="submit" name="submit" value="true">Submit</button></form>
  ${rows ? `${pendingItems}<form id="reportform" method="post" action="${escape(target)}">
  <input type="hidden" name="formhash" value="${token}"><table class="dt" id="list_modcp_logs">
  <thead><tr><th></th><th>Content</th><th>Reporter</th><th>Rewards/Penalties</th></tr></thead>
  ${rows}<tr><td><input type="checkbox" name="chkall"></td><td colspan="3"><button type="submit" name="reportsubmit" id="reportsubmit" value="true">Resolve Selected</button></td></tr></table></form>` : caption}
  ${pages}</div></div><div class="appl"><div class="tbn"><ul><li${active ? ' class="a"' : ""}><a href="${escape(reports)}">Manage Reports</a></li></ul></div></div></div>`, viewer);
}
const selector = reportPage({ fid: "0", rows: "" });
const scoped = reportPage();
const refreshed = reportPage({ token: currentToken });
const cleared = reportPage({ rows: "" });
const notice = (target = `${board}&lpp=`, message = "Processing successful, now returning to the management panel", type = "alert_right") =>
  html(`<div id="messagetext" class="${type}"><p>${message}<script type="text/javascript" reload="1">setTimeout('',1000);</script></p>
  <p class="alert_btnleft"><a href="${escape(target)}">Continue</a></p></div>`);
const get = (url, body, extra) => ({ method: "GET", url, body, ...extra });
const post = (body, extra, fields = {
  formhash: currentToken, reportsubmit: "true", "reportids[]": "501", "reportuids[501]": "77",
  "creditsvalue[501]": "2", "msg[501]": "Reviewed report",
}) => ({ method: "POST", url: board, fields, body, ...extra });
const open = [get(reports, selector), get(board, scoped)];
const preflight = [get(reports, selector), get(board, refreshed)];
const results = [];
async function scenario(name, steps, exercise) {
  const requests = [];
  const faults = [];
  let session = owner;
  const client = createModeratorPanelClient({ origin, session: () => session, transport: {
    async request(url, request) {
      const step = steps[requests.length];
      requests.push({ method: request.method, url, effect: request.effect });
      try {
        assert.ok(step, "unexpected request");
        assert.equal(url, step.url);
        assert.equal(request.method, step.method);
        assert.equal(request.effect, step.method === "POST");
        assert.equal(request.fresh, true);
        assert.deepEqual(request.session, owner);
        const body = request.body && new URLSearchParams(request.body);
        assert.deepEqual(body && Object.fromEntries(body), step.fields);
        if (body) assert.equal(body.size, Object.keys(step.fields).length);
      } catch (error) {
        faults.push(error);
        throw error;
      }
      if (step.changeSession) session = { ...owner, continuity: "other-login" };
      if (step.drop) throw new Error("Controlled loss");
      return { status: 200, url, redirect: "none", contentType: "text/html", body: step.body, ...step.response };
    },
  } });
  try { await exercise(client); } catch (error) { throw faults[0] ?? error; }
  if (faults.length) throw faults[0];
  assert.deepEqual(requests, steps.map(({ method, url }) => ({ method, url, effect: method === "POST" })), name);
  results.push({ name, requests });
}
const outcome = (kind) => (result) => assert.equal(result.kind, kind);
const read = (client, fid = "10", page = 1) => client.readReports(fid, page, native);
const decision = { id: "501", credit: 2, message: "Reviewed report" };
const completed = { kind: "acknowledged", id: "501", code: "modcp_report_success", pending: "absent" };
const resolve = async (client, selection = decision, page = 1) => {
  const shown = await read(client, "10", page);
  outcome("reports")(shown);
  outcome("not-confirmed")(await client.resolveReport(shown.page, selection, false));
  return client.resolveReport(shown.page, selection, true);
};

await scenario("native report selector is read without a board", [get(reports, selector)], async (client) => {
  const result = await read(client, "0");
  outcome("reports")(result);
  assert.equal(result.page.canResolve, false);
  assert.deepEqual(result.page.items, []);
  assert.deepEqual(result.page.forums, [{ id: "10", name: "Board 10" }, { id: "11", name: "Board 11" }]);
});
await scenario("unoffered board never receives a scoped request", [get(reports, selector)], async (client) => {
  assert.deepEqual(await read(client, "18"), { kind: "refused", code: "report-forum-unavailable" });
});
await scenario("exact native row and discrete reward values", open, async (client) => {
  const result = await read(client);
  outcome("reports")(result);
  assert.equal(result.page.canResolve, true);
  assert.deepEqual(result.page.reward, { min: -3, max: 7, values: [-3, 2, 7], currency: "Forum credits" });
  assert.deepEqual(result.page.items, [{ id: "501", reporterId: "77", threadId: "80", postId: "81", message: "Reporter: Report text\nAnother reporter: Follow-up" }]);
});
await scenario("allowed board with an explicit empty table puts no item up for resolution", [get(reports, selector), get(board, cleared)], async (client) => {
  const result = await read(client);
  outcome("reports")(result);
  assert.equal(result.page.canResolve, false);
  assert.deepEqual(result.page.items, []);
});
await scenario("a non-post report retains its exact row without attributing a thread", [get(reports, selector),
  get(board, reportPage({ rows: row({postURL: 'https://external.test/example'}) }))], async (client) => {
  const result = await read(client);
  outcome("reports")(result);
  assert.equal(result.page.items[0].threadId, null);
  assert.equal(result.page.items[0].postId, null);
});
await scenario("a stock post report with ptid zero preserves the post ID", [get(reports, selector),
  get(board, reportPage({ rows: row({postURL: itemURL.replace("ptid=80", "ptid=0")}) }))], async (client) => {
  const result = await read(client);
  outcome("reports")(result);
  assert.equal(result.page.items[0].threadId, null);
  assert.equal(result.page.items[0].postId, "81");
});
await scenario("page two qualifies the native pager and served total", [get(reports, selector), get(second, reportPage({ pages: pager(2) }))], async (client) => {
  const result = await read(client, "10", 2);
  outcome("reports")(result);
  assert.equal(result.page.page, 2);
  assert.equal(result.page.pages, 2);
});
for (const [name, body, page = 1] of [
  ["wrong returned selected board", reportPage({ fid: "11" })],
  ["wrong form board", reportPage({ target: `${reports}&fid=11` })],
  ["off-origin form board", reportPage({ target: board.replace(origin, "https://external.test") })],
  ["owner mismatch", reportPage({ viewer: "32" })],
  ["unqualified panel tab", reportPage({ active: false })],
  ["target profile and encoded reporter disagree", reportPage({ rows: row({ hiddenReporter: "78" }) })],
  ["duplicate report ID", reportPage({ rows: row() + row() })],
  ["unexpected empty caption", reportPage({ rows: "", caption: "No records" })],
  ["unestablished page number", scoped, 2],
  ["scoped pager points to a different board", reportPage({ pages: pager(1, 2, pagerURL(2).replace("fid=10", "fid=11")) })],
]) await scenario(`rejects ${name}`, [get(reports, selector), get(page === 1 ? board : second, body)], async (client) => {
  const result = await read(client, "10", page);
  outcome(name === "owner mismatch" ? "session-changed" : "invalid-response")(result);
});
await scenario("credit within range but absent from the offered set sends no POST", open, async (client) => {
  outcome("invalid-input")(await resolve(client, { id: "501", credit: 3 }));
});
await scenario("reward to the same user sends no POST", [get(reports, selector), get(board, reportPage({ rows: row({ reporter: "31" }) }))], async (client) => {
  outcome("invalid-input")(await resolve(client));
});
await scenario("receipt and independent absence qualify a completed resolution", [...open, ...preflight, post(notice()), get(board, cleared)], async (client) => {
  const shown = await read(client);
  assert.deepEqual(await client.resolveReport(shown.page, decision, true), completed);
  outcome("stale")(await client.resolveReport(shown.page, decision, true));
});
await scenario("omitted reward is zero even when the select offers nonzero values", [...open, ...preflight,
  post(notice(), {}, { formhash: currentToken, reportsubmit: "true", "reportids[]": "501", "reportuids[501]": "77" }), get(board, cleared)], async (client) => {
  assert.deepEqual(await resolve(client, { id: "501" }), completed);
});
for (const [name, refreshedBody] of [
  ["reporter changed", reportPage({ rows: row({reporter: "78"}) })],
  ["report content changed", reportPage({ rows: row({message: "Updated report text"}) })],
  ["target changed", reportPage({ rows: row({postURL: itemURL.replace("pid=81", "pid=82")}) })],
  ["reward set changed", reportPage({ rows: row({rewards: [-3, 3, 7]}) })],
  ["credit currency changed", refreshed.replace("Forum credits", "Different credits")],
  ["report already left the list", cleared],
]) await scenario(`${name} before dispatch`, [...open, get(reports, selector), get(board, refreshedBody)], async (client) => {
  assert.deepEqual(await resolve(client), { kind: "refused", code: "report-changed" });
});
await scenario("a revoked board option blocks the refresh and write", [...open, get(reports, reportPage({ fid: "0", rows: "", allowed: ["11"] }))], async (client) => {
  assert.deepEqual(await resolve(client), { kind: "refused", code: "report-forum-unavailable" });
});
for (const [name, response] of [
  ["unrelated acknowledgement", post(notice(undefined, "Other positive message"))],
  ["wrong receipt board", post(notice(`${reports}&fid=11&lpp=`))],
  ["contradictory visible receipt", post(notice().replace('<p class="alert_btnleft">', '<div>Access refused</div><p class="alert_btnleft">'))],
  ["session changed after POST", post(notice(), { changeSession: true })],
  ["bare redirect", post("", { response: { status: 302 } })],
  ["lost response", post("", { drop: true })],
]) await scenario(`${name} is uncertain without retry`, [...open, ...preflight, response], async (client) => {
  outcome("uncertain")(await resolve(client));
});
await scenario("still pending after a receipt is uncertain", [...open, ...preflight, post(notice()), get(board, scoped)], async (client) => {
  outcome("uncertain")(await resolve(client));
});
await scenario("uninspected continuation is insufficient for a disappearance claim", [...open, ...preflight, post(notice()),
  get(board, reportPage({ rows: row({ reportId: "503" }), pages: pager(1) }))], async (client) => {
  outcome("uncertain")(await resolve(client));
});
await scenario("page-two selection scans two scoped pages after its receipt", [get(reports, selector), get(second, reportPage({ pages: pager(2) })),
  get(reports, selector), get(second, reportPage({ pages: pager(2), token: currentToken })), post(notice()),
  get(board, reportPage({ rows: row({ reportId: "503" }), pages: pager(1) })),
  get(second, reportPage({ rows: row({ reportId: "504" }), pages: pager(2) }))], async (client) => {
  assert.deepEqual(await resolve(client, decision, 2), completed);
});
await scenario("duplicate rows across two readback pages leave a moving list uncertain", [get(reports, selector),
  get(second, reportPage({ pages: pager(2) })), get(reports, selector),
  get(second, reportPage({ pages: pager(2), token: currentToken })), post(notice()),
  get(board, reportPage({ rows: row({ reportId: "503" }), pages: pager(1) })),
  get(second, reportPage({ rows: row({ reportId: "503" }), pages: pager(2) }))], async (client) => {
  outcome("uncertain")(await resolve(client, decision, 2));
});
await scenario("a row with no credit or message controls still offers resolution without an award", [get(reports, selector),
  get(board, reportPage({ rows: row({ rewards: null }) })), get(reports, selector),
  get(board, reportPage({ rows: row({ rewards: null }), token: currentToken })),
  post(notice(), {}, { formhash: currentToken, reportsubmit: "true", "reportids[]": "501", "reportuids[501]": "77" }),
  get(board, cleared)], async (client) => {
  assert.deepEqual(await resolve(client, { id: "501" }), completed);
});
await scenario("exact native forum refusal remains a refusal", [...open, ...preflight,
  post(notice(board, "You do not have permission to perform this operation", "alert_info"))], async (client) => {
  assert.deepEqual(await resolve(client), { kind: "refused", code: "quickclear_noperm" });
});
await scenario("native selection can be handed to the separate ACP without dispatch", open, async (client) => {
  const shown = await read(client);
  assert.deepEqual(await client.prepareReportDeletion(shown.page, ["501"], true), {
    kind: "admin-report-deletion", origin, forumId: "10", reportIds: ["501"],
  });
  assert.deepEqual(await client.deleteReports(shown.page, ["501"], true), { kind: "refused", code: "panel-report-delete-unavailable" });
});
const upstream = process.env.TSDM_MODCP_UPSTREAM;
if (upstream) {
  const pin = (name, sha256) => {
    const bytes = readFileSync(join(upstream, "test/data/tsdmapp_390", name));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, name);
    return JSON.parse(bytes.toString("utf8"));
  };
  const success = pin("modcp_report_result_success.json", "9e2f691f37c7d980e39a6c5b17c020d565f5d5e1fdf893969268bb184647e109");
  assert.equal(success.message_key, "modcp_report_success");
  await scenario("archived TSDM Chinese success text in a stock native notice", [...open, ...preflight,
    post(notice(undefined, success.message)), get(board, cleared)], async (client) => {
    assert.deepEqual(await resolve(client), completed);
  });
  const denial = pin("modcp_report_result_range.json", "c741190f014dc8f6bc41073f8ebe8368d6eb99f8e674b54f12fb7a6d28e03028");
  assert.equal(denial.message_key, "quickclear_noperm");
  await scenario("archived TSDM Chinese refusal text in a stock native notice", [...open, ...preflight,
    post(notice(board, denial.message, "alert_error"))], async (client) => {
    assert.deepEqual(await resolve(client), { kind: "refused", code: "quickclear_noperm" });
  });
}
console.log(JSON.stringify({ cases: results.length, results }, null, 2));
