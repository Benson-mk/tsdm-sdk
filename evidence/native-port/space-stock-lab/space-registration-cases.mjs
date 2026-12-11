import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createAccountClient } from "tsdm-sdk";

export async function exerciseNativeRegistration({ guest, fixture }) {
  const canonical = "https://forum.test";
  const sessionId = "provisional-registration";
  const address = "native+signup@example.test";
  const username = "nativefixture";
  const field = "pass" + "word";
  const credentials = { username, [field]: `Lab_3!${randomBytes(12).toString("base64url")}` };
  const trace = [];
  let appRequests = 0;
  const schema = process.env.TSDM_NATIVE_REGISTRATION_SCHEMA ?? "default";
  assert.ok(["default", "stock"].includes(schema));
  const client = createAccountClient({ origin: canonical, session: () => sessionId, transport: {
    async request(raw, spec) {
      const url = new URL(raw);
      if (/tsdmapp/i.test(url.href)) appRequests++;
      assert.equal(appRequests, 0);
      assert.equal(url.origin, canonical);
      assert.equal(spec.session, sessionId);
      assert.equal(spec.fresh, true);
      const registration = url.pathname === "/member.php" && url.searchParams.get("mod") === "register";
      const settings = url.pathname === "/home.php" && url.search === "?mod=spacecp";
      assert.ok(registration || settings);
      assert.equal(spec.effect, spec.method === "POST");
      if (spec.method === "POST") {
        assert.ok(registration && url.searchParams.get("inajax") === "1");
        assert.equal(spec.headers.Referer, `${canonical}/member.php?mod=register`);
      }
      const reply = await guest.request(url.pathname + url.search, {
        ...spec, headers: { host: url.host }, referer: spec.headers?.Referer ?? canonical + "/",
      });
      trace.push({ route: url.pathname, mod: url.searchParams.get("mod"), method: spec.method, status: reply.status,
        contentType: reply.headers["content-type"] ?? "", ...(reply.status === 503 && { databaseError: /database error/i.test(reply.body) }), confirmation: spec.method === "POST",
        ...(registration && { continuation: url.searchParams.has("hash") || url.searchParams.get("handlekey") === "register" }) });
      return { status: reply.status, url: url.href, contentType: reply.headers["content-type"] ?? "", body: reply.body,
        redirect: reply.headers.location ? "opaque" : "none" };
    },
  } });

  assert.deepEqual(fixture(`setup-${schema}`), {});
  const observe = () => fixture("observe");
  assert.deepEqual(observe(), { sent: 0, forum: null, profile: null, extensions: null, ucenter: null });
  const form = await client.openNativeRegistration();
  assert.equal(form.kind, "registration-email-form");
  assert.equal((await client.requestNativeRegistrationEmail(form, address, false)).kind, "not-confirmed");
  assert.equal((await client.requestNativeRegistrationEmail({ ...form }, address, true)).kind, "invalid");
  assert.equal(trace.length, 1);
  assert.deepEqual(observe(), { sent: 0, forum: null, profile: null, extensions: null, ucenter: null });
  const email = await client.requestNativeRegistrationEmail(form, address, true);
  assert.equal(email.kind, "registration-email-acknowledged", JSON.stringify(trace));
  assert.equal((await client.requestNativeRegistrationEmail(form, address, true)).kind, "invalid");
  assert.deepEqual(observe(), { sent: 1, forum: null, profile: null, extensions: null, ucenter: null });
  assert.equal(trace.length, 2);

  const { link } = fixture("read-email");
  assert.ok(link.includes(`email=${address}`));
  assert.equal((await client.openNativeRegistrationContinuation("https://other.invalid/member.php?mod=register&email=x@example.test&hash=untrustedhash")).kind, "invalid");
  assert.equal(trace.length, 2);
  const continuation = await client.openNativeRegistrationContinuation(link);
  assert.equal(continuation.kind, "registration-continuation-form", JSON.stringify(trace));
  assert.equal(continuation.needsVerificationImage, false);
  assert.equal((await client.submitNativeRegistration(continuation, credentials, false)).kind, "not-confirmed");
  assert.equal((await client.submitNativeRegistration({ ...continuation }, credentials, true)).kind, "invalid");
  assert.equal(trace.length, 3);
  const result = await client.submitNativeRegistration(continuation, credentials, true);
  if (schema === "stock") {
    assert.equal(result.kind, "uncertain");
    assert.equal(trace.at(-1).status, 503);
    assert.equal(trace.at(-1).databaseError, true);
    assert.equal((await client.submitNativeRegistration(continuation, credentials, true)).kind, "invalid");
    const stored = observe();
    assert.equal(stored.sent, 1);
    assert.equal(Number(stored.forum?.uid), 3);
    assert.equal(stored.forum.email, address);
    assert.deepEqual(stored.ucenter, { uid: 3, username, email: address });
    assert.equal(stored.profile, null);
    assert.deepEqual(stored.extensions, { home: false, forum: false });
    assert.equal(guest.cookieWithSuffix("_auth"), undefined);
    assert.equal(trace.length, 4);
    return { appRequests, failures: [], schema, result: result.kind, trace, stored };
  }
  assert.equal(result.kind, "registration-created", JSON.stringify({ result, trace, stored: observe() }));
  assert.deepEqual(result.identity, { kind: "member", id: "3", name: username });
  assert.equal((await client.submitNativeRegistration(continuation, credentials, true)).kind, "invalid");
  const after = observe();
  assert.equal(after.sent, 1);
  assert.equal(after.forum.username, username);
  assert.equal(after.forum.email, address);
  assert.equal(Number(after.forum.uid), 3);
  assert.equal(Number(after.forum.emailstatus), 1);
  assert.deepEqual(after.ucenter, { uid: 3, username, email: address });
  assert.equal(Number(after.profile.uid), 3);
  assert.equal(after.profile.fields, "{}");
  assert.ok(guest.cookieWithSuffix("_auth"));
  assert.deepEqual(after.extensions, { home: true, forum: true });
  assert.deepEqual(trace.map(({ method, route }) => [method, route]), [
    ["GET", "/member.php"], ["POST", "/member.php"], ["GET", "/member.php"], ["POST", "/member.php"], ["GET", "/home.php"],
  ]);
  return { appRequests, failures: [], schema, trace, accountId: result.identity.id, storedEmailVerified: true, mailMessages: after.sent };
}
