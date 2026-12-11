import assert from "node:assert/strict";

export function stockReportRequest(address, request) {
  assert.equal(address.origin, "https://forum.test");
  assert.ok(["/home.php", "/admin.php", "/index.php"].includes(address.pathname));
  const params = new URLSearchParams(address.search);
  const embedded = params.get("platform")?.split("?")[1];
  if (embedded) for (const [key, value] of new URLSearchParams(embedded)) {
    assert.equal(params.has(key), false);
    params.set(key, value);
  }
  const action = params.get("action");
  if (action !== "report") {
    assert.ok(action === null || action === "logout");
    if (address.pathname === "/home.php") {
      assert.equal(request.method, "GET");
      assert.equal(address.search, "?mod=spacecp");
    } else if (request.method === "POST") {
      assert.equal(action, null);
      assert.equal(new URLSearchParams(request.body).get("admin_type"), "1");
    }
    return undefined;
  }
  assert.equal(address.pathname, "/admin.php");
  const operation = params.get("operation");
  const scope = operation === "resolved" ? "resolved" : "pending";
  const page = params.get("page");
  assert.ok([...params.keys()].every(key => ["app", "platform", "action", "operation", "page", "lpp"].includes(key)));
  if (request.method === "GET") {
    assert.ok(operation === null || operation === "resolved");
    assert.equal(params.get("lpp"), page === null ? null : "20");
    assert.ok(page === null || page === "2");
    return { scope, page: Number(page ?? "1") };
  }
  assert.equal(request.method, "POST");
  assert.ok(operation === "newreport" || operation === "resolved");
  assert.equal(page, null);
  assert.equal(params.has("lpp"), false);
  const form = new URLSearchParams(request.body);
  const ids = form.getAll("reportids[]");
  const [id] = ids;
  const resolve = form.has("resolvesubmit");
  const submit = resolve ? "resolvesubmit" : "delsubmit";
  const expected = ["anchor", "formhash", "reportids[]", "scrolltop", submit];
  assert.match(form.get("formhash"), /^[a-f0-9]{8}$/);
  assert.ok(form.get(submit));
  assert.equal(form.get("scrolltop"), "");
  assert.equal(form.get("anchor"), "");
  if (resolve) {
    assert.equal(scope, "pending");
    assert.deepEqual(ids, ["803"]);
    expected.push(`reportuids[${id}]`, `creditsvalue[${id}]`, `msg[${id}]`);
    assert.equal(form.get(`reportuids[${id}]`), "2");
    assert.equal(form.get(`creditsvalue[${id}]`), "0");
    assert.equal(form.get(`msg[${id}]`), "");
  } else {
    assert.deepEqual(ids, [scope === "pending" ? "802" : "902"]);
  }
  assert.deepEqual([...form.keys()].sort(), expected.sort());
  return { scope, operation: resolve ? "resolve" : "delete", ids, ...(resolve && { reward: 0, message: "" }) };
}

export async function exerciseStockAdminReports({ panel, access, state, requests }) {
  assert.equal(typeof panel.readNativeAdminReports, "function", "The installed SDK must read the native ACP report lists");
  state("seed-native-reports");
  const observe = () => state("observe-native-reports");
  const original = observe();
  assert.equal(original.rows.length, 48);
  assert.deepEqual(original.rpc, []);
  assert.deepEqual(original.notices, []);
  const posts = () => requests().filter(row => row.report?.operation);

  function expectPage(page, scope, number) {
    assert.equal(page.kind, "native-admin-reports", JSON.stringify({ page, routes: requests().slice(-9) }));
    assert.equal(page.scope, scope);
    assert.equal(page.page, number);
    assert.equal(page.pages, 2);
    assert.equal(Boolean(page.nextURL), number === 1);
  }
  const open = async scope => {
    const first = await panel.readNativeAdminReports(access, scope);
    expectPage(first, scope, 1);
    const second = await panel.openNextNativeAdminReports(first);
    expectPage(second, scope, 2);
    return { first, second };
  };
  function expectStock(rows) {
    const observed = observe();
    assert.deepEqual(observed, { ...original, rows });
    return observed;
  }
  function expectWrite({ result, index, operation, scope, id, first }) {
    assert.deepEqual(result, { kind: "native-reports-observed", operation, reportIds: [id] },
      JSON.stringify({ result, routes: requests().slice(first) }));
    assert.equal(posts().length, index);
    assert.equal(posts().at(-1).status, 200);
    assert.deepEqual(posts().at(-1).report, { operation, scope, ids: [id], ...(operation === "resolve" && { reward: 0, message: "" }) });
    const reports = requests().slice(first).filter(row => row.report).map(row => row.report);
    assert.deepEqual(reports[0], { scope, page: 2 });
    assert.equal(reports[1].operation, operation);
    assert.deepEqual(reports.slice(2), operation === "resolve" ? [{ scope: "resolved", page: 1 }] : [
      { scope: "pending", page: 1 }, { scope: "pending", page: 2 }, { scope: "resolved", page: 1 }, { scope: "resolved", page: 2 },
    ]);
  }

  const pending = await open("pending");
  const resolved = await open("resolved");
  for (const [scope, pages] of [["pending", pending], ["resolved", resolved]]) {
    const expected = original.rows.filter(row => (row.opuid > 0) === (scope === "resolved")).map(row => row.id).reverse();
    assert.equal(pages.first.total, 24);
    assert.equal(pages.second.total, 24);
    assert.deepEqual(pages.first.reports.map(row => row.id), expected.slice(0, 20));
    assert.deepEqual(pages.second.reports.map(row => row.id), expected.slice(20));
  }
  const source = pending.second.reports.find(row => row.id === "803");
  assert.deepEqual(source.reporter, { memberId: "2", name: "labmember" });
  assert.equal(source.target, "https://report-target.invalid/pending/803");
  assert.equal(source.reason, "Fixture report 803");
  assert.ok(source.reward.values.includes(0) && source.reward.values.includes(5));
  assert.equal(resolved.second.reports.find(row => row.id === "902").resolution.operator, "labfounder");

  const beforeDecline = requests().length;
  const forged = await panel.readNativeAdminReports({ ...access }, "pending");
  const copied = await panel.openNextNativeAdminReports({ ...pending.first });
  const duplicate = await panel.deleteNativeAdminReports(pending.second, ["803", "803"], true);
  const wrongScope = await panel.resolveNativeAdminReports(resolved.second, [{ reportId: "902" }], true);
  const declined = await panel.resolveNativeAdminReports(pending.second, [{ reportId: "803" }], false);
  assert.deepEqual([forged.kind, copied.kind, duplicate.kind, wrongScope.kind, declined.kind],
    ["invalid-input", "invalid-input", "invalid-input", "invalid-input", "not-confirmed"]);
  assert.equal(requests().length, beforeDecline);
  expectStock(original.rows);

  const resolveStart = requests().length;
  const resolution = await panel.resolveNativeAdminReports(pending.second, [{ reportId: "803" }], true);
  expectWrite({ result: resolution, index: 1, operation: "resolve", scope: "pending", id: "803", first: resolveStart });
  const originalRow = original.rows.find(row => row.id === "803");
  const resolvedRow = observe().rows.find(row => row.id === "803");
  assert.ok(resolvedRow.optime > originalRow.dateline);
  assert.deepEqual(resolvedRow, { ...originalRow, opuid: 1, opname: "labfounder", optime: resolvedRow.optime, opresult: "ignore" });
  const afterResolve = expectStock(original.rows.map(row => row.id === "803" ? resolvedRow : row));

  async function deleteFrom(scope, id, index, before) {
    const page = (await open(scope)).second;
    assert.ok(page.reports.some(row => row.id === id));
    const start = requests().length;
    assert.equal((await panel.deleteNativeAdminReports(page, [id], false)).kind, "not-confirmed");
    assert.equal(requests().length, start);
    const result = await panel.deleteNativeAdminReports(page, [id], true);
    expectWrite({ result, index, operation: "delete", scope, id, first: start });
    return expectStock(before.rows.filter(row => row.id !== id));
  }
  const afterPendingDelete = await deleteFrom("pending", "802", 2, afterResolve);
  const afterResolvedDelete = await deleteFrom("resolved", "902", 3, afterPendingDelete);
  const pageBeforeMove = (await open("pending")).second;
  assert.ok(pageBeforeMove.reports.some(row => row.id === "801"));
  state("move-native-report");
  const moved = observe();
  const stale = await panel.deleteNativeAdminReports(pageBeforeMove, ["801"], true);
  assert.equal(stale.kind, "stale");
  assert.equal(posts().length, 3);
  assert.equal(moved.rows.find(row => row.id === "801").opuid, 1);
  assert.deepEqual(observe(), moved);

  return { discovery: { pending: 24, resolved: 24, pagesPerScope: 2 },
    rejected: [forged.kind, copied.kind, duplicate.kind, wrongScope.kind, declined.kind, stale.kind], resolvedRow,
    deleted: { pending: "802", resolved: "902" }, remaining: afterResolvedDelete.rows.length,
    unchangedRpc: afterResolvedDelete.rpc, unchangedNotices: afterResolvedDelete.notices, reportPosts: posts().length };
}
