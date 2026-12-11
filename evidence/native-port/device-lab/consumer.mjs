import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createAccountClient, createProfileClient } from "tsdm-sdk";
import { localHttps } from "./https.mjs";
import { stockLogins } from "./stock-logins.mjs";

const [archive, backend, compose, project] = process.argv.slice(2);
const forum = await localHttps(backend);
const history = [];
const ordinary = [];
let persisted;
const observations = [];
const native = { representation: "native" };
const memberId = "2";
const deviceA = "c676faa6-b811-452e-8ae6-4b692b046287";
const deviceB = "fe13656b-c459-4a63-8ac7-78ab5a5bb5d6";
const settings = "/home.php?mod=spacecp";
const enabled = process.env.TSDM_DEVICE_ENABLED === "1";
const { install, login, signIn, inspect, founder, member, unrelated } = stockLogins(forum, compose, project);
let appAttempts = 0;
const registry = "/plugin.php?id=forum_device%3Adevices";
const denied = response => assert.equal(response.status, 403);

async function requestOrdinary(jar, path, options = {}) {
  const target = new URL(path, forum.origin);
  assert.equal(target.origin, forum.origin);
  const response = await jar.request(path, options);
  target.searchParams.delete("formhash");
  ordinary.push({ method: options.method ?? "GET", path: target.pathname + target.search, status: response.status });
  return response;
}
const register = (devices, uid, id) => devices.registerDevice(uid, {
  id, platform: "desktop", appVersion: "1.0", name: "Disposable device fixture",
}, native);

async function check(name, run) {
  await run();
  observations.push(name);
}

async function settingsViewer(jar) {
  const res = await requestOrdinary(jar, settings);
  const match = /\bdiscuz_uid\s*=\s*['"]?(\d+)/u.exec(res.body);
  return { status: res.status, uid: match?.[1] ?? null };
}

function sdk(jar, name) {
  const transport = {
    async request(address, action) {
      const target = new URL(address);
      assert.equal(target.origin, forum.origin);
      const app = target.searchParams.get("id")?.startsWith("tsdmapp:") ||
        target.pathname.startsWith("/source/plugin/tsdmapp/") ||
        ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key));
      if (app) {
        appAttempts++;
        throw new Error("An App route was attempted before native device dispatch");
      }
      assert.ok([registry, "/plugin.php?id=forum_device%3Aprobe"].includes(target.pathname + target.search));
      assert.equal(action.headers, undefined);
      const { method, body } = action;
      if (method === "POST") assert.equal(action.contentType, "application/x-www-form-urlencoded");
      const response = await jar.request(target.href, { method, body });
      assert.match(response.headers["cache-control"] ?? "", /no-store/i);
      history.push({ session: name, method, path: target.pathname + target.search, status: response.status });
      return { status: response.status, url: target.href, body: response.body, headers: response.headers,
        contentType: response.headers["content-type"] ?? "", redirect: response.headers.location ? "opaque" : "none" };
    },
  };
  const options = { origin: forum.origin, session: () => name, transport };
  return { accounts: createAccountClient(options), devices: createProfileClient(options) };
}

function device(list, id) {
  assert.equal(list.kind, "devices");
  const row = list.devices.find(value => value.id === id);
  assert.ok(row, "The exact target must appear in the independently fetched device list");
  assert.match(row.generation, /^[1-9]\d*$/);
  return row;
}

try {
  await install();
  if (enabled) {
    await check("E1 a failed ordinary login gives no managed credential", async () => {
      const { session, reply } = await signIn({ ...member, key: "Lab_invalid_credentials" });
      assert.ok(!(reply.headers["set-cookie"] ?? []).some(value => value.startsWith("__Host-forum-device=")));
      assert.equal(inspect().length, 0);
      assert.notEqual((await settingsViewer(session)).uid, memberId);
    });
  }
  const a = await login(member, undefined, enabled);
  const b = await login(member, undefined, enabled);
  const c = await login(founder);
  await check("E2 ordinary forum settings identifies two logins of one UID and an independent UID", async () => {
    assert.deepEqual(await settingsViewer(a), { status: 200, uid: memberId });
    assert.deepEqual(await settingsViewer(b), { status: 200, uid: memberId });
    assert.deepEqual(await settingsViewer(c), { status: 200, uid: "1" });
  });

  const first = sdk(a, "login-A");
  const second = sdk(b, "login-B");
  await check("E5 native device discovery and separate registration", async () => {
    const discovered = await first.devices.listDevices(memberId, native);
    assert.equal(appAttempts, 0, "Native device discovery must stop before any TSDMApp request");
    assert.equal(discovered.kind, "devices");
    assert.equal(discovered.pending.length, 2);
    assert.ok(discovered.pending.some(row => row.current));
    for (const [client, id] of [[first, deviceA], [second, deviceB]]) {
      const registered = await register(client.devices, memberId, id);
      assert.equal(registered.kind, "registered");
      assert.equal(registered.device.id, id);
    }
  });

  const offered = await first.devices.listDevices(memberId, native);
  const before = device(offered, deviceB);
  const administering = device(offered, deviceA);
  assert.notEqual(administering.generation, before.generation);
  assert.equal(before.revoked, false);
  assert.equal(offered.current, deviceA);
  const saved = b.copy();
  const probe = () => sdk(saved.copy(), "original-login-B").accounts.readStoredDeviceStatus({
    memberId, deviceId: deviceB, generation: before.generation,
  }, native);
  assert.equal((await probe()).kind, "device-active");
  assert.deepEqual(await settingsViewer(saved.copy()), { status: 200, uid: memberId });

  const d = await login(unrelated, undefined, true);
  const other = sdk(d, "login-D");
  assert.equal((await register(other.devices, "3", deviceB)).kind, "registered");
  const foreign = device(await other.devices.listDevices("3", native), deviceB);
  const registryPost = async (jar, form) => requestOrdinary(jar, registry, { method: "POST", body: new URLSearchParams(form).toString() });
  const offer = JSON.parse((await a.request(registry)).body);
  const good = { op: "revoke", device: deviceB, generation: before.generation, formhash: offer.formhash };
  await check("E5 unregistered generations are visible and revocable, and duplicate attachment is refused", async () => {
    const pendingJar = await login(member, undefined, true);
    const pendingClient = sdk(pendingJar, "unregistered-login");
    const pendingList = await pendingClient.devices.listDevices(memberId, native);
    assert.equal(pendingList.kind, "devices");
    const pending = pendingList.pending.find(row => row.current);
    assert.ok(pending);
    const duplicate = await register(pendingClient.devices, memberId, deviceB);
    assert.deepEqual(duplicate, { kind: "refused", reason: "conflict" });
    assert.deepEqual(await first.devices.revokeDevice(memberId, null, { ...native, generation: pending.generation }),
      { kind: "pending-revoked", generation: pending.generation });
    const updated = await first.devices.listDevices(memberId, native);
    assert.equal(updated.kind, "devices");
    assert.ok(updated.pending.every(row => row.generation !== pending.generation));
    denied(await requestOrdinary(pendingJar, settings));
    assert.equal(inspect().find(row => row.generation === pending.generation).state, "revoked");
    assert.deepEqual(await settingsViewer(b), { status: 200, uid: memberId });
  });
  const initial = inspect();
  await check("E8 binding, formhash, target generation and account are required", async () => {
    const unbound = b.copy();
    unbound.forgetCookiesWithSuffix("__Host-forum-device");
    denied(await requestOrdinary(unbound, settings));
    const badHash = await registryPost(a, { ...good, formhash: offer.formhash === "00000000" ? "ffffffff" : "00000000" });
    assert.equal(badHash.status, 503);
    assert.match(badHash.headers["content-type"] ?? "", /^text\/html/i);
    denied(await registryPost(forum.session(), { op: good.op, device: good.device, generation: good.generation }));
    const foreignForm = JSON.parse((await d.request(registry)).body);
    const forged = await registryPost(d, { ...good, formhash: foreignForm.formhash });
    assert.equal(forged.status, 409);
    assert.equal((await registryPost(a, { ...good, generation: foreign.generation })).status, 409);
    const count = history.filter(request => request.method === "POST").length;
    assert.notEqual((await first.devices.revokeDevice(memberId, deviceB, { ...native, generation: foreign.generation })).kind, "revoked");
    assert.equal(history.filter(request => request.method === "POST").length, count);
    const wrongProbe = await sdk(a, "wrong-probe").accounts.readStoredDeviceStatus({ memberId, deviceId: deviceB, generation: before.generation }, native);
    assert.equal(wrongProbe.kind, "invalid");
    assert.deepEqual(inspect(), initial);
  });
  const selection = { ...native, generation: before.generation };
  await check("E6 revoke exact offered device generation and independently observe retained revocation", async () => {
    const sent = await first.devices.revokeDevice(memberId, deviceB, selection);
    assert.equal(sent.kind, "revoked");
    assert.equal(sent.device.id, deviceB);
    assert.equal(sent.device.generation, before.generation);
    const after = await first.devices.listDevices(memberId, native);
    assert.equal(device(after, deviceB).revoked, true);
    assert.equal(device(after, deviceA).revoked, false);
    const persisted = inspect().find(row => row.generation === before.generation);
    assert.deepEqual([persisted.uid, persisted.device, persisted.state, persisted.removed], [2, deviceB, "revoked", false]);
  });

  const assertRevoked = async () => {
    const result = await probe();
    assert.equal(result.kind, "device-revoked");
    assert.equal(result.memberId, memberId);
    assert.equal(result.deviceId, deviceB);
    assert.equal(result.generation, before.generation);
    assert.deepEqual(await settingsViewer(saved.copy()), { status: 403, uid: null });
    denied(await requestOrdinary(saved.copy(), "/forum.php"));
    denied(await requestOrdinary(saved.copy(), settings, { method: "POST", body: "profilesubmit=yes" }));
    const rotatedSid = saved.copy();
    rotatedSid.forgetCookiesWithSuffix("_sid");
    denied(await requestOrdinary(rotatedSid, settings));
    assert.equal(device(await other.devices.listDevices("3", native), deviceB).revoked, false);
    assert.deepEqual(await settingsViewer(a), { status: 200, uid: memberId });
    assert.deepEqual(await settingsViewer(c), { status: 200, uid: "1" });
  };
  await check("E7 original saved login is refused while the same member's other login and another member remain valid", assertRevoked);
  await check("E10 visible removal preserves historical denial", async () => {
    assert.equal((await first.devices.removeDevice(memberId, deviceB, selection)).kind, "removed");
    const list = await first.devices.listDevices(memberId, native);
    assert.equal(list.kind, "devices");
    assert.ok(list.devices.every(row => row.id !== deviceB));
    await assertRevoked();
    const persisted = inspect().find(row => row.generation === before.generation);
    assert.deepEqual([persisted.state, persisted.removed], ["revoked", true]);
  });
  await check("E11 fresh authentication re-enrolls without reviving the original binding", async () => {
    const recovered = await login(member, saved.copy(), true);
    assert.deepEqual(await settingsViewer(recovered), { status: 200, uid: memberId });
    const recoveredSdk = sdk(recovered, "recovered-login");
    const result = await register(recoveredSdk.devices, memberId, deviceB);
    assert.equal(result.kind, "registered");
    assert.notEqual(result.device.generation, before.generation);
    assert.equal((await probe()).kind, "device-revoked");
    const logoutJar = recovered.copy();
    const page = await requestOrdinary(recovered, settings);
    const offered = /href=["']([^"']*member\.php\?mod=logging(?:&amp;|&)action=logout(?:&amp;|&)formhash=[a-f0-9]{8})["']/i.exec(page.body);
    assert.ok(offered, "Expected the ordinary sign-out link");
    await requestOrdinary(recovered, `/${offered[1].replaceAll("&amp;", "&").replace(/^\//, "")}`);
    denied(await requestOrdinary(logoutJar, settings));
    assert.equal(inspect().find(row => row.generation === result.device.generation).state, "ended");
    assert.deepEqual(await settingsViewer(a), { status: 200, uid: memberId });
  });
  await check("E12 expired managed credentials and an unavailable authority refuse access", async () => {
    assert.deepEqual(inspect("expire", foreign.generation), { expired: 1 });
    denied(await requestOrdinary(d, settings));
    assert.deepEqual(inspect("offline"), { offline: true });
    try {
      assert.equal((await requestOrdinary(a, settings)).status, 503);
      assert.equal((await first.devices.listDevices(memberId, native)).kind, "unavailable");
    } finally {
      assert.deepEqual(inspect("online"), { online: true });
    }
    assert.deepEqual(await settingsViewer(a), { status: 200, uid: memberId });
  });
  persisted = inspect();
  await check("E18 no TSDMApp dispatch", () => assert.equal(appAttempts, 0));
} finally {
  console.log(JSON.stringify({ archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    observations, nativeSDKRequests: history.length, appAttempts, trace: history, ordinary, persisted }, null, 2));
  forum.close();
}
