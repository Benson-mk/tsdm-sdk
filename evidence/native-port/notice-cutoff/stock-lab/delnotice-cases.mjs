import assert from "node:assert/strict";

const deletePath = "/home.php?mod=misc&ac=ajax&op=delnotice&inajax=1&id=";
const policy = "native-quiet-required";
const success = /Operation successful/i;
const guestRefusal = /guests do not have permission|Enter personal space page/i;
const rowId = row => String(row.id);
const rowOfType = (snapshot, type) => snapshot.owner.rows.find(row => row.type === type);

function withoutRows(snapshot, ...removed) {
  return { ...snapshot, owner: { ...snapshot.owner, rows: snapshot.owner.rows.filter(row => !removed.includes(rowId(row))) } };
}

export async function exerciseDelete({ owner, other, guest, ackClient, fixture, lab, guardEnabled }) {
  const requests = [];
  const parity = [];
  const races = [];
  const failures = [];
  const observe = () => fixture("delete-observe");
  const seed = () => fixture("seed-notice-page", "overlap");
  async function remove(session, actor, id) {
    const path = `${deletePath}${id}`;
    const reply = await session.request(path);
    const result = {
      actor, method: "GET", path, status: reply.status,
      outcome: success.test(reply.body) ? "do_success" : guestRefusal.test(reply.body) ? "guest-refused" : "unexpected",
    };
    requests.push(result);
    return result;
  }
  function expectOutcome(response, outcome) {
    assert.equal(response.status, 200);
    assert.equal(response.outcome, outcome);
  }

  seed();
  const historyId = fixture("seed-delete-history").id;
  const original = observe();
  const ownId = rowId(rowOfType(original, "system"));
  const foreignId = rowId(original.other.rows[0]);
  const missingId = String(BigInt(historyId) + 1000n);
  assert.deepEqual(original.owner.prompts, { newprompt: 2, newpm: 7 });
  assert.equal(original.owner.rawMap, 'a:2:{s:4:"post";i:1;s:6:"system";i:1;}');
  assert.equal(original.owner.rows.find(row => rowId(row) === historyId).new, 0);
  assert.equal(rowOfType(original, "system").new, 1);
  for (const [name, session, actor, id, outcome] of [
    ["foreign-A-to-B", owner, "A", foreignId, "do_success"],
    ["foreign-B-to-A", other, "B", ownId, "do_success"],
    ["missing-ID", owner, "A", missingId, "do_success"],
    ["zero-ID", owner, "A", "0", "do_success"],
    ["negative-ID", owner, "A", "-1", "do_success"],
    ["guest", guest, "guest", ownId, "guest-refused"],
  ]) {
    expectOutcome(await remove(session, actor, id), outcome);
    assert.deepEqual(observe(), original, name);
    parity.push(name);
  }
  expectOutcome(await remove(owner, "A", historyId), "do_success");
  const afterRead = observe();
  assert.deepEqual(afterRead, withoutRows(original, historyId));
  parity.push("owned-read-history");
  expectOutcome(await remove(owner, "A", ownId), "do_success");
  const afterUnread = observe();
  assert.deepEqual(afterUnread, withoutRows(original, historyId, ownId));
  parity.push("owned-unread");
  expectOutcome(await remove(owner, "A", ownId), "do_success");
  assert.deepEqual(observe(), afterUnread);
  parity.push("repeated-ID");

  if (!guardEnabled) {
    seed();
    const before = observe();
    const target = rowId(rowOfType(before, "system"));
    const { response, snapshot } = await lab.whileMemberHeld(() => remove(owner, "A", target), observe);
    expectOutcome(response, "do_success");
    assert.deepEqual(snapshot, withoutRows(before, target));
    parity.push("disabled-gate-deletes-while-member-row-is-held");
  } else {
    for (const order of ["delete-first", "acknowledgment-first"]) {
      seed();
      const proof = await ackClient.pollUnreadNotices({ since: 0, coverage: "account", policy });
      assert.equal(proof.route, "native-quiet", `Unread poll stopped at ${proof.stop}`);
      assert.equal(proof.accountCoverage, "exhausted");
      assert.equal(proof.rows.length, 2);
      const { id } = fixture("place-notice-page-cutoff", String(proof.nextSince));
      const before = observe();
      assert.equal(rowOfType(before, "system").dateline, proof.nextSince);
      assert.ok(rowOfType(before, "post").dateline < proof.nextSince);
      const del = () => remove(owner, "A", id);
      const ack = () => ackClient.acknowledgeAllUnreadNotices(proof);
      const deleteFirst = order === "delete-first";
      const beforeDeadlocks = await lab.deadlocks();
      const { edges, results } = await lab.overlap(id, ...(deleteFirst ? [del, ack] : [ack, del]));
      const response = results[deleteFirst ? 0 : 1];
      const outcome = results[deleteFirst ? 1 : 0];
      const after = observe();
      const deadlocks = (await lab.deadlocks()) - beforeDeadlocks;
      const record = { order, cutoff: proof.nextSince, target: id, before, after, edges, deadlocks,
        deleteResponse: response, acknowledgment: outcome.kind };
      races.push(record);
      try {
        expectOutcome(response, "do_success");
        assert.equal(after.owner.rows.some(row => rowId(row) === id), false, "The requested notice must be absent");
        assert.deepEqual(after.other, before.other);
        assert.equal(after.owner.prompts.newpm, 7);
        assert.equal(deadlocks, 0, "The coordinated requests must not deadlock");
      } catch (failure) {
        failures.push(`${order}: ${failure.message}`);
      }
      const [noticeWait, nextWait] = edges;
      if (nextWait.blocker !== noticeWait.requester || nextWait.table !== "pre_common_member" || nextWait.index !== "PRIMARY" || nextWait.record !== "1") {
        failures.push(`${order}: second request waited on ${nextWait.table}.${nextWait.index} record ${nextWait.record} behind ${nextWait.blocker}, expected pre_common_member.PRIMARY record 1 behind ${noticeWait.requester}`);
      }
      const expected = withoutRows(before, id);
      if (deleteFirst) {
        expected.owner.rows = expected.owner.rows.map(row => ({ ...row, new: 0, from_num: 0 }));
        expected.owner.prompts = { newprompt: 0, newpm: 7 };
        expected.owner.rawMap = null;
      }
      try {
        assert.deepEqual(outcome, { kind: deleteFirst ? "cleared" : "newer-unread" });
        assert.deepEqual(after, expected);
      } catch (failure) {
        failures.push(`${order}: ${failure.message}`);
      }
    }
  }
  const { ids: [neighbor, target] } = fixture("seed-delete-bigint");
  const beforeBigint = observe();
  for (const id of [neighbor, target]) assert.ok(beforeBigint.owner.rows.some(row => rowId(row) === id));
  expectOutcome(await remove(owner, "A", target), "do_success");
  const afterBigint = observe();
  assert.deepEqual(afterBigint, withoutRows(beforeBigint, target));
  parity.push("exact-adjacent-bigint-ID");
  return { parity, requests, paritySnapshots: { original, afterRead, afterUnread, beforeBigint, afterBigint }, races, failures };
}
