import assert from "node:assert/strict";
import { createNoticeClient, type HostResponse, type NoticeRequest, type ReadFailureDiagnostics, type UnreadNoticePoll } from "tsdm-sdk";

const origin = "https://controlled.example.invalid";
const session = { memberId: "34", continuity: "fixture-login" };
const since = 100;
const initial = origin + "/plugin.php?id=tsdmapp%3Aapi&action=notify&since=100&limit=200";
const observed: Record<string, unknown> = {};

function controlled(
  responses: readonly ((url: string) => HostResponse)[],
  currentSession = () => session,
) {
  const requests: { url: string; request: NoticeRequest }[] = [];
  const client = createNoticeClient({
    origin,
    session: currentSession,
    transport: {
      async request(url, request) {
        const respond = responses[requests.length];
        requests.push({ url, request });
        assert.ok(respond, "Unexpected dispatch");
        return respond(url);
      },
    },
  });
  return { client, requests };
}

for (const status of [403, 503]) {
  const { client, requests } = controlled([(url) => ({
    url, status, redirect: "none", contentType: "text/html", body: "<invalid JSON>",
    headers: { "CF-Mitigated": "challenge" },
  })]);
  const poll = await client.pollUnreadNotices({ since });
  assert.deepEqual(poll, {
    route: "regular", memberId: "34", rows: [], window: "unknown", accountCoverage: "unproven",
    stop: "site-challenge", forumUnreadCount: null, nextSince: since,
  });
  assert.deepEqual(requests, [{ url: initial, request: { fresh: true, session, method: "GET" } }]);
  observed[`challenge ${status}`] = { poll, requests };
}

const continuation = origin + "/plugin.php?id=tsdmapp%3Aapi&action=notify&limit=200&before=100_7";
const firstPage = {
  ok: 1, uid: 34, time: 160, formhash: "fixture-proof",
  has_more: 1, next: "100_7", counts: { notice: 3 },
  notices: [
    { id: 8, dateline: 120, new: 1, text: "Newest synthetic notice" },
    { id: 7, dateline: 100, new: 1, text: "At the inclusive boundary" },
  ],
};

const legacyResponse = (url: string, status: number): HostResponse => ({
  url, status, redirect: "none", contentType: "text/html", body: "<invalid JSON>",
});
const cases: {
  name: string;
  status: number;
  stop: UnreadNoticePoll["stop"];
  headers?: HostResponse["headers"];
  diagnostics?: ReadFailureDiagnostics;
  afterPage?: boolean;
  redirect?: HostResponse["redirect"];
  wrongURL?: boolean;
  payload?: Record<string, unknown>;
}[] = [
  { name: "plugin busy without UID", status: 200, stop: "rate-limited",
    payload: { ok: 0, error: "busy" }, headers: { "retry-after": "3", "cf-ray": "aaa-HKG" },
    diagnostics: { retryAfter: { kind: "delay", seconds: 3 }, requestId: "aaa-HKG" } },
  { name: "plugin busy continuation", status: 200, stop: "rate-limited", afterPage: true,
    payload: { ok: 0, error: "busy", uid: 34, action: "notify" },
    headers: { "retry-after": "4", "cf-ray": "bbb-HKG" },
    diagnostics: { retryAfter: { kind: "delay", seconds: 4 }, requestId: "bbb-HKG" } },
  { name: "plugin busy for another viewer", status: 200, stop: "session-changed", afterPage: true,
    payload: { ok: 0, error: "busy", uid: 35 }, headers: { "retry-after": "3", "cf-ray": "aaa-HKG" } },
  { name: "plugin busy for another action", status: 200, stop: "invalid-response",
    payload: { ok: 0, error: "busy", action: "seen" }, headers: { "retry-after": "3", "cf-ray": "aaa-HKG" } },
  { name: "legacy 403", status: 403, stop: "refused" },
  { name: "legacy 503", status: 503, stop: "invalid-response" },
  { name: "legacy 429", status: 429, stop: "rate-limited" },
  { name: "limited continuation", status: 429, stop: "rate-limited", afterPage: true,
    headers: { "rEtRy-AfTeR": [" 12 "], "CF-RaY": "aabbccdd00112233-HKG" },
    diagnostics: { retryAfter: { kind: "delay", seconds: 12 }, requestId: "aabbccdd00112233-HKG" } },
  { name: "challenged continuation", status: 503, stop: "site-challenge", afterPage: true,
    headers: { "cf-mitigated": ["challenge"], "Retry-After": "Sun, 06 Dec 2026 10:00:00 GMT" },
    diagnostics: { retryAfter: { kind: "date", at: "2026-12-06T10:00:00.000Z" } } },
  { name: "plain server error with retry guidance", status: 503, stop: "invalid-response",
    headers: { "Cf-Ray": "1122334455667788-HKG", "retry-after": "0" },
    diagnostics: { retryAfter: { kind: "delay", seconds: 0 }, requestId: "1122334455667788-HKG" } },
  { name: "plain refusal with request ID", status: 403, stop: "refused",
    headers: { "cf-ray": "2233445566778899-HKG", "retry-after": "12" },
    diagnostics: { requestId: "2233445566778899-HKG" } },
  { name: "repeated fields", status: 403, stop: "refused",
    headers: { "cf-mitigated": "challenge", "CF-Mitigated": "challenge", "CF-Ray": ["abc-HKG", "def-HKG"] } },
  { name: "coalesced or repeated values", status: 429, stop: "rate-limited",
    headers: { "cf-ray": "abc-HKG, def-HKG", "Retry-After": ["12", "12"] } },
  { name: "malformed field values", status: 429, stop: "rate-limited",
    headers: { "cf-ray": "abc-HKG\n", "Retry-After": "Tue, 31 Feb 2026 10:00:00 GMT" } },
  { name: "unsafe numeric delay", status: 429, stop: "rate-limited",
    headers: { "Retry-After": "9007199254740992" } },
  { name: "coalesced challenge marker", status: 503, stop: "invalid-response",
    headers: { "cf-mitigated": "challenge, challenge", "Retry-After": "12, 12" } },
  { name: "metadata on unqualified URL", status: 403, stop: "invalid-response", wrongURL: true,
    headers: { "cf-mitigated": "challenge", "cf-ray": "abc-HKG" } },
  { name: "metadata on followed redirect", status: 403, stop: "invalid-response", redirect: "followed",
    headers: { "cf-mitigated": "challenge", "cf-ray": "abc-HKG" } },
];

for (const test of cases) {
  const { client, requests } = controlled([
    ...(test.afterPage ? [(url: string): HostResponse => ({
      url, status: 200, redirect: "none", contentType: "application/json", body: JSON.stringify(firstPage),
      headers: { "cf-ray": "1111111111111111-HKG", "retry-after": "999" },
    })] : []),
    (url) => ({
      ...legacyResponse(test.wrongURL ? origin + "/other.php" : url, test.status),
      ...(test.payload && { contentType: "application/json", body: JSON.stringify(test.payload) }),
      ...(test.redirect && { redirect: test.redirect }),
      ...(test.headers && { headers: test.headers }),
    }),
  ]);
  const poll: UnreadNoticePoll = await client.pollUnreadNotices({ since, coverage: "account" });
  assert.equal(poll.stop, test.stop, test.name);
  assert.deepEqual(poll.diagnostics, test.diagnostics, test.name);
  assert.equal(Object.hasOwn(poll, "diagnostics"), test.diagnostics !== undefined, test.name);
  assert.deepEqual(poll.rows.map(({ id }) => id), test.afterPage ? ["8", "7"] : [], test.name);
  assert.equal(poll.window, test.afterPage ? "partial" : "unknown", test.name);
  assert.equal(poll.forumUnreadCount, test.afterPage ? 3 : null, test.name);
  assert.equal(poll.accountCoverage, "unproven", test.name);
  assert.equal(poll.nextSince, since, test.name);
  const acknowledgement = await client.acknowledgeAllUnreadNotices(poll);
  assert.deepEqual(acknowledgement, { kind: "not-dispatched" }, test.name);
  assert.deepEqual(requests, (test.afterPage ? [initial, continuation] : [initial]).map((url) => ({
    url, request: { fresh: true, session, method: "GET" },
  })), test.name);
  observed[test.name] = { poll, acknowledgement, requests };
}

const seen = origin + "/plugin.php?id=tsdmapp%3Aapi&action=seen";
const { client, requests } = controlled([
  (url) => ({
    url, status: 200, redirect: "none", contentType: "application/json",
    body: JSON.stringify({ ...firstPage, has_more: 0, next: "", counts: { notice: 2 } }),
  }),
  (url) => ({
    ...legacyResponse(url, 503),
    headers: { "cf-mitigated": "challenge", "cf-ray": "aabbccdd00112233-HKG" },
  }),
]);
const poll = await client.pollUnreadNotices({ since, coverage: "account" });
assert.equal(poll.accountCoverage, "exhausted");
const acknowledgement = await client.acknowledgeAllUnreadNotices(poll);
const duplicate = await client.acknowledgeAllUnreadNotices(poll);
assert.deepEqual(acknowledgement, { kind: "unknown-effect" });
assert.deepEqual(duplicate, { kind: "not-dispatched" });
assert.deepEqual(requests, [
  { url: initial, request: { fresh: true, session, method: "GET" } },
  { url: seen, request: { fresh: true, session, method: "POST", body: "formhash=fixture-proof&notice=160" } },
]);
observed["challenged acknowledgement"] = { poll, acknowledgement, duplicate, requests };

let current = session;
const switched = controlled([
  (url) => ({
    url, status: 200, redirect: "none", contentType: "application/json", body: JSON.stringify(firstPage),
  }),
  (url) => {
    current = { ...session, continuity: "fixture-relogin" };
    return { ...legacyResponse(url, 503), headers: { "cf-mitigated": "challenge", "cf-ray": "abc-HKG" } };
  },
], () => current);
const interrupted = await switched.client.pollUnreadNotices({ since, coverage: "account" });
assert.equal(interrupted.stop, "session-changed");
assert.equal(interrupted.diagnostics, undefined);
assert.equal(interrupted.nextSince, since);
assert.equal(interrupted.window, "partial");
assert.equal(interrupted.accountCoverage, "unproven");
assert.deepEqual(interrupted.rows.map(({ id }) => id), ["8", "7"]);
assert.deepEqual(switched.requests, [initial, continuation].map((url) => ({
  url, request: { fresh: true, session, method: "GET" },
})));
observed["session change takes precedence"] = { poll: interrupted, requests: switched.requests };

const retry = controlled([
  (url) => ({ ...legacyResponse(url, 403), headers: { "cf-mitigated": "challenge" } }),
  (url) => ({
    url, status: 200, redirect: "none", contentType: "application/json",
    body: JSON.stringify({ ok: 1, uid: 34, time: 160, notices: [], has_more: 0 }),
  }),
]);
const challenged = await retry.client.pollUnreadNotices({ since });
assert.equal(challenged.stop, "site-challenge");
assert.equal(retry.requests.length, 1);
const retried = await retry.client.pollUnreadNotices({ since: challenged.nextSince });
assert.equal(retried.stop, "exhausted");
assert.equal(retried.nextSince, 160);
assert.equal(retried.diagnostics, undefined);
assert.deepEqual(retry.requests, [initial, initial].map((url) => ({
  url, request: { fresh: true, session, method: "GET" },
})));
observed["deliberate fresh poll"] = { poll: challenged, retried, requests: retry.requests };

console.log(JSON.stringify(observed));
