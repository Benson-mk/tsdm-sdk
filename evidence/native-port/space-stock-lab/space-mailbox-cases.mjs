import assert from "node:assert/strict";
import { createAccountClient } from "tsdm-sdk";
import { exerciseNativeCredential } from "./space-credential-cases.mjs";

export async function exerciseNativeMailbox({ owner, newJar, independentLogin, member, fixture, credential }) {
  const origin = "https://forum.test";
  const trace = [];
  let appRequests = 0;
  const responseLoss = process.env.TSDM_NATIVE_MAILBOX_RESPONSE_LOSS === "1";
  let dropActivation = false;
  let continuity = "mailbox-owner";
  let alterSettings;
  function sdk(jar, name, session = () => name) {
    return createAccountClient({ origin, session, transport: {
      async request(raw, spec) {
        const url = new URL(raw);
        if (/tsdmapp/i.test(url.href) || [...url.searchParams.keys()].some(key => /^(?:tsdmv|tsdmform|nodoc)$/i.test(key))) {
          appRequests++;
          assert.fail("App request in native mailbox replay");
        }
        assert.equal(url.origin, origin);
        assert.equal(url.pathname, "/home.php");
        assert.equal(spec.session, name);
        assert.equal(spec.method, "GET");
        assert.equal(spec.fresh, true);
        const query = url.searchParams;
        const activate = query.get("mod") === "misc";
        const send = query.get("op") === "verifyemail";
        if (activate) {
          assert.equal(name, "mailbox-link");
          assert.equal(query.size, 3);
          assert.equal(query.get("ac"), "emailcheck");
          assert.ok(query.get("hash"));
        } else {
          assert.equal(query.get("mod"), "spacecp");
          assert.equal(query.get("ac"), "account");
          if (send) {
            assert.equal(name, "mailbox-owner");
            assert.equal(query.size, 5);
            assert.equal(query.get("method"), "resend");
            assert.match(query.get("formhash"), /^[a-f0-9]{8}$/);
          } else {
            assert.equal(query.size, 2);
          }
        }
        assert.equal(spec.effect, send || activate);
        const response = await jar.request(url.pathname + url.search, { ...spec, headers: { host: url.host }, referer: origin + "/" });
        const lost = activate && dropActivation;
        trace.push({ name, stage: activate ? "activate" : send ? "send" : "settings", method: spec.method, effect: spec.effect,
          status: response.status, ...(lost && { responseLost: true }) });
        if (lost) {
          dropActivation = false;
          throw new Error("Discard the received activation reply");
        }
        const body = !send && !activate && alterSettings ? alterSettings(response.body) : response.body;
        return { status: response.status, url: url.href, contentType: response.headers["content-type"] ?? "", body,
          redirect: response.headers.location ? "opaque" : "none" };
      },
    } });
  }

  const change = await exerciseNativeCredential({ owner, newJar, member, fixture: credential });
  assert.deepEqual(fixture("setup"), {});
  appRequests += change.appRequests;
  const observe = () => fixture("observe");
  const before = observe();
  assert.equal(before.messages, 0);
  assert.deepEqual(before.member, { uid: 2, email: "updated+native@example.test", verified: false });
  assert.deepEqual(before.ucenter, { uid: 2, email: "updated+native@example.test" });

  const account = sdk(owner, "mailbox-owner", () => continuity);
  assert.equal(typeof account.openNativeMailboxVerification, "function", "The installed SDK must discover native mailbox verification");
  assert.equal((await account.openNativeMailboxVerification("1")).kind, "invalid");
  alterSettings = body => {
    const link = body.match(/<a\b[^>]*href="[^"]*op=verifyemail[^"]*"[^>]*>[^<]*<\/a>/)?.[0];
    assert.ok(link);
    return body.replace(link, link + link);
  };
  assert.equal((await account.openNativeMailboxVerification("2")).kind, "invalid");
  alterSettings = undefined;
  const offer = await account.openNativeMailboxVerification("2");
  assert.deepEqual(offer, { kind: "mailbox-verification", memberId: "2", maskedEmail: "upd****@example.test" }, JSON.stringify(trace));
  const reviewed = trace.length;
  assert.deepEqual(await account.requestNativeMailboxVerification(offer, false), { kind: "not-confirmed" });
  assert.deepEqual(await account.requestNativeMailboxVerification({ ...offer }, true), { kind: "invalid" });
  continuity = "review-different-jar";
  assert.equal((await account.requestNativeMailboxVerification(offer, true)).kind, "session-changed");
  continuity = "mailbox-owner";
  assert.equal(trace.length, reviewed);
  assert.deepEqual(observe(), before);

  alterSettings = body => {
    assert.ok(body.includes("upd****@example.test"));
    return body.replace("upd****@example.test", "old****@example.test");
  };
  assert.equal((await account.requestNativeMailboxVerification(offer, true)).kind, "invalid");
  alterSettings = undefined;
  assert.equal(trace.filter(row => row.effect).length, 0);
  assert.deepEqual(observe(), before);
  const updatedOffer = await account.openNativeMailboxVerification("2");
  assert.deepEqual(updatedOffer, offer);
  const sent = await account.requestNativeMailboxVerification(updatedOffer, true);
  assert.equal(sent.kind, "mailbox-verification-acknowledged", JSON.stringify(trace));
  assert.equal(trace.filter(row => row.stage === "send").length, 1);
  assert.equal((await account.requestNativeMailboxVerification(updatedOffer, true)).kind, "invalid");
  const pending = observe();
  assert.deepEqual(pending, { ...before, operation: 3, messages: 1 });

  const jar = newJar();
  const guest = sdk(jar, "mailbox-link");
  const { link } = fixture("read-email");
  assert.ok(link.startsWith("https://forum.test/home.php?mod=misc&ac=emailcheck&hash="));
  for (const invalid of [link.replace("forum.test", "foreign.invalid"), new URL(link).pathname + new URL(link).search,
    link + "&hash=duplicate", link + "&nodoc=1", link + "#fragment"]) {
    assert.deepEqual(guest.prepareNativeMailboxActivation(invalid), { kind: "invalid" });
  }
  const activation = guest.prepareNativeMailboxActivation(link);
  assert.deepEqual(activation, { kind: "mailbox-activation" });
  const prepared = trace.length;
  assert.deepEqual(await guest.activateNativeMailbox(activation, false), { kind: "not-confirmed" });
  assert.deepEqual(await guest.activateNativeMailbox({ ...activation }, true), { kind: "invalid" });
  assert.equal(trace.length, prepared);
  assert.deepEqual(observe(), pending);

  dropActivation = responseLoss;
  const activated = await guest.activateNativeMailbox(activation, true);
  assert.equal(activated.kind, responseLoss ? "uncertain" : "mailbox-activation-acknowledged", JSON.stringify(trace));
  assert.equal((await guest.activateNativeMailbox(activation, true)).kind, "invalid");
  assert.equal(trace.filter(row => row.stage === "activate").length, 1);
  assert.equal(jar.cookieWithSuffix("_auth"), undefined);
  const after = observe();
  assert.deepEqual(after, { ...pending, member: { ...pending.member, verified: true }, operation: null, messages: 2 });
  const clean = sdk(await independentLogin(), "mailbox-readback");
  assert.deepEqual(await clean.openNativeMailboxVerification("2"),
    { kind: "mailbox-verified", memberId: "2", maskedEmail: "upd****@example.test" });
  const duplicate = guest.prepareNativeMailboxActivation(link);
  assert.equal((await guest.activateNativeMailbox(duplicate, true)).kind, "refused");
  assert.equal(trace.filter(row => row.stage === "activate").length, 2);
  assert.deepEqual(observe(), after);
  assert.equal(appRequests, 0);
  return { appRequests, failures: [], responseLoss, changeTrace: change.trace, trace, before, pending, after, activation: activated.kind };
}
