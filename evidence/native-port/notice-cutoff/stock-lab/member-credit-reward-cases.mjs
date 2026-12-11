import assert from "node:assert/strict";

const memberIds = ["2", "3"];
const deltas = { 1: 6, 2: -4 };
const beforeVectors = [{ 1: 46, 2: -5, 3: 23 }, { 1: -6, 2: 4, 3: 31 }];
const afterVectors = [{ 1: 52, 2: -9, 3: 23 }, { 1: 0, 2: 0, 3: 31 }];

export function stockCreditRewardRequest(address, request) {
  assert.equal(address.origin, "https://forum.test");
  assert.ok(["/home.php", "/admin.php", "/index.php"].includes(address.pathname));
  const params = new URLSearchParams(address.search);
  const embedded = params.get("platform")?.split("?")[1];
  if (embedded) for (const [key, value] of new URLSearchParams(embedded)) {
    assert.equal(params.has(key), false);
    params.set(key, value);
  }
  const action = params.get("action");
  if (action === null || action === "logout") {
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
  params.delete("app");
  params.delete("platform");
  const operation = params.get("operation");
  if (action === "members" && operation === "credit") {
    assert.equal(request.method, "GET");
    assert.equal(params.size, 3);
    assert.ok(memberIds.includes(params.get("uid")));
    return { kind: "credit", uid: params.get("uid") };
  }
  if (action === "logs") {
    assert.equal(request.method, "GET");
    assert.equal(operation, "credit");
    assert.equal(params.size, 5);
    assert.ok(memberIds.includes(params.get("srch_uid")));
    assert.equal(params.get("srch_operation"), "RPR");
    assert.equal(params.get("frame"), "yes");
    return { kind: "ledger", uid: params.get("srch_uid"), operation: "RPR" };
  }
  assert.equal(action, "members");
  assert.equal(operation, "reward");
  assert.equal(params.get("uid"), "2,3");
  assert.equal(params.get("tablename"), "master");
  if (request.method === "GET") {
    assert.equal(params.get("submit"), "yes");
    assert.equal(params.size, 5);
    return { kind: "preview", memberIds };
  }
  assert.equal(request.method, "POST");
  assert.equal(params.size, 4);
  const form = new URLSearchParams(request.body);
  assert.match(form.get("formhash"), /^[a-f0-9]{8}$/);
  assert.ok(form.get("rewardsubmit"));
  assert.equal(form.get("scrolltop"), "");
  assert.equal(form.get("anchor"), "");
  assert.equal(form.get("updatecredittype"), "0");
  const expected = ["anchor", "formhash", "rewardsubmit", "scrolltop", "updatecredittype"];
  for (const [id, delta] of Object.entries(deltas)) {
    const field = `addextcredits[${id}]`;
    expected.push(field);
    assert.equal(form.get(field), String(delta));
  }
  assert.deepEqual([...form.keys()].sort(), expected.sort());
  return { kind: "submit", memberIds, adjustmentMode: "0", deltas };
}

export async function exerciseStockMemberCreditReward({ panel, access, state, requests }) {
  assert.equal(typeof panel.prepareNativeAdminCreditReward, "function", "The installed SDK must prepare an exact batch reward");
  assert.equal(typeof panel.applyNativeAdminCreditReward, "function");
  state("seed-native-credit-reward");
  const schema = state("probe-native-credit-reward-schema");
  assert.equal(schema.driver, "db_driver_mysqli");
  assert.equal(schema.stockSessionMode, "");
  assert.deepEqual(schema.omittedColumns, [3, 4, 5, 6, 7, 8].map(n => ({ name: `extcredits${n}`, nullable: "NO", default: null })));
  assert.deepEqual(schema.strict, { sqlMode: "STRICT_TRANS_TABLES", inserted: false, errno: 1364, rows: 0 });
  assert.deepEqual(schema.permissive, { sqlMode: "", omittedValues: [0, 0, 0, 0, 0, 0], rollbackRows: 0 });
  const observe = () => state("observe-native-credit-reward");
  const original = observe();
  const posts = () => requests().filter(row => row.reward?.kind === "submit");
  assert.deepEqual(original.rows.map(row => row.uid), [1, 2, 3]);
  assert.deepEqual(original.logs.map(row => row.uid), [1, 2]);
  assert.deepEqual(original.notices, []);
  const getMembers = () => Promise.all(memberIds.map(id => panel.readNativeAdminCredits(access, id)));
  const expectMembers = (members, vectors) => assert.deepEqual(members.map(({ kind, memberId, balances }) => [kind, memberId, balances]),
    memberIds.map((id, i) => ["native-admin-credits", id, vectors[i]]));
  const members = await getMembers();
  expectMembers(members, beforeVectors);

  const noRequests = requests().length;
  const duplicate = await panel.prepareNativeAdminCreditReward(access, [members[0], members[0]], deltas);
  const forged = await panel.prepareNativeAdminCreditReward(access, [members[0], { ...members[1] }], deltas);
  assert.deepEqual([duplicate.kind, forged.kind], ["invalid-input", "invalid-input"]);
  assert.equal(requests().length, noRequests);
  function expectPlan(plan) {
    assert.equal(plan.kind, "native-admin-credit-reward", JSON.stringify({ plan, routes: requests().slice(-9) }));
    assert.deepEqual(plan.members.map(row => row.memberId), memberIds);
    assert.deepEqual(plan.deltas, deltas);
  }
  const prepare = () => panel.prepareNativeAdminCreditReward(access, members.slice().reverse(), deltas);
  const stalePlan = await prepare();
  expectPlan(stalePlan);
  const beforeDecline = requests().length;
  const declined = await panel.applyNativeAdminCreditReward(stalePlan, false);
  const copied = await panel.applyNativeAdminCreditReward({ ...stalePlan }, true);
  assert.deepEqual([declined.kind, copied.kind], ["not-confirmed", "invalid-input"]);
  assert.equal(requests().length, beforeDecline);
  assert.deepEqual(observe(), original);

  state("drift-native-credit-reward-ledger");
  const before = observe();
  const stale = await panel.applyNativeAdminCreditReward(stalePlan, true);
  assert.equal(stale.kind, "stale");
  assert.equal(posts().length, 0);
  assert.deepEqual(observe(), before);

  const plan = await prepare();
  expectPlan(plan);
  const approvedStart = requests().length;
  const result = await panel.applyNativeAdminCreditReward(plan, true);
  assert.equal(result.kind, "native-credit-reward-observed", JSON.stringify({ result, routes: requests().slice(approvedStart) }));
  expectMembers(result.members, afterVectors);
  assert.deepEqual(result.deltas, deltas);
  const actions = requests().slice(approvedStart).flatMap(row => row.reward ? [[row.method, row.reward.kind, row.reward.uid ?? null]] : []);
  assert.deepEqual(actions, [["GET", "preview", null], ["GET", "credit", "2"], ["GET", "credit", "3"],
    ["GET", "ledger", "2"], ["GET", "ledger", "3"], ["POST", "submit", null],
    ["GET", "credit", "2"], ["GET", "credit", "3"], ["GET", "ledger", "2"], ["GET", "ledger", "3"]]);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].status, 200);
  const beforeReuse = requests().length;
  const reused = await panel.applyNativeAdminCreditReward(plan, true);
  assert.equal(reused.kind, "invalid-input");
  assert.equal(requests().length, beforeReuse);

  const after = observe();
  assert.deepEqual(after.rows, [before.rows[0],
    { ...before.rows[1], extcredits1: 52, extcredits2: -9 }, { ...before.rows[2], extcredits1: 0, extcredits2: 0 }]);
  assert.deepEqual(after.notices, before.notices);
  assert.deepEqual(after.logs.slice(0, before.logs.length), before.logs);
  const newLogs = after.logs.slice(before.logs.length).sort((a, b) => a.uid - b.uid);
  assert.deepEqual(newLogs.map(row => [row.uid, row.relatedid]), [[2, 2], [3, 3]]);
  for (const [index, row] of newLogs.entries()) {
    assert.equal(row.operation, "RPR");
    assert.equal(row.field_uid, row.uid);
    assert.equal(row.field_dateline, row.dateline);
    assert.deepEqual(row.delta, [6, -4, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(row.after, Object.values(after.rows[index + 1]).slice(1));
  }

  const rejected = [];
  for (const count of [50, 51]) {
    state("fill-native-credit-reward-ledger", String(count));
    assert.equal(observe().logs.filter(row => row.uid === 2).length, count);
    const failure = await panel.prepareNativeAdminCreditReward(access, result.members, deltas);
    assert.equal(failure.kind, "invalid-response");
    assert.equal(posts().length, 1);
    rejected.push({ count, result: failure.kind });
  }
  return { schema, original, before, after, newLogs, duplicate: duplicate.kind, forged: forged.kind, declined: declined.kind, copied: copied.kind,
    stale: stale.kind, approved: result.kind, reused: reused.kind, rejected, rewardPosts: posts().length };
}
