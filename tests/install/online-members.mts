import assert from "node:assert/strict";
import { createMemberClient, type MemberRequest, type HostResponse,
  type OnlineMembersFailure, type OnlineMembersQuery, type OnlineMembersResult } from "tsdm-sdk";

const origin = "https://controlled.example.invalid";
const options = { accountId: "34", scope: "members" } as const satisfies OnlineMembersQuery;
const statusURL = origin + "/plugin.php?id=tsdmapp%3Aapi&action=status";
const listURL = origin + "/plugin.php?id=tsdmapp%3Aapi&action=online&scope=members";
const status = { ok: 1, api: 1, version: "4.2.0", uid: 34, online: 1 };
const page = { ok: 1, uid: 34, type: "online", schema: 79, scope: "members", page: 1,
  perpage: 50, has_more: 0, members: [] };
const fixture = (body: unknown, status = 200): HostResponse => ({
  url: "", status, contentType: "application/json", redirect: "none", body: JSON.stringify(body),
});
const observed: Record<string, unknown> = {};
const get = (url: string) => ({ url, request: { method: "GET", fresh: true, effect: false, session: "fixture-login" } });

function controlled(responses: readonly (HostResponse | (() => HostResponse))[], continuity: string | null = "fixture-login") {
  const requests: { url: string; request: MemberRequest }[] = [];
  const member = createMemberClient({ origin, session: () => continuity, transport: {
    async request(url, request) {
      const responder = responses[requests.length];
      requests.push({ url, request });
      assert.ok(responder, "Unexpected dispatch");
      const response = typeof responder === "function" ? responder() : responder;
      return { ...response, url: response.url || url };
    },
  } });
  return { member, requests, useSession(next: string | null) { continuity = next; } };
}

const empty = controlled([fixture(status), fixture(page)]);
const result: OnlineMembersResult = await empty.member.readOnlineMembers(options);
assert.deepEqual(result, {
  kind: "online-members", scope: "members", accountId: "34", page: 1, perPage: 50, nextPage: null,
  total: null, counts: { members: null, guests: null, invisible: null }, seeInvisible: null, members: [],
});
assert.deepEqual(empty.requests, [get(statusURL), get(listURL)]);
observed["qualified empty page with unknown fields"] = { result, requests: empty.requests };

const row = { uid: 204, username: "Fictional Birch", groupid: 10, grouptitle: "Member",
  lastactivity: 1794534100, invisible: 0 };
const hidden = { uid: 205, username: "Fictional Ash", invisible: 1 };
const paged = controlled([
  fixture(status), fixture({ ...page, members: [row], has_more: 1, total: 4, see_invisible: 0,
    counts: { members: 400, guests: null, invisible: 7 } }),
  fixture(status), fixture({ ...page, members: [{ uid: "206", username: "Fictional Elm" }], page: 2,
    counts: { guests: 0 } }),
]);
const first = await paged.member.readOnlineMembers({ accountId: "34" });
assert.deepEqual(first, {
  kind: "online-members", scope: "members", accountId: "34", page: 1, perPage: 50, nextPage: 2,
  total: 4, counts: { members: 400, guests: null, invisible: null }, seeInvisible: false,
  members: [{ id: "204", name: "Fictional Birch", groupId: "10", groupTitle: "Member",
    lastActivity: 1794534100, invisible: false }],
});
assert.equal(first.kind, "online-members");
assert.equal(first.nextPage, 2);
const second = await paged.member.readOnlineMembers({ ...options, page: first.nextPage });
assert.deepEqual(second, {
  kind: "online-members", scope: "members", accountId: "34", page: 2, perPage: 50, nextPage: null,
  total: null, counts: { members: null, guests: 0, invisible: null }, seeInvisible: null,
  members: [{ id: "206", name: "Fictional Elm", groupId: null, groupTitle: null, lastActivity: null, invisible: null }],
});
assert.deepEqual(paged.requests, [statusURL, listURL, statusURL, listURL + "&page=2"].map(get));
observed["first and subsequent pages use fresh status and independent counts"] = { first, second, requests: paged.requests };

const privileged = controlled([fixture(status), fixture({ ...page, see_invisible: 1,
  counts: { members: 80, guests: 30, invisible: 4 }, total: 81, members: [row, hidden] })]);
const visible = await privileged.member.readOnlineMembers(options);
assert.equal(visible.kind, "online-members");
assert.equal(visible.seeInvisible, true);
assert.equal(visible.total, 81);
assert.deepEqual(visible.counts, { members: 80, guests: 30, invisible: 4 });
assert.deepEqual(visible.members.map(({ id, invisible }) => ({ id, invisible })), [
  { id: "204", invisible: false }, { id: "205", invisible: true },
]);
assert.deepEqual(privileged.requests, [get(statusURL), get(listURL)]);
observed["explicit viewer permission exposes invisible rows and count"] = { result: visible, requests: privileged.requests };

for (const [name, fields] of [
  ["invisible row for ordinary viewer", { see_invisible: 0, members: [hidden] }],
  ["invisible row with unknown permission", { members: [hidden] }],
  ["malformed row in an otherwise valid page", { members: [row, { uid: 205 }] }],
  ["duplicate row identity", { members: [row, row] }],
  ["invalid member group", { members: [{ ...row, groupid: -1 }] }],
  ["invalid group title", { members: [{ ...row, grouptitle: 10 }] }],
  ["invalid last activity", { members: [{ ...row, lastactivity: -1 }] }],
  ["invalid row visibility", { members: [{ ...row, invisible: "1" }] }],
  ["invalid viewer permission flag", { see_invisible: true }],
  ["invalid optional total", { total: -1 }],
  ["invalid count", { counts: { members: 0.1 } }],
  ["invalid counts container", { counts: [] }],
  ["invalid per-page value", { perpage: 0 }],
  ["missing paging information", { has_more: undefined }],
  ["more pages without rows", { has_more: 1 }],
  ["more rows than page size", { perpage: 1, members: [row, { ...row, uid: 205 }] }],
  ["missing member list", { members: undefined }],
] as const) {
  const host = controlled([fixture(status), fixture({ ...page, ...fields })]);
  const result = await host.member.readOnlineMembers(options);
  assert.deepEqual(result, { kind: "incomplete", phase: "list" }, name);
  assert.deepEqual(host.requests, [get(statusURL), get(listURL)], name);
  observed[name] = { result, requests: host.requests };
}

for (const [name, override, kind] of [
  ["capability missing", { online: undefined }, "unavailable"],
  ["capability disabled", { online: 0 }, "unavailable"],
  ["invalid capability flag", { online: "1" }, "invalid-response"],
  ["missing status version", { version: undefined }, "invalid-response"],
  ["missing status API", { api: undefined }, "invalid-response"],
  ["missing status viewer", { uid: undefined }, "invalid-response"],
  ["different status viewer", { uid: 35 }, "session-changed"],
  ["guest status viewer", { uid: 0 }, "login"],
] as const) {
  const host = controlled([fixture({ ...status, ...override })]);
  const result = await host.member.readOnlineMembers(options);
  assert.deepEqual(result, { kind, phase: "capability" }, name);
  assert.deepEqual(host.requests, [get(statusURL)], name);
  observed[name] = { result, requests: host.requests };
}

for (const [name, override, kind] of [
  ["missing list viewer", { uid: undefined }, "invalid-response"],
  ["different list viewer", { uid: 35 }, "session-changed"],
  ["wrong list scope", { scope: "friends" }, "invalid-response"],
  ["wrong list page", { page: 2 }, "invalid-response"],
  ["missing list page", { page: undefined }, "invalid-response"],
  ["wrong list schema", { schema: 78 }, "invalid-response"],
  ["wrong list type", { type: "other" }, "invalid-response"],
] as const) {
  const host = controlled([fixture({ ...status, uid: "34" }), fixture({ ...page, ...override })]);
  const result = await host.member.readOnlineMembers(options);
  assert.deepEqual(result, { kind, phase: "list" }, name);
  assert.deepEqual(host.requests, [get(statusURL), get(listURL)], name);
  observed[name] = { result, requests: host.requests };
}

const html = (status: number, headers?: HostResponse["headers"]): HostResponse => ({
  url: "", status, contentType: "text/html", redirect: "none", body: "<title>Just a moment</title>",
  ...(headers && { headers }),
});
const interrupted: readonly [string, HostResponse | (() => HostResponse), OnlineMembersFailure["kind"],
  OnlineMembersFailure["diagnostics"]?][] = [
  ["403 challenge", html(403, { "CF-Mitigated": "challenge", "CF-Ray": "1122334455667788-HKG" }),
    "site-challenge", { requestId: "1122334455667788-HKG" }],
  ["503 challenge", html(503, { "cf-mitigated": ["challenge"], "Retry-After": "12" }),
    "site-challenge", { retryAfter: { kind: "delay", seconds: 12 } }],
  ["429", html(429, { "Cf-Ray": "2211334455667788-HKG", "Retry-After": "6" }), "rate-limited",
    { requestId: "2211334455667788-HKG", retryAfter: { kind: "delay", seconds: 6 } }],
  ["429 without metadata", html(429), "rate-limited"],
  ["plain 403", html(403), "refused"],
  ["plain 503", html(503), "invalid-response"],
  ["HTTP 404", html(404), "unavailable"],
  ["malformed success response", html(200), "invalid-response"],
  ["structured login", fixture({ ok: 0, error: "login" }), "login"],
  ["structured busy", fixture({ ok: 0, error: "busy" }), "rate-limited"],
  ["structured busy with metadata", { ...fixture({ ok: 0, error: "busy" }),
    headers: { "Retry-After": "3", "Cf-Ray": "1122334455667788-HKG" } }, "rate-limited",
    { requestId: "1122334455667788-HKG", retryAfter: { kind: "delay", seconds: 3 } }],
  ["structured permission", fixture({ ok: 0, error: "permission" }), "refused"],
  ["structured unsupported", fixture({ ok: 0, error: "action" }), "unavailable"],
  ["wrong URL with challenge", { ...html(403, { "cf-mitigated": "challenge" }), url: origin + "/other.php" },
    "invalid-response"],
  ["followed response with challenge", { ...html(403, { "cf-mitigated": "challenge" }), redirect: "followed" },
    "invalid-response"],
  ["network failure", () => { throw new Error("Synthetic loss"); }, "network"],
];
for (const phase of ["capability", "list"] as const) {
  for (const [name, reply, kind, diagnostics] of interrupted) {
    const host = controlled(phase === "capability" ? [reply] : [
      { ...fixture(status), headers: { "cf-ray": "9999999999999999-HKG", "retry-after": "999" } }, reply,
    ]);
    const result = await host.member.readOnlineMembers(options);
    assert.deepEqual(result, { kind, phase, ...(diagnostics && { diagnostics }) }, `${phase} ${name}`);
    assert.deepEqual(host.requests, (phase === "capability" ? [statusURL] : [statusURL, listURL]).map(get));
    observed[`${phase} ${name}`] = { result, requests: host.requests };
  }
  const afterReplacement = (): HostResponse => {
    replaced.useSession("renewed-login");
    return fixture(phase === "capability" ? status : page);
  };
  const replaced = controlled(phase === "capability" ? [afterReplacement] : [fixture(status), afterReplacement]);
  const result = await replaced.member.readOnlineMembers(options);
  assert.deepEqual(result, { kind: "session-changed", phase });
  assert.deepEqual(replaced.requests, (phase === "capability" ? [statusURL] : [statusURL, listURL]).map(get));
  observed[`continuity replaced during ${phase}`] = { result, requests: replaced.requests };
}

for (const [name, input, continuity, kind] of [
  ["guest without session", options, null, "login"],
  ["invalid page", { ...options, page: 0 }, "fixture-login", "invalid-input"],
  ["invalid account", { ...options, accountId: "0" }, "fixture-login", "invalid-input"],
] as const) {
  const host = controlled([], continuity);
  const result = await host.member.readOnlineMembers(input);
  assert.deepEqual(result, { kind, phase: "input" }, name);
  assert.deepEqual(host.requests, []);
  observed[name] = { result, requests: host.requests };
}
const invalidScope = controlled([]);
// @ts-expect-error this release supports only the paginated members scope
const invalidScopeResult = await invalidScope.member.readOnlineMembers({ ...options, scope: "friends" });
assert.deepEqual(invalidScopeResult, { kind: "invalid-input", phase: "input" });
assert.deepEqual(invalidScope.requests, []);
observed["unsupported input scope"] = { result: invalidScopeResult, requests: invalidScope.requests };

console.log(JSON.stringify(observed));
