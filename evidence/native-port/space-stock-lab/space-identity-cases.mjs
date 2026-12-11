import assert from "node:assert/strict";
import { createAccountClient } from "tsdm-sdk";

export async function exerciseNativeIdentity({ jar, sibling, member }) {
  const origin = "https://forum.test";
  const native = { representation: "native" };
  const continuity = "native-disposable-account";
  const trace = [];
  let appRequests = 0;
  const client = createAccountClient({ origin, session: () => continuity, transport: {
    async request(raw, spec) {
      const url = new URL(raw);
      if (/tsdmapp/i.test(url.href)) appRequests++;
      assert.equal(appRequests, 0);
      assert.equal(url.origin, origin);
      assert.equal(spec.session, continuity);
      assert.equal(spec.fresh, true);
      assert.ok(![...url.searchParams.keys()].some(key => /^(?:tsdmapp|tsdmform|tsdmv|nodoc)$/i.test(key)));
      const settings = url.pathname === "/home.php" && url.search === "?mod=spacecp";
      const action = url.searchParams.get("action");
      assert.ok(settings || (url.pathname === "/member.php" && url.searchParams.get("mod") === "logging" && ["login","logout"].includes(action)));
      assert.equal(spec.effect, action === "logout" || spec.method === "POST");
      if (spec.method === "POST") {
        assert.equal(action, "login");
        assert.equal(url.searchParams.get("loginsubmit"), "yes");
      }
      if (action === "logout") {
        assert.equal(spec.method, "GET");
        assert.equal(url.searchParams.size, 3);
        assert.match(url.searchParams.get("formhash"), /^[0-9a-f]{8}$/);
      }
      const response = await jar.request(url.pathname + url.search, { ...spec, headers: { host: url.host }, referer: origin + "/" });
      trace.push({ path: url.pathname, action: action ?? "settings", method: spec.method, effect: spec.effect, status: response.status });
      return { status: response.status, url: url.href, contentType: response.headers["content-type"] ?? "", body: response.body,
        redirect: response.headers.location ? "opaque" : "none" };
    },
  } });
  const before = await client.readIdentity(native);
  assert.deepEqual(before, { kind: "guest" });
  const form = await client.openLoginForm();
  assert.equal(form.kind, "login-form", JSON.stringify(trace));
  assert.equal(form.needsVerificationImage, false);
  const key = "pass" + "word";
  const credentials = { loginField: "username", identifier: member.name, [key]: member.key };
  assert.deepEqual(await client.submitLogin({ ...form }, credentials), { kind: "invalid" });
  assert.equal(trace.length, 2);
  const logged = await client.submitLogin(form, credentials);
  assert.deepEqual(logged, { kind: "signed-in", identity: { kind: "member", id: "2", name: member.name } }, JSON.stringify(trace));
  assert.deepEqual(await client.submitLogin(form, credentials), { kind: "invalid" });
  assert.deepEqual(await client.readIdentity({ ...native, stage: "final-identity" }), { kind: "member", id: "2" });
  assert.ok(jar.cookieWithSuffix("_auth"));
  assert.deepEqual(await client.logout("1", native), { kind: "session-changed" });
  assert.equal(trace.filter(row => row.effect).length, 1);
  assert.deepEqual(await client.logout("2", native), { kind: "signed-out" }, JSON.stringify(trace));
  assert.equal(jar.cookieWithSuffix("_auth"), undefined);
  assert.deepEqual(await client.logout("2", native), { kind: "already-guest" });
  assert.deepEqual(trace.filter(row => row.effect).map(row => [row.method,row.action]), [["POST","login"],["GET","logout"]]);
  const unchanged = await sibling.request("/home.php?mod=spacecp");
  assert.equal(unchanged.status, 200);
  assert.match(unchanged.body, /discuz_uid\s*=\s*["']2["']/);
  return { appRequests, failures: [], trace, memberId: "2", guestReadback: true, separateSignedInJarPreserved: true };
}
