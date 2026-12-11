import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

const inbox = "/home.php?mod=spacecp&ac=poke";
const greeting = (action, memberId, note) => ({ action, memberId, iconId: "3", note });

export async function exerciseSpaceGreetings({ origin, sessions, fixture }) {
  const trace = [];
  const observations = [];
  const failures = [];
  const authenticResponses = [];
  const archive = [];
  let appRequests = 0;
  let fault = null;

  const client = (session) => createSpaceClient({
    origin, mode: "native", session: () => "stock-greetings-session",
    transport: {
      async request(url, options) {
        const target = new URL(url);
        if (target.pathname === "/plugin.php" || ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key))) {
          appRequests++;
          throw Error("Unexpected App request");
        }
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/home.php");
        assert.equal(target.searchParams.get("ac"), "poke");
        assert.equal(options.fresh, true);
        const method = options.method;
        if (method === "POST") assert.equal(options.effect, true);
        else assert.notEqual(options.effect, true);
        const fields = new URLSearchParams(options.body);
        const call = {
          method, op: target.searchParams.get("op"), uid: target.searchParams.get("uid"),
          handle: fields.get("handlekey") ?? target.searchParams.get("handlekey"),
          fields: [...fields.keys()].sort(),
        };
        trace.push(call);
        const response = await session.request(url, options);
        let body = response.body;
        if (method === "GET" && call.op) {
          const form = body.match(/<form\b[^>]*\bid="(?:pokeform|friendform)_\d+"[^>]*>[\s\S]*?<\/form>/i)?.[0];
          Object.assign(call, {
            formId: form?.match(/\bid="([^"]+)"/)?.[1] ?? null,
            actionUid: form?.match(/\baction="[^"]*\buid=(\d+)"/)?.[1] ?? null,
          });
          if (form) {
            const input = form.match(/<input\b[^>]*\bname="formhash"[^>]*\bvalue="([^"]+)"/i);
            call.formHashMatchesPost = null;
            if (input) call.token = input[1];
          }
        }
        if (method === "POST") {
          const priorForm = trace.slice(0, -1).reverse().find(item => item.method === "GET" && item.op === call.op && item.actionUid === call.uid);
          if (priorForm) priorForm.formHashMatchesPost = Boolean(priorForm.token && priorForm.token === fields.get("formhash"));
          const callbacks = [...body.matchAll(/<script\b[^>]*>([^<]*(?:succeed|error)handle_[^<]*)<\/script>/g)].map(([, script]) => script);
          authenticResponses.push({ op: call.op, uid: call.uid, handle: call.handle, status: response.status, contentType: response.headers["content-type"] ?? "", callbacks });
        }
        if (fault?.method === method && fault.op === call.op) {
          const changed = fault.change(body);
          assert.notEqual(changed, body, "The wire fault must change the stock response");
          body = changed;
          fault = null;
        }
        return {
          status: response.status, url, body,
          contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none",
        };
      },
    },
  });
  const sdk = Object.fromEntries(Object.entries(sessions).map(([uid, session]) => [uid, client(session)]));
  const query = `${origin}${inbox}`;
  const state = () => fixture("observe");

  async function check(name, run) {
    try {
      await run();
      observations.push(name);
    } catch (error) {
      failures.push({ name, error: error.message });
    }
  }
  async function pending(expected) {
    assert.deepEqual(state(), { pending: expected, archive });
    for (const [uid, session] of Object.entries(sessions)) {
      const entries = expected.filter(row => row[0] === uid);
      const page = await session.request(inbox);
      assert.equal(page.status, 200);
      assert.match(page.body, /id="a_poke"/);
      assert.deepEqual([...page.body.matchAll(/<dl id="poke_(\d+)"/g)].map(match => match[1]).sort(), entries.map(row => row[1]));
      for (const [, sender, note] of entries) {
        assert.match(page.body, new RegExp(`id="a_p_r_${sender}"`));
        assert.match(page.body, new RegExp(`id="a_p_i_${sender}"`));
        assert.ok(page.body.includes(note));
      }
      await check(`SDK pending list ${uid} after archive count ${archive.length} with ${entries.length} pending`, async () => {
        const independent = await sdk[uid].read(query);
        assert.equal(independent.kind, "page");
        assert.equal(independent.view, "greetings");
        assert.equal(independent.owner?.id, uid);
        assert.deepEqual(independent.entries.map(row => row.id).sort(), entries.map(row => row[1]));
        for (const [, sender, note] of entries) assert.ok(independent.entries.find(row => row.id === sender)?.text?.includes(note));
      });
    }
  }
  async function effect(name, accountId, command, expectedRows, added, expectedReceipt = "confirmed") {
    const ignore = command.action.startsWith("ignore-");
    const preparedStart = trace.length;
    const handoff = await sdk[accountId].prepare({ accountId, source: ignore ? query : null, command });
    assert.equal(handoff.kind, "prepared", `${name}: ${JSON.stringify(handoff)}`);
    assert.equal(handoff.targetId, command.memberId ?? null);
    const submittedAt = trace.length;
    assert.ok(trace.slice(preparedStart).every(call => call.method === "GET"));
    assert.equal((await sdk[accountId].submit(handoff, { deliberate: false })).kind, "invalid");
    assert.equal(trace.length, submittedAt);
    const receipt = await sdk[accountId].submit(handoff, { deliberate: true });
    assert.equal((await sdk[accountId].submit(handoff, { deliberate: true })).kind, "stale");
    assert.equal(trace.length, submittedAt + 1);
    const posted = trace[submittedAt];
    const op = ignore ? "ignore" : command.action === "reply-greeting" ? "reply" : "send";
    const formId = `${ignore ? "friendform" : "pokeform"}_${command.memberId ?? "0"}`;
    await check(`${name} uses the stock form for the exact target`, () => {
      const forms = trace.slice(preparedStart, submittedAt).filter(call => call.method === "GET" && call.op === op);
      assert.equal(forms.length, 1);
      assert.equal(forms[0].formId, formId);
      assert.equal(forms[0].actionUid, command.memberId ?? "0");
      assert.equal(posted.uid, forms[0].actionUid);
      assert.equal(forms[0].formHashMatchesPost, true);
      assert.ok(posted.fields.includes(ignore ? "ignoresubmit" : "pokesubmit"));
    });
    await check(`${name} receipt is ${expectedReceipt}`, () => {
      assert.equal(receipt.kind, expectedReceipt, JSON.stringify(receipt));
      if (expectedReceipt === "confirmed") assert.equal(receipt.action, command.action);
    });
    if (added) archive.push(added);
    await pending(expectedRows);
  }

  const first = ["2", "1", "Stock hello", "3"];
  const replied = ["1", "2", "Stock reply", "3"];
  const fromThird = ["1", "3", "Third says hello", "3"];
  const remote = ["2", "3", "Other inbox control", "3"];
  const replenished = ["1", "2", "Another greeting", "3"];
  await effect("send", "1", greeting("send-greeting", "2", first[2]), [first], first);
  await effect("reply", "2", greeting("reply-greeting", "1", replied[2]), [replied], replied);
  await effect("second sender", "3", greeting("send-greeting", "1", fromThird[2]), [replied, fromThird], fromThird);
  await effect("remote inbox", "3", greeting("send-greeting", "2", remote[2]), [replied, fromThird, remote], remote);

  await check("a mismatched ignore form cannot authorize a POST", async () => {
    const before = state();
    fault = { method: "GET", op: "ignore", change: body => body.replace(/(\baction="[^"\n]*\buid=)2"/, (_, prefix) => `${prefix}3"`) };
    try {
      const result = await sdk["1"].prepare({ accountId: "1", source: query, command: { action: "ignore-greeting", memberId: "2" } });
      assert.equal(fault, null, "The SDK must inspect the offered ignore form");
      assert.equal(result.kind, "incomplete");
      assert.deepEqual(state(), before);
    } finally { fault = null; }
  });
  await effect("ignore one", "1", { action: "ignore-greeting", memberId: "2" }, [fromThird, remote]);
  await effect("replenish for ignore all", "2", greeting("send-greeting", "1", replenished[2]), [replenished, fromThird, remote], replenished);
  await effect("ignore all", "1", { action: "ignore-all-greetings" }, [remote]);

  const wrongSend = ["3", "1", "Wrong receipt target", "3"];
  fault = { method: "POST", op: "send", change: body => body.replace("'uid':'3'", "'uid':'2'") };
  await effect("send with different receipt UID", "1", greeting("send-greeting", "3", wrongSend[2]), [remote, wrongSend], wrongSend, "uncertain");
  assert.equal(fault, null);

  const toFounder = ["1", "2", "Wrong ignore target", "3"];
  await effect("seed ignore reply check", "2", greeting("send-greeting", "1", toFounder[2]), [toFounder, remote, wrongSend], toFounder);
  fault = { method: "POST", op: "ignore", change: body => body.replace("'uid':'2'", "'uid':'3'") };
  await effect("ignore one with different receipt UID", "1", { action: "ignore-greeting", memberId: "2" }, [remote, wrongSend], null, "uncertain");
  assert.equal(fault, null);

  fault = { method: "POST", op: "ignore", change: body => body.replaceAll("allignore", "pokeignore") };
  await effect("ignore all with single-ignore callback", "3", { action: "ignore-all-greetings" }, [remote], null, "uncertain");
  assert.equal(fault, null);

  const wrongDialog = ["3", "1", "Wrong dialog mode", "3"];
  fault = { method: "POST", op: "send", change: body => body.replace("'right', null", "'alert', null") };
  await effect("send with different dialog mode", "1", greeting("send-greeting", "3", wrongDialog[2]), [remote, wrongDialog], wrongDialog, "uncertain");
  assert.equal(fault, null);

  for (const { handle, callbacks, contentType } of authenticResponses.filter(row => row.op === "ignore")) {
    assert.match(contentType, /^(?:application|text)\/xml\b/);
    assert.equal(callbacks.length, 1);
    assert.ok(callbacks[0].includes(`errorhandle_${handle}(`));
    assert.ok(callbacks[0].includes("'right', null"));
  }
  assert.equal(appRequests, 0);
  return { appRequests, observations, failures, trace: trace.map(({ token, ...call }) => call), authenticResponses, final: state() };
}
