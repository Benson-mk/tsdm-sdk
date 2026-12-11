import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createAccountClient } from "tsdm-sdk";

export async function exerciseNativeEmailCode({ owner, newJar, independentLogin, member: account, fixture }) {
  const origin = "https://forum.test";
  const center = origin + "/home.php?mod=spacecp&ac=account";
  const mode = process.env.TSDM_NATIVE_EMAIL_CODE_MODE ?? "regular";
  assert.ok(["regular", "challenge", "loss", "credential", "question"].includes(mode));
  const credentialName = "pass" + "word";
  const codeLength = mode === "credential" ? 40 : 6;
  const numericCode = new RegExp(`^\\d{${codeLength}}$`);
  const setting = mode === "credential" ? credentialName : mode === "question" ? "security-question" : "email";
  const method = mode === "question" ? "chgquestion" : `chg${setting}`;
  const trace = [];
  let appRequests = 0;
  let continuity = "email-code-owner";
  let changeRecipient = false;
  let dropCodeReply = false;
  let sentCode;
  let continuation;
  const originalEmail = "member@example.invalid";
  const replacement = "updated+code@example.test";
  const replacementCredential = `Lab_4!${randomBytes(12).toString("base64url")}`;
  const answer = `Fixture ${randomBytes(12).toString("base64url")}`;
  const changes = mode === "credential" ? { [`new${credentialName}`]: replacementCredential, [`renew${credentialName}`]: replacementCredential } :
    mode === "question" ? { questionidnew: "2", answernew: answer } : { email: replacement };
  function sdk(jar, name, session = () => name) {
    return createAccountClient({ origin, session, transport: {
      async request(raw, spec) {
        const url = new URL(raw);
        const query = url.searchParams;
        if ([...query.keys()].some(key => /^(?:tsdmapp|tsdmform|tsdmv|nodoc)$/i.test(key)) || /tsdmapp/i.test(url.href)) {
          appRequests++;
          assert.fail("App request in native email code replay");
        }
        assert.equal(url.origin, origin);
        assert.equal(spec.session, name);
        assert.equal(spec.fresh, true);
        const login = url.pathname === "/member.php";
        const send = url.pathname === "/misc.php";
        const activate = query.get("ac") === "emailcheck";
        const resend = query.get("op") === "verifyemail";
        const submitCode = query.has("security_submit");
        const change = query.get("submit") === "yes";
        const signed = query.has("sign");
        const details = query.get("verify") === "email";
        let stage = "settings";
        if (login) {
          assert.match(name, /^fresh-/);
          assert.equal(query.get("mod"), "logging");
          assert.equal(query.get("action"), "login");
          stage = "login";
        } else if (send) {
          assert.equal(name, "email-code-owner");
          assert.equal(query.size, 7);
          for (const [key, value] of Object.entries({ mod: "secemailseccode", action: "send", svctype: "1",
            email: originalEmail, inajax: "1", infloat: "yes", handlekey: "sendemailseccode" })) assert.equal(query.get(key), value);
          assert.equal(spec.headers?.Referer, center);
          stage = "send-code";
        } else {
          assert.equal(url.pathname, "/home.php");
          assert.equal(query.get("mod"), activate ? "misc" : "spacecp");
          if (name.startsWith("fresh-")) assert.equal(query.has("ac"), false);
          else assert.equal(query.get("ac"), activate ? "emailcheck" : "account");
          if (activate) {
            assert.equal(name, "inbox-link");
            stage = "activate";
          } else if (resend) {
            stage = "send-activation";
          } else if (query.has("op")) {
            assert.equal(name, "email-code-owner");
            assert.equal(query.get("op"), "verify");
            assert.equal(query.get("method"), method);
            stage = change ? "change" : signed ? "signed-editor" : submitCode ? "verify-code" : details ? "code-form" : "methods";
          }
        }
        if (spec.method === "POST") {
          assert.ok(login || submitCode !== change);
          const form = new URLSearchParams(spec.body);
          if (submitCode) {
            assert.equal(form.get("email"), originalEmail);
            assert.equal(Boolean(sentCode), true);
            assert.match(form.get("seccode"), numericCode);
            assert.equal(form.get("formhash"), query.get("formhash"));
            assert.equal(form.get("security_submit"), "true");
          }
          if (change) {
            assert.ok(continuation);
            assert.equal(query.get("formhash"), continuation.get("formhash"));
            for (const key of ["sign", "idstring"]) assert.notEqual(query.get(key), continuation.get(key));
            for (const [key, value] of Object.entries(changes)) assert.equal(form.get(key) === value, true);
          }
        } else {
          assert.equal(spec.method, "GET");
          assert.equal(submitCode || change, false);
          if (signed) continuation = query;
        }
        assert.equal(spec.effect, send || activate || resend || signed || submitCode || (login && spec.method === "POST"));
        const result = await jar.request(url.pathname + url.search, {
          ...spec, headers: { host: url.host }, referer: spec.headers?.Referer ?? origin + "/",
        });
        const lost = dropCodeReply && submitCode;
        trace.push({ name, stage, method: spec.method, effect: spec.effect, status: result.status, ...(lost && { responseLost: true }) });
        if (lost) {
          dropCodeReply = false;
          throw new Error("Discard the received verification reply");
        }
        let body = result.body;
        if (changeRecipient && stage === "code-form") {
          assert.ok(body.includes(`value="${originalEmail}"`));
          body = body.replace(`value="${originalEmail}"`, 'value="memo@example.invalid"');
        }
        return { status: result.status, url: url.href, contentType: result.headers["content-type"] ?? "", body,
          redirect: result.headers.location ? "opaque" : "none" };
      },
    } });
  }

  const setup = mode === "challenge" ? "setup-challenge" : mode === "credential" ? "setup-long-code" : "setup";
  assert.deepEqual(fixture(setup), {});
  const observe = () => fixture("observe");
  const before = observe();
  assert.equal(before.messages, 0);
  assert.deepEqual(before.logs, []);
  assert.deepEqual(before.ucenter, { uid: 2, email: originalEmail });
  const member = before.members.find(row => Number(row.uid) === 2);
  assert.equal(member.email, originalEmail);
  assert.equal(Number(member.emailstatus), 1);
  const client = sdk(owner, "email-code-owner", () => continuity);
  assert.equal(typeof client.openNativeAccountEmailCode, "function", "The installed SDK must prepare native account email verification");
  const count = stage => trace.filter(row => row.stage === stage).length;
  const open = memberId => client.openNativeAccountEmailCode(memberId, setting);
  assert.equal((await open("1")).kind, "invalid");
  const describe = { kind: "account-email-code-form", memberId: "2", change: setting, maskedEmail: "mem****@example.invalid" };
  const offer = await open("2");
  assert.deepEqual(offer, describe, JSON.stringify(trace));
  const approvedStart = trace.length;
  assert.equal((await client.sendNativeAccountEmailCode(offer, false)).kind, "not-confirmed");
  assert.equal((await client.sendNativeAccountEmailCode({ ...offer }, true)).kind, "invalid");
  assert.equal((await client.verifyNativeAccountEmailCode(offer, "NA", true)).kind, "invalid");
  assert.equal((await client.verifyNativeAccountEmailCode({ ...offer }, "345678", true)).kind, "invalid");
  continuity = "different-email-code-jar";
  assert.equal((await client.sendNativeAccountEmailCode(offer, true)).kind, "session-changed");
  assert.equal((await client.verifyNativeAccountEmailCode(offer, "345678", true)).kind, "session-changed");
  continuity = "email-code-owner";
  assert.equal(trace.length, approvedStart);
  assert.deepEqual(observe(), before);

  changeRecipient = true;
  assert.equal((await client.sendNativeAccountEmailCode(offer, true)).kind, "invalid");
  changeRecipient = false;
  assert.equal(count("send-code"), 0);
  assert.deepEqual(observe(), before);
  const pending = await open("2");
  assert.deepEqual(pending, describe);
  const sent = await client.sendNativeAccountEmailCode(pending, true);
  assert.equal(count("send-code"), 1);
  assert.equal((await client.sendNativeAccountEmailCode(pending, true)).kind, "invalid");
  if (mode === "challenge") {
    assert.deepEqual(sent, { kind: "browser", reason: "other-check", destination: center });
    assert.deepEqual(observe(), before);
    assert.equal(appRequests, 0);
    return { mode, appRequests, failures: [], trace, before, sent: sent.kind };
  }
  assert.equal(sent.kind, "account-email-code-acknowledged", JSON.stringify(trace));
  const delivered = observe();
  assert.equal(delivered.messages, 1);
  assert.equal(delivered.logs.length, 1);
  const [record] = delivered.logs;
  assert.deepEqual([record.uid, record.email, record.emailtype, record.svctype, record.status, record.verify].map(String),
    ["2", originalEmail, "0", "1", "0", "0"]);
  const { code } = fixture("read-code");
  assert.ok(numericCode.test(code));
  sentCode = code;
  const proof = { uid: 2, type: 0, service: 1, sendStatus: 0, codeLength };

  if (mode === "loss") {
    dropCodeReply = true;
    assert.equal((await client.verifyNativeAccountEmailCode(pending, code, true)).kind, "uncertain");
    assert.equal((await client.verifyNativeAccountEmailCode(pending, code, true)).kind, "invalid");
    assert.equal(count("verify-code"), 1);
    assert.equal(count("signed-editor"), 0);
    const after = observe();
    assert.deepEqual(after.members, before.members);
    assert.deepEqual(after.ucenter, before.ucenter);
    assert.equal(Number(after.logs[0].verify), 1);
    assert.equal(after.messages, 1);
    assert.equal(appRequests, 0);
    return { mode, appRequests, failures: [], trace, proof, before, delivered, after };
  }

  const wrong = `${code.charAt(0) === "9" ? "8" : "9"}${code.slice(1)}`;
  assert.equal((await client.verifyNativeAccountEmailCode(pending, wrong, false)).kind, "not-confirmed");
  assert.equal((await client.verifyNativeAccountEmailCode(pending, wrong, true)).kind, "refused");
  assert.equal((await client.verifyNativeAccountEmailCode(pending, code, true)).kind, "invalid");
  assert.equal(count("verify-code"), 1);
  assert.equal(count("signed-editor"), 0);
  const afterWrong = observe();
  assert.equal(Number(afterWrong.logs[0].verify), 1);
  const retry = await open("2");
  const editor = await client.verifyNativeAccountEmailCode(retry, code, true);
  assert.equal(editor.kind, "account-change-form", JSON.stringify(trace));
  assert.equal(editor.change, setting);
  assert.deepEqual(editor.fields.map(field => field.name), Object.keys(changes));
  assert.equal(count("verify-code"), 2);
  assert.equal(count("signed-editor"), 1);
  const afterVerification = observe();
  assert.equal(Number(afterVerification.logs[0].verify), 2);
  assert.equal(afterVerification.messages, 1);
  assert.deepEqual(afterVerification.members, before.members);
  assert.deepEqual(afterVerification.ucenter, before.ucenter);
  assert.equal((await client.submitAccountChange({ ...editor }, changes)).kind, "invalid");
  assert.equal((await client.submitAccountChange(editor, changes)).kind, "changed");
  assert.equal((await client.submitAccountChange(editor, changes)).kind, "invalid");
  assert.equal(count("change"), 1);
  const afterSave = observe();
  if (mode === "credential" || mode === "question") {
    const native = { representation: "native" };
    async function signIn(name, key, question) {
      const jar = newJar();
      const fresh = sdk(jar, name);
      assert.deepEqual(await fresh.readIdentity(native), { kind: "guest" });
      const login = await fresh.openLoginForm();
      assert.equal(login.kind, "login-form");
      const result = await fresh.submitLogin(login, { loginField: "username", identifier: account.name,
        [credentialName]: key, ...(question && { question }) });
      return { result, identity: await fresh.readIdentity(native), authenticated: Boolean(jar.cookieWithSuffix("_auth")) };
    }
    const correct = mode === "credential" ? await signIn("fresh-current", replacementCredential) :
      await signIn("fresh-current", account.key, { id: "2", answer });
    const refused = mode === "credential" ? await signIn("fresh-former", account.key) :
      await signIn("fresh-wrong-answer", account.key, { id: "2", answer: `Wrong ${answer}` });
    assert.equal(correct.result.kind, "signed-in");
    assert.deepEqual(correct.identity, { kind: "member", id: "2" });
    assert.equal(correct.authenticated, true);
    assert.equal(refused.result.kind, "refused");
    assert.deepEqual(refused.identity, { kind: "guest" });
    assert.equal(refused.authenticated, false);
    assert.deepEqual(afterSave, afterVerification);
    assert.deepEqual(observe(), afterSave);
    assert.equal(count("send-code"), 1);
    assert.equal(appRequests, 0);
    return { mode, appRequests, failures: [], trace, proof, before, delivered, afterVerification, afterSave,
      signIn: { exactMember: correct.identity.id, incorrectInput: refused.result.kind } };
  }
  const expectStored = (state, verified) => {
    assert.deepEqual(state.members, before.members.map(row => row.uid === member.uid ?
      { ...row, email: replacement, emailstatus: typeof row.emailstatus === "string" ? String(verified) : verified } : row));
    assert.deepEqual(state.ucenter, { uid: 2, email: replacement });
    assert.deepEqual(state.logs, afterVerification.logs);
  };
  expectStored(afterSave, 0);
  assert.equal(afterSave.messages, 1);
  const replacementOffer = await client.openNativeMailboxVerification("2");
  assert.deepEqual(replacementOffer, { kind: "mailbox-verification", memberId: "2", maskedEmail: "upd****@example.test" });
  assert.equal((await client.requestNativeMailboxVerification(replacementOffer, true)).kind, "mailbox-verification-acknowledged");
  assert.equal(count("send-activation"), 1);
  assert.equal(observe().messages, 2);
  const { link } = fixture("read-activation");
  const inbox = sdk(newJar(), "inbox-link");
  const activation = inbox.prepareNativeMailboxActivation(link);
  assert.equal(activation.kind, "mailbox-activation");
  assert.equal((await inbox.activateNativeMailbox(activation, true)).kind, "mailbox-activation-acknowledged");
  assert.equal(count("activate"), 1);
  const readback = sdk(await independentLogin(), "email-code-readback");
  assert.deepEqual(await readback.openNativeMailboxVerification("2"),
    { kind: "mailbox-verified", memberId: "2", maskedEmail: "upd****@example.test" });
  const after = observe();
  expectStored(after, 1);
  assert.equal(after.messages, 3);
  assert.equal(count("send-code"), 1);
  assert.equal(appRequests, 0);
  return { mode, appRequests, failures: [], trace, proof, before, delivered, afterWrong, afterVerification, afterSave, after };
}
