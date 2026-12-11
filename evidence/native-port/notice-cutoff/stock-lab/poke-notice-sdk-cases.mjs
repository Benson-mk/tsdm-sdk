import assert from "node:assert/strict";
import { createNoticeClient } from "tsdm-sdk";

const list = "/home.php?mod=space&do=notice&view=interactive&type=poke";
const denied = { kind: "not-dispatched" };
const approve = { deliberate: true };

// Failures: the SDK selects an unobserved, ambiguous or different sender;
// submits a stale or unapproved form; repeats the POST; dispatches cleanup on
// an unqualified reply; loses the reply result on cleanup failure; or treats
// the server's cleanup acknowledgment as proof of deletion.
export async function exerciseNoticeOrigin({ origin, sessions, check, state, assertReply, readback, unexpectedRoute }) {
  state("enforce-ajax-validation");
  const cases = [];
  const observe = () => state("observe");
  const without = (snapshot, target) => ({ ...snapshot, notices: snapshot.notices.filter(row => row.id !== target) });

  function start(name, { large, input, alter = {}, beforeCleanup } = {}) {
    const { target } = state(large ? "seed-reply-large" : "seed-reply", "unread");
    const intent = { noticeId: target, iconId: "3", note: "Native SDK reply from notice", ...input };
    const trace = [], snapshots = {};
    cases.push({ name, target, trace, snapshots });
    const record = cases.at(-1);
    let continuity = "active";
    const changeSession = () => { continuity = "relogin"; };
    const client = createNoticeClient({ origin, session: () => ({ memberId: "1", continuity }), transport: {
      async request(url, options) {
        const address = new URL(url);
        const path = address.pathname + address.search;
        const q = address.searchParams;
        const view = path === list;
        const quiet = address.pathname === "/plugin.php" && q.get("id") === "forum_notice:unread";
        const reply = address.pathname === "/home.php" && q.get("mod") === "spacecp" &&
          q.get("ac") === "poke" && q.get("op") === "reply" && q.get("uid") === "2";
        const cleanup = path === `/home.php?mod=misc&ac=ajax&op=delnotice&inajax=1&id=${target}`;
        if (address.origin !== origin || (!view && !reply && !cleanup && !quiet) ||
            [...q.keys()].some(key => /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key))) {
          unexpectedRoute();
          throw Error("Unexpected route in the App-free notice-origin Poke Reply replay");
        }
        assert.equal(options.fresh, true);
        const post = options.method === "POST";
        const boundary = quiet ? "quiet" : view ? "discovery" : cleanup ? "cleanup" : post ? "reply" : "form";
        if (quiet) {
          assert.equal(options.method, "GET");
          assert.equal(options.effect, undefined);
        } else if (view || cleanup) {
          assert.equal(options.method, "GET");
          assert.equal(options.effect, true);
        } else if (post) {
          const fields = new URLSearchParams(options.body);
          assert.equal(fields.get("from"), "notice");
          assert.equal(fields.get("pokesubmit"), "true");
          assert.equal(fields.get("iconid"), intent.iconId);
          assert.equal(fields.get("note"), intent.note.trim());
          assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
        } else {
          assert.equal(q.get("from"), "notice");
          assert.equal(q.get("handlekey"), "a_p_r_2");
          assert.equal(options.effect, undefined);
        }
        if (!view && !quiet) assert.equal(options.headers?.["X-Requested-With"], "XMLHttpRequest");
        if (cleanup && beforeCleanup) {
          await beforeCleanup(target);
          snapshots.beforeCleanup = observe();
        }
        const entry = { boundary, method: options.method, path };
        trace.push(entry);
        const response = await sessions.get("1").request(url, options);
        entry.status = response.status;
        if (boundary !== "form" && !quiet) snapshots[boundary] = observe();
        const original = { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none" };
        if (boundary === "cleanup") record.stockCleanupMessage = original.body;
        return alter[boundary]?.(original, changeSession) ?? original;
      },
    } });
    const open = () => client.openNativeNoticePage(client.prepareNativeNoticePage(origin + list));
    const prepare = (page, input = intent) => client.prepareNativePokeReply(page, input);
    const submit = (form, options = approve) => client.submitNativePokeReply(form, options);
    return { client, target, intent, trace, snapshots, record, changeSession, open, prepare, submit };
  }
  async function ready(x) {
    const page = await x.open();
    assert.equal(page.kind, "notices");
    const form = await x.prepare(page);
    assert.equal(form.kind, "prepared");
    return form;
  }

  await check("Public notice Reply sends one POST and cleans up the exact above-safe-integer ID", async () => {
    const x = start("exact and one-shot", { large: true });
    const page = await x.open();
    assert.equal(page.kind, "notices");
    assert.equal(page.readEffect, "possible");
    assert.equal(typeof x.client.prepareNativePokeReply, "function", "The notice SDK must prepare the reply from its issued page");
    assert.equal(x.target, "9007199254740993");
    assert.equal(page.entries.find(row => row.id === x.target).pokeReply?.memberId, "2");
    assert.ok(page.entries.some(row => row.id === "9007199254740992"));
    assert.deepEqual(await x.prepare({ ...page }), denied);
    assert.deepEqual(await x.prepare(page, { ...x.intent, noticeId: "9007199254740994" }), denied);
    const [form, duplicate] = await Promise.all([x.prepare(page), x.prepare(page)]);
    assert.equal(form.kind, "prepared");
    assert.equal(duplicate.kind, "prepared");
    assert.equal(form.noticeId, x.target);
    assert.equal(form.memberId, "2");
    assert.equal(form.iconId, "3");
    assert.equal(form.note, x.intent.note);
    assert.deepEqual(await x.submit(form, { deliberate: false }), denied);
    assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form", "form"]);
    const [reply, competing] = await Promise.all([x.submit(form), x.submit(duplicate)]);
    assert.deepEqual(reply, { kind: "confirmed", cleanup: "acknowledged" });
    assert.deepEqual(competing, denied);
    assert.deepEqual(await x.submit(form), denied);
    assert.deepEqual(await x.submit(duplicate), denied);
    assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form", "form", "reply", "cleanup"]);
    assertReply(x.snapshots.discovery, x.snapshots.reply, x.intent.note);
    assert.deepEqual(x.snapshots.cleanup, without(x.snapshots.reply, x.target));
    await readback(x.snapshots.cleanup);
    x.record.outcome = reply;
  });

  const replace = (old, value) => response => ({ ...response, body: response.body.replace(old, value) });
  for (const [name, alter, input, boundaries] of [
    ["foreign link", { discovery: replace('id="a_p_r_2"', 'id="a_p_r_9"') }, null, ["discovery"]],
    ["ambiguous link", { discovery: replace(/(<a\b[^>]*\bid="a_p_r_2"[^>]*>[\s\S]*?<\/a>)/, "$1$1") }, null, ["discovery"]],
    ["duplicate route field", { discovery: replace(/(op=reply(?:&amp;|&)uid=2)/, "$1&amp;uid=2") }, null, ["discovery"]],
    ["oversized cleanup ID", { discovery: replace(/(id="pokeQuery_2"\s+notice=")[1-9]\d*/, (_match, prefix) => prefix + "9223372036854775808") }, { noticeId: "9223372036854775808" }, ["discovery"]],
    ["guest form", { form: replace("<![CDATA[", "<![CDATA[<script>var discuz_uid = '0';</script>") }, null, ["discovery", "form"]],
    ["wrong viewer form", { form: replace("<![CDATA[", "<![CDATA[<script>var discuz_uid = '2';</script>") }, null, ["discovery", "form"]],
    ["duplicate token", { form: replace(/(<input[^>]*name="formhash"[^>]*>)/, "$1$1") }, null, ["discovery", "form"]],
    ["wrong sender form", { form: replace('id="pokeform_2"', 'id="pokeform_9"') }, null, ["discovery", "form"]],
    ["redirected form", { form: response => ({ ...response, redirect: "opaque" }) }, null, ["discovery", "form"]],
    ["unoffered icon", {}, { iconId: "999" }, ["discovery", "form"]],
  ]) {
    await check(`Notice Reply suppresses POST for ${name}`, async () => {
      const x = start(name, { alter });
      const page = await x.open();
      assert.equal(page.kind, "notices");
      const result = await x.prepare(page, { ...x.intent, ...input });
      assert.equal(result.kind, "not-dispatched");
      assert.deepEqual(x.trace.map(entry => entry.boundary), boundaries);
      assert.deepEqual(observe(), x.snapshots.discovery);
    });
  }
  for (const reason of ["disabled greetings", "permission", "new user prerequisite", "recipient blacklist", "locked actor", "missing recipient"]) {
    await check(`Stock forum stops the prepared notice reply for ${reason}`, async () => {
      const x = start(reason);
      const form = await ready(x);
      state("toggle-poke-eligibility", reason, "1");
      try {
        const result = await x.submit(form);
        assert.deepEqual(result, { kind: "uncertain" });
        assert.deepEqual(await x.submit(form), denied);
        assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form", "reply"]);
        x.record.outcome = result;
      } finally {
        state("toggle-poke-eligibility", reason, "0");
      }
      assert.deepEqual(observe(), x.snapshots.discovery);
    });
  }
  await check("Notice Reply accepts the offered zero icon and empty note on a historical row", async () => {
    const x = start("historical and empty", { input: { iconId: "0", note: "" } });
    state("remove-pending-reply");
    const result = await x.submit(await ready(x));
    assert.deepEqual(result, { kind: "confirmed", cleanup: "acknowledged" });
    const { discovery, reply, cleanup } = x.snapshots;
    assert.ok(!discovery.pending.some(row => row.uid === 1 && row.fromuid === 2));
    assert.ok(discovery.notices.some(row => row.uid === 1 && row.type === "comment" && row.new === 1));
    assert.equal(reply.prompts.find(row => row.uid === 1).newprompt, Math.max(0, discovery.prompts.find(row => row.uid === 1).newprompt - 1));
    const sent = reply.pending.find(row => row.uid === 2 && row.fromuid === 1);
    assert.deepEqual([sent.iconid, sent.note], [0, ""]);
    assert.deepEqual([reply.archive.at(-1).iconid, reply.archive.at(-1).note], [0, ""]);
    assert.deepEqual(cleanup, without(reply, x.target));
    await readback(cleanup);
    x.record.outcome = result;
  });
  await check("Receipt keeps a filtered outbound notice and a truncated multibyte note distinct", async () => {
    const x = start("filter and note", { input: { note: "回".repeat(16) } });
    state("filter-outbound-poke", "1");
    try {
      const result = await x.submit(await ready(x));
      assert.deepEqual(result, { kind: "confirmed", cleanup: "acknowledged" });
      const { discovery, reply, cleanup } = x.snapshots;
      assert.deepEqual(reply.notices, discovery.notices);
      assert.deepEqual(reply.maps, discovery.maps);
      assert.deepEqual(reply.prompts.filter(row => row.uid !== 1), discovery.prompts.filter(row => row.uid !== 1));
      const stored = "回".repeat(15);
      assert.equal(reply.pending.find(row => row.uid === 2 && row.fromuid === 1).note, stored);
      assert.equal(reply.archive.at(-1).note, stored);
      assert.deepEqual(cleanup, without(reply, x.target));
      await readback(cleanup);
      x.record.outcome = result;
    } finally {
      state("filter-outbound-poke", "0");
    }
  });
  await check("Same-member relogin invalidates prepared notice Reply", async () => {
    const x = start("same-member relogin");
    const form = await ready(x);
    x.changeSession();
    assert.deepEqual(await x.submit(form), denied);
    assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form"]);
    assert.deepEqual(observe(), x.snapshots.discovery);
  });
  for (const [name, reply] of [
    ["wrong receipt handle", replaceAllInResponse("a_p_r_2", "a_p_r_9")],
    ["wrong receipt sender", replace("'uid':'2'", "'uid':'9'")],
    ["wrong receipt origin", replace("'from':'notice'", "'from':''")],
    ["callback definition only", response => ({ ...response, body: '<root><![CDATA[<script type="text/javascript">function succeedhandle_a_p_r_2() {}</script>]]></root>' })],
    ["reply response lost", () => { throw Error("Fixture lost the reply receipt"); }],
    ["session changes after reply", (response, changeSession) => { changeSession(); return response; }],
  ]) {
    await check(`Notice Reply suppresses cleanup for ${name}`, async () => {
      const x = start(name, { alter: { reply } });
      const form = await ready(x);
      const result = await x.submit(form);
      assert.deepEqual(result, { kind: "uncertain" });
      assert.deepEqual(await x.submit(form), denied);
      assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form", "reply"]);
      assertReply(x.snapshots.discovery, x.snapshots.reply, x.intent.note);
      assert.deepEqual(observe(), x.snapshots.reply);
      x.record.outcome = result;
    });
  }
  await check("Notice Reply holds its client effect gate through cleanup", async () => {
    const entered = Promise.withResolvers();
    const proceed = Promise.withResolvers();
    const x = start("overlapping notice effects", { async beforeCleanup() {
      entered.resolve();
      await proceed.promise;
    } });
    const form = await ready(x);
    const proof = await x.client.pollUnreadNotices({ since: 0, coverage: "account", policy: "native-quiet-required" });
    assert.equal(proof.accountCoverage, "exhausted");
    const reply = x.submit(form);
    try {
      await Promise.race([entered.promise, reply.then(() => { throw Error("Reply completed before entering cleanup"); })]);
      assert.deepEqual(await x.open(), denied);
      assert.deepEqual(await x.client.acknowledgeAllUnreadNotices(proof), denied);
      assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form", "quiet", "reply"]);
    } finally {
      proceed.resolve();
    }
    const result = await reply;
    assert.deepEqual(result, { kind: "confirmed", cleanup: "acknowledged" });
    assert.deepEqual(x.snapshots.cleanup, without(x.snapshots.reply, x.target));
    await readback(x.snapshots.cleanup);
    x.record.outcome = result;
  });
  await check("Notice Reply leaves cleanup undispatched after a stock badge failure", async () => {
    const x = start("badge failure after reply dispatch");
    const form = await ready(x);
    state("fail-reply-badge");
    try {
      const result = await x.submit(form);
      assert.deepEqual(result, { kind: "uncertain" });
      assert.deepEqual(x.trace.map(entry => entry.boundary), ["discovery", "form", "reply"]);
      assert.equal(x.trace.at(-1).status, 503);
      assert.equal(x.snapshots.reply.archive.length, x.snapshots.discovery.archive.length + 1);
      assert.equal(x.snapshots.reply.pending.find(row => row.uid === 2 && row.fromuid === 1).note, x.intent.note);
      assert.deepEqual(x.snapshots.reply.notices, x.snapshots.discovery.notices);
      assert.deepEqual(x.snapshots.reply.prompts, x.snapshots.discovery.prompts);
      assert.deepEqual(x.snapshots.reply.maps, x.snapshots.discovery.maps);
      assert.deepEqual(await x.submit(form), denied);
      x.record.outcome = result;
    } finally {
      state("restore-reply-badge");
    }
  });
  await check("Notice Reply uses the same grouped ID when it refreshes before submission", async () => {
    const x = start("same ID refreshed before POST");
    const form = await ready(x);
    state("refresh-selected-poke", x.target);
    const refreshed = observe();
    assert.equal(refreshed.notices.find(row => row.id === x.target).new, 1);
    const result = await x.submit(form);
    assert.deepEqual(result, { kind: "confirmed", cleanup: "acknowledged" });
    assertReply(refreshed, x.snapshots.reply, x.intent.note);
    assert.deepEqual(x.snapshots.cleanup, without(x.snapshots.reply, x.target));
    await readback(x.snapshots.cleanup);
    x.record.outcome = result;
  });
  await check("Lost cleanup receipt preserves the confirmed reply", async () => {
    const x = start("cleanup response lost", { alter: { cleanup() { throw Error("Fixture lost the cleanup receipt"); } } });
    const form = await ready(x);
    const result = await x.submit(form);
    assert.deepEqual(result, { kind: "confirmed", cleanup: "uncertain" });
    assert.deepEqual(await x.submit(form), denied);
    assert.deepEqual(x.snapshots.cleanup, without(x.snapshots.reply, x.target));
    await readback(x.snapshots.cleanup);
    x.record.outcome = result;
  });
  for (const [name, operation] of [["prior deletion", "remove-selected-poke"], ["same ID refreshed", "refresh-selected-poke"]]) {
    await check(`Exact notice cleanup preserves stock behavior after ${name}`, async () => {
      const x = start(name, { beforeCleanup: target => state(operation, target) });
      const result = await x.submit(await ready(x));
      assert.deepEqual(result, { kind: "confirmed", cleanup: "acknowledged" });
      const row = x.snapshots.beforeCleanup.notices.find(row => row.id === x.target);
      assert.equal(row?.new, name === "same ID refreshed" ? 1 : undefined);
      assert.deepEqual(x.snapshots.cleanup, without(x.snapshots.beforeCleanup, x.target));
      await readback(x.snapshots.cleanup);
      x.record.outcome = result;
    });
  }
  return cases;
}

function replaceAllInResponse(old, value) {
  return response => ({ ...response, body: response.body.replaceAll(old, value) });
}
