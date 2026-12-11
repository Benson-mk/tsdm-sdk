import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createAccountClient } from "tsdm-sdk";

export async function exerciseNativeCredential({ owner, newJar, member, fixture }) {
  const origin = "https://forum.test";
  const native = { representation: "native" };
  const credential = "pass" + "word";
  const method = "chg" + credential;
  const replacement = `Lab_4!${randomBytes(12).toString("base64url")}`;
  const trace = [];
  let appRequests = 0;
  let signedContinuation;
  const sdk = (jar, name) => createAccountClient({ origin, session: () => name, transport: {
    async request(raw, spec) {
      const url = new URL(raw);
      if (/tsdmapp/i.test(url.href)) appRequests++;
      if (appRequests) throw new Error("The SDK attempted the App protocol");
      assert.equal(url.origin, origin);
      assert.equal(spec.session, name);
      assert.equal(spec.fresh, true);
      const space = url.pathname === "/home.php" && url.searchParams.get("mod") === "spacecp";
      const login = url.pathname === "/member.php" && url.searchParams.get("mod") === "logging" && url.searchParams.get("action") === "login";
      assert.ok(space || login);
      const operation = url.searchParams.get("op");
      const submit = url.searchParams.get("submit") === "yes";
      const verify = url.searchParams.get("security_submit") === "yes";
      const signed = url.searchParams.has("sign");
      if (operation) {
        assert.equal(operation, "verify");
        assert.equal(url.searchParams.get("method"), method);
      }
      if (signed && !submit) {
        assert.equal(spec.method, "GET");
        assert.equal(spec.effect, true);
        signedContinuation = url.searchParams;
      }
      if (spec.method === "POST") {
        assert.equal(spec.effect, true);
        assert.ok(login || (submit && signed && !verify) || (verify && !signed && !submit));
        const body = new URLSearchParams(spec.body);
        if (submit) {
          assert.ok(signedContinuation);
          assert.equal(url.searchParams.get("formhash"), signedContinuation.get("formhash"));
          for (const key of ["idstring", "sign"]) assert.equal(url.searchParams.get(key) !== signedContinuation.get(key), true);
          assert.equal(body.get(`new${credential}`) === replacement, true);
          assert.equal(body.get(`renew${credential}`) === replacement, true);
        } else if (verify) {
          assert.equal(body.get(credential) === member.key, true);
        }
      }
      const response = await jar.request(url.pathname + url.search, { ...spec, headers: { host: url.host }, referer: origin + "/" });
      trace.push({ name, path: url.pathname, method: spec.method, effect: spec.effect, status: response.status,
        stage: login ? "login" : submit ? "change" : verify ? "verification" : signed ? "signed-form" : operation ? "prepare" : "settings" });
      return { status: response.status, url: url.href, contentType: response.headers["content-type"] ?? "", body: response.body,
        redirect: response.headers.location ? "opaque" : "none" };
    },
  } });
  assert.deepEqual(fixture("setup"), {});
  const client = sdk(owner, "reviewed-owner");
  assert.deepEqual(await client.readIdentity(native), { kind: "member", id: "2" });
  assert.equal((await client.openAccountChange("1", credential, native)).kind, "invalid");
  const review = await client.openAccountChange("2", credential, native);
  assert.equal(review.kind, "verify-" + credential, JSON.stringify(trace));
  assert.deepEqual(await client.verifyAccountChange({ ...review }, member.key), { kind: "invalid" });
  const form = await client.verifyAccountChange(review, member.key);
  assert.equal(form.kind, "account-change-form", JSON.stringify(trace));
  assert.equal(form.change, credential);
  assert.deepEqual(new Set(form.fields.map(field => field.name)), new Set([`new${credential}`, `renew${credential}`]));
  assert.deepEqual(await client.verifyAccountChange(review, member.key), { kind: "invalid" });
  assert.deepEqual(await client.submitAccountChange({ ...form }, {}), { kind: "invalid" });
  const values = { [`new${credential}`]: replacement, [`renew${credential}`]: replacement };
  const result = await client.submitAccountChange(form, values);
  assert.equal(result.kind, "changed", JSON.stringify({ result, trace, appRequests }));
  assert.deepEqual(await client.submitAccountChange(form, values), { kind: "invalid" });

  const prove = async (value, name) => {
    const jar = newJar();
    const independent = sdk(jar, name);
    assert.deepEqual(await independent.readIdentity(native), { kind: "guest" });
    const login = await independent.openLoginForm();
    assert.equal(login.kind, "login-form");
    const receipt = await independent.submitLogin(login, { loginField: "username", identifier: member.name, [credential]: value });
    const identity = await independent.readIdentity({ ...native, stage: "final-identity" });
    return { receipt, identity, hasAuthCookie: Boolean(jar.cookieWithSuffix("_auth")) };
  };
  const after = await prove(replacement, "fresh-replacement");
  assert.equal(after.receipt.kind, "signed-in");
  assert.equal(after.hasAuthCookie, true);
  assert.deepEqual(after.identity, { kind: "member", id: "2" });
  const old = await prove(member.key, "fresh-original");
  assert.equal(old.receipt.kind, "refused");
  assert.equal(old.hasAuthCookie, false);
  assert.deepEqual(old.identity, { kind: "guest" });
  assert.equal(trace.filter(row => row.stage === "change").length, 1);
  assert.equal(trace.filter(row => row.stage === "verification").length, 1);
  assert.equal(appRequests, 0);
  return { appRequests, failures: [], trace, freshReplacementMemberId: after.identity.id, previousCredentialRefused: true };
}
