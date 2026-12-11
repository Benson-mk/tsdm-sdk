import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

import { exerciseNoticeOrigin } from "./poke-notice-sdk-cases.mjs";

const inbox = "/home.php?mod=spacecp&ac=poke";
const policy = "native-quiet-required";
const pending = (snapshot, uid, sender) => snapshot.pending.find(row => row.uid === uid && row.fromuid === sender);
const notice = (snapshot, uid, author) => snapshot.notices.find(row => row.uid === uid && row.type === "poke" && row.authorid === author);
const total = (snapshot, uid) => snapshot.prompts.find(row => row.uid === uid).newprompt;
const map = (snapshot, uid) => snapshot.maps.find(row => row.uid === uid)?.data ?? null;

const markRead = view => ({ ...view,
  notices: view.notices.map(row => row.uid === 1 && row.new ? { ...row, new: 0, from_num: 0 } : row),
  prompts: view.prompts.map(row => row.uid === 1 ? { ...row, newprompt: 0 } : row),
  maps: view.maps.filter(row => row.uid !== 1),
});

// Failures: the pending item disappears before its badge transaction commits,
// Reply bypasses the recipient lock, a cleared badge underflows, or the guard
// changes the outbound greeting, archive, grouped notice or callback scope.
export async function exercisePokeReply({ origin, sessions, checkHeader, lab, noticeClient, guardEnabled, state }) {
  const checks = [], failures = [], requests = [], browserReads = [], parity = [], races = [];
  let rollback, callback;
  let appAttempts = 0;
  const observe = () => state("observe");
  const acker = noticeClient("1");
  const sdk = new Map([...sessions].map(([uid, jar]) => [uid, createSpaceClient({
    origin, mode: "native", session: () => `stock-poke-reply-${uid}`, transport: {
      async request(url, options) {
        const target = new URL(url);
        if (target.origin !== origin || target.pathname !== "/home.php" || target.searchParams.get("ac") !== "poke" ||
            [...target.searchParams.keys()].some(key => /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key))) {
          appAttempts++;
          throw Error("Unexpected route in the App-free Poke Reply replay");
        }
        assert.equal(options.fresh, true);
        if (options.method === "POST") {
          assert.equal(options.effect, true);
          assert.equal(uid, "1");
          assert.equal(target.searchParams.get("op"), "reply");
          assert.equal(target.searchParams.get("uid"), "2");
          const fields = new URLSearchParams(options.body);
          assert.equal(fields.get("pokesubmit"), "true");
          assert.equal(fields.get("iconid"), "3");
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
        }
        const response = await jar.request(url, options);
        requests.push({ member: uid, method: options.method, path: target.pathname + target.search, status: response.status });
        return { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none" };
      },
    },
  })]));
  const actor = sdk.get("1");
  const submit = form => actor.submit(form, { deliberate: true });
  const ack = proof => acker.acknowledgeAllUnreadNotices(proof);
  async function prepare(note) {
    const command = { action: "reply-greeting", memberId: "2", iconId: "3", note };
    const form = await actor.prepare({ accountId: "1", command, source: null });
    assert.equal(form.kind, "prepared", JSON.stringify(form));
    assert.equal(form.targetId, "2");
    assert.equal((await actor.submit(form, { deliberate: false })).kind, "invalid");
    return form;
  }
  async function poll(viewer = acker) {
    const proof = await viewer.pollUnreadNotices({ since: 0, coverage: "account", policy });
    assert.equal(proof.route, "native-quiet");
    assert.equal(proof.accountCoverage, "exhausted");
    return proof;
  }
  async function readback(view) {
    for (const [uid, client] of sdk) {
      const page = await client.read(origin + inbox);
      assert.equal(page.kind, "page");
      assert.equal(page.view, "greetings");
      assert.equal(page.owner?.id, uid);
      const expectedPending = view.pending.filter(row => String(row.uid) === uid);
      assert.deepEqual(page.entries.map(row => row.id).sort(), expectedPending.map(row => String(row.fromuid)).sort());
      for (const row of expectedPending) {
        const stored = page.entries.find(entry => entry.id === String(row.fromuid));
        assert.ok(stored.text?.includes(row.note));
      }
      const unread = await poll(uid === "1" ? acker : noticeClient(uid));
      const expectedNotices = view.notices.filter(row => String(row.uid) === uid && row.new === 1).map(row => row.id).sort();
      assert.equal(unread.forumUnreadCount, expectedNotices.length);
      assert.deepEqual(unread.rows.map(row => row.id).sort(), expectedNotices);
      await checkHeader(sessions.get(uid), total(view, Number(uid)));
    }
  }
  async function check(name, run) {
    try {
      await run();
      checks.push(name);
    } catch (error) {
      failures.push({ name, message: error.message });
    }
  }
  const posts = () => requests.filter(row => row.method === "POST");
  const confirm = result => {
    assert.equal(result.kind, "confirmed");
    assert.equal(result.action, "reply-greeting");
  };

  function assertOutgoing(before, after, label, retainedInbound) {
    const sent = pending(after, 2, 1);
    assert.ok(sent);
    assert.deepEqual(sent, { uid: 2, fromuid: 1, fromusername: "labfounder", note: label, dateline: sent.dateline, iconid: 3 });
    assert.deepEqual(after.pending, before.pending.flatMap(row => row.uid === 2 && row.fromuid === 1 ? [sent]
      : !retainedInbound && row.uid === 1 && row.fromuid === 2 ? [] : [row]));
    assert.deepEqual(after.archive.slice(0, -1), before.archive);
    assert.equal(after.archive.length, before.archive.length + 1);
    const archive = after.archive.at(-1);
    assert.deepEqual(archive, { pid: archive.pid, pokeuid: 3, uid: 2, fromuid: 1, note: label, dateline: sent.dateline, iconid: 3 });
  }
  function assertReply(before, after, label) {
    assertOutgoing(before, after, label, false);
    const previous = notice(before, 2, 1);
    const outbound = notice(after, 2, 1);
    assert.ok(outbound?.note.includes(label));
    assert.equal(outbound.dateline, pending(after, 2, 1).dateline);
    const { note, dateline, ...effect } = outbound;
    assert.deepEqual(effect, { id: previous?.id ?? outbound.id, uid: 2, type: "poke", new: 1, authorid: 1,
      author: "labfounder", from_id: 1, from_idtype: "pokequery", from_num: (previous?.from_num ?? 0) + 1, category: 2 });
    assert.deepEqual(after.notices.filter(row => row.id !== outbound.id), before.notices.filter(row => row.id !== previous?.id));
    const increment = Number(previous?.new !== 1);
    assert.deepEqual(after.prompts, before.prompts.map(value => ({ ...value,
      newprompt: value.uid === 1 ? Math.max(0, value.newprompt - 1) : value.newprompt + (value.uid === 2 ? increment : 0),
    })));
    assert.deepEqual(after.maps, before.maps.map(value => value.uid === 2
      ? { ...value, data: `a:1:{s:4:"poke";i:${total(before, 2) + increment};}` } : value));
    assert.equal(map(after, 1), map(before, 1));
  }

  state("enable-pm");
  for (const existing of ["missing", "unread", "read"]) {
    await check(`Reply preserves ${existing} outbound notice behavior`, async () => {
      state("seed-reply", existing);
      const before = observe();
      const label = `Reply to ${existing}`;
      const form = await prepare(label);
      assert.deepEqual(observe(), before);
      const postCount = posts().length;
      confirm(await submit(form));
      assert.equal((await submit(form)).kind, "stale");
      assert.equal(posts().length, postCount + 1);
      const after = observe();
      assertReply(before, after, label);
      await readback(after);
      parity.push({ existing, before, after });
    });
  }

  const failureCheck = guardEnabled ? "Badge failure rolls back the inbound pending removal"
    : "Gate off commits the inbound pending removal before a badge failure";
  await check(failureCheck, async () => {
    state("seed-reply", "unread");
    const label = "Reply with badge fault";
    const form = await prepare(label);
    const before = observe();
    await checkHeader(sessions.get("1"), 3);
    state("fail-reply-badge");
    try {
      const postCount = posts().length;
      assert.deepEqual(await submit(form), { kind: "uncertain" });
      assert.equal(posts().length, postCount + 1);
      assert.equal(posts().at(-1).status, 503);
      assert.equal((await submit(form)).kind, "stale");
      const after = observe();
      rollback = { before, after };
      assertOutgoing(before, after, label, guardEnabled);
      assert.deepEqual(after.notices, before.notices);
      assert.deepEqual(after.prompts, before.prompts);
      assert.deepEqual(after.maps, before.maps);
      await readback(after);
    } finally {
      state("restore-reply-badge");
    }
  });

  if (!guardEnabled) {
    await check("Gate off issues no signed authority", async () => {
      assert.deepEqual(await ack(await poll()), { kind: "not-dispatched" });
    });
  } else {
    for (const [order, replyFirst, exact] of [["Reply first at cutoff", true, true],
      ["Acknowledgment first at cutoff", false, true], ["Acknowledgment clears older history before Reply", false, false]]) {
      await check(order, async () => {
        const { target } = state("seed-reply", "unread");
        assert.match(target, /^[1-9]\d*$/);
        const label = "Reply at the boundary";
        const form = await prepare(label);
        const proof = await poll();
        assert.equal(proof.rows.length, 3);
        if (exact) state("at-cutoff", target, String(proof.nextSince));
        const before = observe();
        assert.equal(notice(before, 1, 2).dateline === proof.nextSince, exact);
        await checkHeader(sessions.get("1"), 3);
        await checkHeader(sessions.get("2"), 2);
        const initialDeadlocks = await lab.deadlocks();
        const holdTable = replyFirst ? "pre_home_poke" : "pre_home_notification";
        const row = replyFirst ? "uid = 1 AND fromuid = 2" : `id = ${target}`;
        const overlap = await lab.withHeldRecord(`SELECT CONNECTION_ID() FROM ${holdTable} WHERE ${row} FOR UPDATE`, async ({ holderId, launch, release }) => {
          const reply = () => submit(form);
          const acknowledge = () => ack(proof);
          const first = launch(replyFirst ? reply : acknowledge);
          const firstEdge = await lab.waitForEdge(edge => edge.blocker === holderId && edge.table === holdTable);
          const second = launch(replyFirst ? acknowledge : reply);
          const watcher = new AbortController();
          let secondObserved;
          try {
            secondObserved = await Promise.race([
              lab.waitForEdge(edge => edge.requester !== firstEdge.requester && (edge.blocker === firstEdge.requester || edge.blocker === holderId), watcher.signal)
                .then(edge => ({ edge })),
              second.then(early => ({ early })),
            ]);
          } finally {
            watcher.abort();
          }
          const held = observe();
          await release();
          const [a, b] = await Promise.all([first, second]);
          return { firstEdge, secondObserved, held, reply: replyFirst ? a : b, acknowledgment: replyFirst ? b : a };
        });
        const after = observe();
        const deadlocks = (await lab.deadlocks()) - initialDeadlocks;
        races.push({ order, cutoff: proof.nextSince, target, before, after, deadlocks, ...overlap });
        const edge = overlap.secondObserved.edge;
        assert.ok(edge, "The second native operation must wait on the recipient member lock");
        assert.equal(edge.blocker, overlap.firstEdge.requester);
        assert.deepEqual([edge.table, edge.index, edge.record], ["pre_common_member", "PRIMARY", "1"]);
        assert.equal(deadlocks, 0);
        assertOutgoing(before, overlap.held, label, true);
        assert.deepEqual(overlap.held.notices, before.notices);
        assert.deepEqual(overlap.held.prompts, before.prompts);
        assert.deepEqual(overlap.held.maps, before.maps);
        assert.deepEqual(overlap.acknowledgment, { kind: exact ? "newer-unread" : "cleared" });
        confirm(overlap.reply);
        assertReply(exact ? before : markRead(before), after, label);
        await readback(after);
      });
    }
  }

  await check("Notice-origin Reply keeps the exact callback a separate write", async () => {
    const { target } = state("seed-reply", "unread");
    const jar = sessions.get("1");
    const listPath = "/home.php?mod=space&do=notice&view=interactive&type=poke";
    async function browser(path, options = {}) {
      const address = new URL(path, origin);
      assert.equal(address.origin, origin);
      const result = await jar.request(address.href, options);
      browserReads.push({ method: options.method ?? "GET", path: address.pathname + address.search, status: result.status });
      assert.equal(result.status, 200);
      return result.body;
    }
    const page = await browser(listPath);
    const row = page.match(/<dl\b[^>]*\bid="pokeQuery_2"[^>]*>[\s\S]*?<\/dl>/)?.[0];
    assert.ok(row);
    assert.equal(row.match(/\bnotice="(\d+)"/)?.[1], target);
    const anchor = row.match(/<a\b[^>]*href="([^"]+)"[^>]*\bid="(a_p_r_2)"[^>]*>/);
    assert.ok(anchor);
    const address = new URL(anchor[1].replaceAll("&amp;", "&"), origin);
    assert.deepEqual([...address.searchParams], [["mod", "spacecp"], ["ac", "poke"], ["op", "reply"], ["uid", "2"], ["from", "notice"]]);
    for (const [key, value] of [["inajax", "1"], ["infloat", "yes"], ["handlekey", anchor[2]]]) address.searchParams.set(key, value);
    const form = await browser(address.href);
    assert.match(form, /deleteQueryNotice\(values\['uid'\], 'pokeQuery'\)/);
    const action = new URL(form.match(/<form\b[^>]*id="pokeform_2"[^>]*action="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&"), origin);
    for (const [key, value] of [["mod", "spacecp"], ["ac", "poke"], ["op", "reply"], ["uid", "2"]]) assert.equal(action.searchParams.get(key), value);
    const hash = form.match(/name="formhash" value="([a-f0-9]{8})"/)?.[1];
    assert.ok(hash);
    action.searchParams.set("inajax", "1");
    action.searchParams.set("infloat", "yes");
    const before = observe();
    assert.equal(notice(before, 1, 2).new, 0);
    const label = "Reply from notice";
    const body = await browser(action.href, { method: "POST", body: new URLSearchParams({ formhash: hash,
      handlekey: anchor[2], from: "notice", pokesubmit: "true", iconid: "3", note: label }).toString() });
    assert.match(body, /'from'\s*:\s*'notice'/);
    const afterReply = observe();
    assertReply(before, afterReply, label);
    assert.equal(notice(afterReply, 1, 2).id, target);
    const pattern = page.match(/x\.get\('(home\.php\?mod=misc&ac=ajax&op=delnotice&inajax=1&id=)'\+id/);
    assert.ok(pattern);
    const cleanupReceipt = await browser(`/${pattern[1]}${target}`);
    assert.match(cleanupReceipt, /Operation successful/i);
    const afterCleanup = observe();
    assert.deepEqual(afterCleanup, { ...afterReply, notices: afterReply.notices.filter(entry => entry.id !== target) });
    callback = { target, before, afterReply, afterCleanup, cleanupReceipt };
  });
  const sdkNoticeOrigin = process.env.TSDM_NATIVE_POKE_NOTICE_ORIGIN === "1"
    ? await exerciseNoticeOrigin({ origin, sessions, check, state, assertReply, readback,
        unexpectedRoute() { appAttempts++; } }) : undefined;
  return { checks, failures, appAttempts, requests, browserReads, parity, races, rollback, callback, sdkNoticeOrigin };
}
