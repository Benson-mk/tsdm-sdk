import assert from "node:assert/strict";
import { createAccountClient } from "tsdm-sdk";

export async function exerciseNativeFirstMailbox({ owner, independentLogin, fixture }) {
  const origin = "https://forum.test";
  const center = origin + "/home.php?mod=spacecp&ac=account";
  const address = "firstmail@example.test";
  const intervening = "firstother@example.test";
  const maskedEmail = "fir****@example.test";
  const mode = process.env.TSDM_NATIVE_EMAIL_CODE_MODE;
  assert.ok(["first-regular", "first-stale", "first-race", "first-loss", "first-readback-mismatch", "first-duplicate", "first-challenge"].includes(mode));
  const trace = [];
  let appRequests = 0;
  let continuity = "first-owner";
  let dropReply = false;
  let bindingDispatched = false;
  let alteredReadback = false;
  let raceOfferedEditor = false;
  const observe = () => fixture("observe");
  function sdk(jar, name, session = () => name) {
    return createAccountClient({ origin, session, transport: {
      async request(raw, spec) {
        const url = new URL(raw);
        const params = url.searchParams;
        if ([...params.keys()].some(key => /^(?:tsdmapp|tsdmform|tsdmv|nodoc)$/i.test(key)) || /tsdmapp/i.test(url.href)) {
          appRequests++;
          assert.fail("App request in native first-mailbox replay");
        }
        assert.equal(url.origin, origin);
        assert.equal(spec.session, name);
        assert.equal(spec.fresh, true);
        const send = url.pathname === "/misc.php";
        const verify = params.get("security_submit") === "yes";
        const opening = params.get("op") === "verify";
        assert.equal(spec.method, verify ? "POST" : "GET");
        assert.equal(spec.effect, send || verify);
        if (send) {
          assert.equal(name, "first-owner");
          assert.equal(params.size, 7);
          for (const [key, value] of Object.entries({ mod: "secemailseccode", action: "send", svctype: "1",
            email: address, inajax: "1", infloat: "yes", handlekey: "sendemailseccode" })) assert.equal(params.get(key), value);
          assert.equal(spec.headers?.Referer, center);
        } else {
          assert.equal(url.pathname, "/home.php");
          assert.equal(params.get("mod"), "spacecp");
          assert.equal(params.get("ac"), "account");
          if (opening) {
            assert.equal(params.get("method"), "chgemail");
            assert.equal(params.has("sign"), false);
            assert.equal(params.has("submit"), false);
          } else {
            assert.equal(raw, center);
          }
          if (verify) {
            assert.equal(name, "first-owner");
            const form = new URLSearchParams(spec.body);
            assert.deepEqual([...form.keys()].sort(), ["email", "formhash", "referer", "seccode", "security_submit"]);
            assert.equal(form.get("email"), address);
            assert.equal(form.get("formhash"), params.get("formhash"));
            assert.equal(form.get("security_submit"), "true");
            assert.match(form.get("seccode"), /^\d{6}$/);
            assert.equal(spec.headers?.Referer, center);
          }
        }
        if (mode === "first-race" && verify) assert.deepEqual(fixture("seed-intervening-mailbox"), {});
        const reply = await jar.request(url.pathname + url.search, {
          ...spec, headers: { host: "forum.test" }, referer: spec.headers?.Referer ?? center,
        });
        const lost = dropReply && verify;
        const stage = send ? "send-code" : verify ? "verify-and-bind" : opening ? "address-form" : "settings";
        trace.push({ name, stage, method: spec.method, effect: spec.effect, status: reply.status, ...(lost && { responseLost: true }) });
        if (lost) throw new Error("Discard the received binding reply");
        if (mode === "first-race" && verify) {
          raceOfferedEditor = /showWindow\("chgemail"/.test(reply.body);
          assert.equal(raceOfferedEditor, true);
        }
        let body = reply.body;
        const readbackForm = bindingDispatched && opening && !verify && body.includes(`value="${address}"`);
        if (mode === "first-readback-mismatch" && readbackForm) {
          body = body.replace(`value="${address}"`, `value="${intervening}"`);
          alteredReadback = true;
        }
        if (verify && /Modification successful/.test(body)) bindingDispatched = true;
        return { status: reply.status, url: raw, contentType: reply.headers["content-type"] ?? "", body,
          redirect: reply.headers.location ? "opaque" : "none" };
      },
    } });
  }

  const setup = mode === "first-challenge" ? "setup-first-mailbox-challenge" :
    mode === "first-duplicate" ? "setup-first-mailbox-duplicate" : "setup-first-mailbox";
  assert.deepEqual(fixture(setup), {});
  const before = observe();
  const member = before.members.find(row => Number(row.uid) === 2);
  assert.equal(member.email, "");
  assert.equal(Number(member.emailstatus), 0);
  assert.deepEqual(before.ucenter, { uid: 2, email: "" });
  assert.equal(before.messages, 0);
  assert.deepEqual(before.logs, []);
  const client = sdk(owner, "first-owner", () => continuity);
  assert.equal(typeof client.openNativeMailboxBinding, "function", "The installed SDK must prepare native first-mailbox binding");
  const count = stage => trace.filter(row => row.stage === stage).length;
  const offered = { kind: "mailbox-binding-form", memberId: "2", email: address };
  const open = () => client.openNativeMailboxBinding("2", address);
  assert.equal((await client.openNativeMailboxBinding("2", "x+first@example.test")).kind, "invalid");
  assert.equal(trace.length, 0);
  assert.equal((await client.openNativeMailboxBinding("1", address)).kind, "invalid");
  const offer = await open();
  assert.deepEqual(offer, offered, JSON.stringify(trace));
  const readCount = trace.length;
  assert.equal((await client.sendNativeMailboxBindingCode(offer, false)).kind, "not-confirmed");
  assert.equal((await client.submitNativeMailboxBinding(offer, "123456", false)).kind, "not-confirmed");
  assert.equal((await client.sendNativeMailboxBindingCode({ ...offer }, true)).kind, "invalid");
  assert.equal((await client.submitNativeMailboxBinding({ ...offer }, "123456", true)).kind, "invalid");
  assert.equal((await client.verifyNativeAccountEmailCode(offer, "123456", true)).kind, "invalid");
  assert.equal((await client.submitNativeMailboxBinding(offer, "bad", true)).kind, "invalid");
  continuity = "different-cookie-jar";
  assert.equal((await client.sendNativeMailboxBindingCode(offer, true)).kind, "session-changed");
  assert.equal((await client.submitNativeMailboxBinding(offer, "123456", true)).kind, "session-changed");
  continuity = "first-owner";
  assert.equal(trace.length, readCount);
  assert.deepEqual(observe(), before);

  const sent = await client.sendNativeMailboxBindingCode(offer, true);
  assert.equal(count("send-code"), 1);
  assert.equal((await client.sendNativeMailboxBindingCode(offer, true)).kind, "invalid");
  if (mode === "first-challenge") {
    assert.deepEqual(sent, { kind: "browser", reason: "other-check", destination: center });
    assert.deepEqual(observe(), before);
    assert.equal(appRequests, 0);
    return { mode, appRequests, failures: [], trace, before, sent: sent.kind };
  }
  assert.equal(sent.kind, "account-email-code-acknowledged");
  const delivered = observe();
  assert.deepEqual(delivered.members, before.members);
  assert.deepEqual(delivered.ucenter, before.ucenter);
  assert.equal(delivered.messages, 1);
  assert.equal(delivered.logs.length, 1);
  const [record] = delivered.logs;
  assert.deepEqual([record.uid, record.email, record.emailtype, record.svctype, record.status, record.verify].map(String),
    ["2", address, "0", "1", "0", "0"]);
  const { code } = fixture("read-first-mailbox-code");
  assert.ok(/^\d{6}$/.test(code));
  if (mode === "first-duplicate") {
    assert.equal(before.members.find(row => Number(row.uid) === 1).email, address);
    const bystander = fixture("observe-bystander");
    assert.deepEqual(bystander, { uid: 1, email: address });
    const result = await client.submitNativeMailboxBinding(offer, code, true);
    assert.equal(result.kind, "refused");
    assert.equal((await client.submitNativeMailboxBinding(offer, code, true)).kind, "invalid");
    const after = observe();
    assert.deepEqual(after, { ...delivered, logs: [{ ...record, verify: typeof record.verify === "string" ? "1" : 1 }] });
    assert.deepEqual(fixture("observe-bystander"), bystander);
    assert.equal(count("send-code"), 1);
    assert.equal(count("verify-and-bind"), 1);
    assert.equal(appRequests, 0);
    return { mode, appRequests, failures: [], trace, before, delivered, after, bystander, outcome: result.kind };
  }
  if (mode === "first-stale") {
    const pending = await open();
    assert.deepEqual(pending, offered);
    assert.deepEqual(fixture("seed-intervening-mailbox"), {});
    const intervened = observe();
    assert.deepEqual(intervened.ucenter, { uid: 2, email: intervening });
    assert.equal((await client.sendNativeMailboxBindingCode(pending, true)).kind, "invalid");
    assert.equal((await client.submitNativeMailboxBinding(offer, code, true)).kind, "invalid");
    assert.equal((await open()).kind, "invalid");
    assert.deepEqual(observe(), intervened);
    assert.equal(count("verify-and-bind"), 0);
    assert.equal(count("send-code"), 1);
    assert.equal(appRequests, 0);
    return { mode, appRequests, failures: [], trace, before, delivered, intervened };
  }

  let confirmed = offer;
  let attempts = 1;
  if (mode === "first-regular") {
    const wrong = `${code.charAt(0) === "9" ? "8" : "9"}${code.slice(1)}`;
    assert.equal((await client.submitNativeMailboxBinding(offer, wrong, true)).kind, "refused");
    assert.equal((await client.submitNativeMailboxBinding(offer, code, true)).kind, "invalid");
    const afterWrong = observe();
    assert.deepEqual(afterWrong.members, before.members);
    assert.deepEqual(afterWrong.ucenter, before.ucenter);
    assert.equal(afterWrong.messages, 1);
    assert.equal(Number(afterWrong.logs[0].verify), 1);
    confirmed = await open();
    assert.deepEqual(confirmed, offered);
    attempts++;
  }
  dropReply = mode === "first-loss";
  const result = await client.submitNativeMailboxBinding(confirmed, code, true);
  if (mode === "first-regular") assert.deepEqual(result, { kind: "mailbox-bound", memberId: "2", maskedEmail });
  else assert.deepEqual(result, { kind: "uncertain" });
  if (mode === "first-readback-mismatch") assert.equal(alteredReadback, true);
  if (mode === "first-loss") assert.equal(trace.at(-1)?.responseLost, true);
  assert.equal((await client.submitNativeMailboxBinding(confirmed, code, true)).kind, "invalid");
  assert.equal((await client.sendNativeMailboxBindingCode(confirmed, true)).kind, "invalid");
  assert.equal(count("verify-and-bind"), attempts);
  assert.equal(count("send-code"), 1);
  const stored = observe();
  const expectedEmail = mode === "first-race" ? intervening : address;
  assert.deepEqual(stored.members, before.members.map(row => row.uid === member.uid ?
    { ...row, email: expectedEmail, emailstatus: typeof row.emailstatus === "string" ? "1" : 1 } : row));
  assert.deepEqual(stored.ucenter, { uid: 2, email: expectedEmail });
  assert.equal(stored.messages, 1);
  assert.deepEqual(stored.logs, [{ ...record, verify: typeof record.verify === "string" ? String(attempts) : attempts }]);
  const fresh = sdk(await independentLogin(), "first-readback");
  const verified = await fresh.openNativeMailboxVerification("2");
  assert.deepEqual(verified, { kind: "mailbox-verified", memberId: "2", maskedEmail });
  assert.equal(appRequests, 0);
  return { mode, appRequests, failures: [], trace, before, delivered, stored, verified, outcome: result.kind, alteredReadback, raceOfferedEditor };
}
