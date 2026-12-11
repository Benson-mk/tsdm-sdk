import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createProfileClient } from "tsdm-sdk";

// Failures exercised before implementing the extension:
// App fallback, cross-client or shifted-session writes, bad form/window, account
// mix-up, invalid method or data, size/encoding loss, lost receipt, and racing
// creates or replacements overwriting a winner. Seeded data needs exact revision continuity.
const [archive, endpoint] = process.argv.slice(2);
assert.ok(archive);
assert.match(endpoint, /^http:\/\/127\.0\.0\.1:[1-9]\d*$/);
const origin = "https://forum.test";
const route = "/plugin.php?id=forum_sync%3Adocument";
const appAttempts = [];
const trace = [];

async function request(account, method, fields, { contentType, referer } = {}) {
  const headers = { cookie: `lab_session=${account}` };
  if (fields !== undefined) headers["content-type"] = contentType ?? "application/x-www-form-urlencoded";
  if (referer) headers.referer = referer;
  const response = await fetch(endpoint + route, { method, headers, body: fields, redirect: "manual" });
  trace.push({ account, method, status: response.status });
  assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/);
  assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/);
  const body = await response.text();
  return { status: response.status, body, contentType: response.headers.get("content-type") };
}

function sdk(account) {
  let continuity = `lab:${account}`;
  let loseWrite = false;
  const client = createProfileClient({ origin, session: () => continuity, transport: {
    async request(url, options) {
      if (url !== origin + route) {
        appAttempts.push(url);
        throw new Error("The App API is disabled in this bench");
      }
      assert.equal(options.fresh, true);
      assert.equal(options.session, continuity);
      assert.equal(options.effect, options.method === "POST");
      if (options.method === "POST") assert.equal(options.contentType, "application/x-www-form-urlencoded");
      const answer = await request(account, options.method, options.body, options);
      if (loseWrite && options.method === "POST") {
        loseWrite = false;
        throw new Error("Simulated loss after the forum answered");
      }
      return { ...answer, redirect: "none", url };
    },
  } });
  return {
    download: (uid) => client.downloadSync(uid, { representation: "native" }),
    upload: client.uploadSync,
    rotate: () => { continuity += ":changed"; },
    loseNextResponse: () => { loseWrite = true; },
  };
}

const member = "101";
const first = sdk("first");
const second = sdk("second");
const other = sdk("other");
const guest = sdk("guest");
const [empty, emptyAgain] = await Promise.all([first.download(member), second.download(member)]);
assert.deepEqual(appAttempts, [], "The native operation attempted the App API");
assert.deepEqual(empty, { kind: "sync-document", memberId: member, updated: 0, data: null, maxBytes: 65536 });
assert.deepEqual(emptyAgain, empty);
assert.equal((await guest.download(member)).kind, "login-required");
assert.equal((await other.download(member)).kind, "session-changed");
const another = await other.download("102");
assert.equal(another.data, null);
assert.equal(another.updated, 0);
const sentBeforeInvalid = trace.length;
assert.equal((await second.upload(empty, "foreign snapshot")).kind, "invalid");
assert.equal((await first.upload(empty, "字".repeat(21846))).kind, "too-large");
assert.equal((await first.upload(empty, "\uD800")).kind, "invalid");
assert.equal(trace.length, sentBeforeInvalid);

async function race(left, right, firstData, secondData) {
  const results = await Promise.all([first.upload(left, firstData), second.upload(right, secondData)]);
  assert.deepEqual(results.map(({ kind }) => kind).sort(), ["conflict", "uploaded"]);
  const winner = results.findIndex(({ kind }) => kind === "uploaded");
  assert.equal(results[winner].updated, left.updated + 1);
  const data = winner === 0 ? firstData : secondData;
  assert.deepEqual(results[1 - winner], { kind: "conflict", updated: results[winner].updated, data });
  const seen = await second.download(member);
  assert.equal(seen.updated, results[winner].updated);
  assert.equal(seen.data, data);
  return seen.updated;
}

let revision = await race(empty, emptyAgain, '   文書 \" \' \\ 🚀\u0000\r\n&=+%  ', "résumé 这是另一份文档");
for (let round = 0; round < 8; round++) {
  const [left, right] = await Promise.all([first.download(member), second.download(member)]);
  assert.equal(left.updated, revision);
  assert.equal(right.updated, revision);
  revision = await race(left, right, `first \u0000 ${round} 文書`, `second ${round} 🍵`);
}
assert.equal((await first.upload(empty, "replayed once-consumed form")).kind, "invalid");
const changing = await first.download(member);
first.rotate();
assert.equal((await first.upload(changing, "old host session")).kind, "session-changed");

const maximum = "字".repeat(21845) + "\u0000";
assert.equal(Buffer.byteLength(maximum), 65536);
const exact = await second.download(member);
assert.deepEqual(await second.upload(exact, maximum), { kind: "uploaded", updated: ++revision });
assert.equal((await first.download(member)).data, maximum);

const pending = await second.download(member);
second.loseNextResponse();
assert.equal((await second.upload(pending, "")).kind, "uncertain");
assert.equal((await second.upload(pending, "unexpected retransmit")).kind, "invalid");
const cleared = await first.download(member);
assert.equal(cleared.data, "");
assert.equal(cleared.updated, ++revision);
assert.equal((await other.download("102")).data, null);

const migrated = sdk("migrated");
const imported = await migrated.download("104");
assert.equal(imported.updated, 1700000123);
assert.equal(imported.data, "imported résumé 文書");
assert.deepEqual(await migrated.upload(imported, "updated 文書"), { kind: "uploaded", updated: 1700000124 });
assert.equal((await migrated.download("104")).data, "updated 文書");

const wire = async (account, method, fields, opts) => {
  const response = await request(account, method, fields?.toString(), opts);
  return [response.status, JSON.parse(response.body)];
};
const [, current] = await wire("first", "GET");
const form = (data, hash = current.formhash) => new URLSearchParams({ formhash: hash, base_updated: String(revision), data });
assert.deepEqual(await wire("first", "POST", form("bad hash", "00000000")), [403, { ok: 0, uid: 101, error: "formhash" }]);
assert.deepEqual(await wire("other", "POST", form("other member's form")), [403, { ok: 0, uid: 102, error: "formhash" }]);
assert.deepEqual(await wire("first", "POST", form("wrong origin"), { referer: "https://example.test/" }), [403, { ok: 0, uid: 101, error: "formhash" }]);
assert.deepEqual(await wire("first", "POST", form("字".repeat(21846))), [413, { ok: 0, uid: 101, error: "size", max_bytes: 65536 }]);
for (const malformed of [
  `${form("extra UID")}&uid=102`,
  `${form("duplicate")}&data=duplicate`,
  `formhash=${current.formhash}&base_updated=00&data=no`,
  `formhash=${current.formhash}&base_updated=9007199254740992&data=no`,
  `formhash=${current.formhash}&base_updated=${revision}&data=%FF`,
  `formhash=${current.formhash}&base_updated=${revision}&data=%A`,
]) {
  assert.deepEqual(await wire("first", "POST", malformed), [400, { ok: 0, uid: 101, error: "input" }]);
}
assert.deepEqual(await wire("first", "POST", form("wrong encoding"), { contentType: "text/plain" }), [415, { ok: 0, uid: 101, error: "content_type" }]);
assert.deepEqual(await wire("first", "PUT", form("wrong method")), [405, { ok: 0, uid: 101, error: "method" }]);
assert.equal((await first.download(member)).updated, revision);
assert.equal((await first.download(member)).data, "");
assert.deepEqual(appAttempts, []);
console.log(JSON.stringify({
  archiveSHA256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
  concurrentCreates: 1,
  concurrentReplacements: 8,
  finalRevision: revision,
  appRequests: appAttempts.length,
  requests: trace.length,
  statuses: Object.fromEntries([...new Set(trace.map(({status}) => status))].sort().map(status => [status, trace.filter(entry => entry.status === status).length])),
}, null, 2));
