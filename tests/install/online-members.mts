import assert from "node:assert/strict";
import { createMemberClient, type MemberRequest, type HostResponse,
  type OnlineMembersFailure, type OnlineMembersQuery, type OnlineMembersResult, type OnlineMembersSelection } from "tsdm-sdk";

const origin = "https://controlled.example.invalid";
const options = { accountId: "34", scope: "members" } as const satisfies OnlineMembersQuery;
const statusURL = origin + "/plugin.php?id=tsdmapp%3Aapi&action=status";
const listURL = origin + "/plugin.php?id=tsdmapp%3Aapi&action=online&scope=members";
const status = { ok: 1, api: 1, version: "4.2.0", uid: 34, actions: ["status", "online"], online: 1 };
const page = { ok: 1, uid: 34, type: "online", schema: 79, scope: "members", page: 1,
  perpage: 50, has_more: 0, members: [] };
const fixture = (body: unknown, status = 200): HostResponse => ({
  url: "", status, contentType: "application/json", redirect: "none", body: JSON.stringify(body),
});
const observed: Record<string, unknown> = {};
const get = (url: string) => ({ url, request: { method: "GET", fresh: true, effect: false, session: "fixture-login" } });

function controlled(
  responses: readonly (HostResponse | (() => HostResponse | Promise<HostResponse>))[],
  continuity: string | null = "fixture-login",
) {
  const requests: { url: string; request: MemberRequest }[] = [];
  const member = createMemberClient({ origin, session: () => continuity, transport: {
    async request(url, request) {
      const responder = responses[requests.length];
      requests.push({ url, request });
      assert.ok(responder, "Unexpected dispatch");
      const response = typeof responder === "function" ? await responder() : responder;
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
    total: 3, counts: { guests: 0 } }),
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
  total: 3, counts: { members: null, guests: 0, invisible: null }, seeInvisible: null,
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
  ["continuation contradicts visible total", { members: [row], total: 1, has_more: 1 }],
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
  ["online flag outside a status advertisement", { actions: undefined }, "unavailable"],
  ["non-array action advertisement", { actions: "online" }, "unavailable"],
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

for (const [phase, fields, kind] of [
  ["capability", { uid: 35 }, "session-changed"],
  ["list", { uid: 35 }, "session-changed"],
  ["list", { uid: 34, scope: "friends" }, "invalid-response"],
  ["list", { uid: 34, scope: "members", page: 2 }, "invalid-response"],
] as const) {
  const response = { ...fixture({ ok: 0, error: "busy", ...fields }),
    headers: { "retry-after": "3", "cf-ray": "abcdef-HKG" } };
  const host = controlled(phase === "capability" ? [response] : [fixture(status), response]);
  const result = await host.member.readOnlineMembers(options);
  assert.deepEqual(result, { kind, phase });
  assert.deepEqual(host.requests, (phase === "capability" ? [statusURL] : [statusURL, listURL]).map(get));
  observed[`${phase} busy: ${JSON.stringify(fields)}`] = { result, requests: host.requests };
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
// @ts-expect-error unknown scopes are excluded from the public query
const invalidScopeResult = await invalidScope.member.readOnlineMembers({ ...options, scope: "everyone" });
assert.deepEqual(invalidScopeResult, { kind: "invalid-input", phase: "input" });
assert.deepEqual(invalidScope.requests, []);
observed["unsupported input scope"] = { result: invalidScopeResult, requests: invalidScope.requests };

const scopeURL = origin + "/plugin.php?id=tsdmapp%3Aapi&action=online&scope=";
const selectedPage = { ok: 1, uid: 34, type: "online", schema: 79, scope: "uids", members: [row] };
const ids = ["204", "205"];
const mutationQuery = { accountId: "34", scope: "uids", uids: ids } as const satisfies OnlineMembersQuery;
const mutation = controlled([async () => { await Promise.resolve(); return fixture(status); }, fixture(selectedPage)]);
const pending = mutation.member.readOnlineMembers(mutationQuery);
ids.splice(0, ids.length, ...Array.from({ length: 101 }, () => "999"));
const snapshot = await pending;
assert.deepEqual(snapshot, {
  kind: "online-members", scope: "uids", accountId: "34",
  counts: { members: null, guests: null, invisible: null }, seeInvisible: null,
  members: [{ id: "204", name: "Fictional Birch", groupId: "10", groupTitle: "Member",
    lastActivity: 1794534100, invisible: false }],
});
assert.deepEqual(mutation.requests, [statusURL, scopeURL + "uids&uids=204%2C205"].map(get));
observed["selected IDs are snapshotted before awaiting status"] = { result: snapshot, requests: mutation.requests };

const originalSelection = ["204"];
const mutatedList = controlled([fixture(status), async () => {
  await Promise.resolve();
  originalSelection.push("999");
  return fixture({ ...selectedPage, members: [row, { ...row, uid: 999 }] });
}]);
const mismatchedSelection = await mutatedList.member.readOnlineMembers({ ...mutationQuery, uids: originalSelection });
assert.deepEqual(mismatchedSelection, { kind: "invalid-response", phase: "list" });
assert.deepEqual(mutatedList.requests, [statusURL, scopeURL + "uids&uids=204"].map(get));
observed["membership is checked against the original selection during list mutation"] = {
  result: mismatchedSelection, requests: mutatedList.requests,
};

const hundred = Array.from({ length: 100 }, (_, index) => String(200 + index));
const bounded = controlled([fixture(status), fixture(selectedPage)]);
const batch: OnlineMembersSelection | OnlineMembersFailure = await bounded.member.readOnlineMembers({
  ...mutationQuery, uids: hundred,
});
assert.equal(batch.kind, "online-members");
assert.equal(batch.scope, "uids");
assert.deepEqual(batch.members.map(({ id }) => id), ["204"]);
assert.deepEqual(bounded.requests, [statusURL, scopeURL + "uids&uids=" + encodeURIComponent(hundred.join(","))].map(get));
observed["100 positive IDs use one list request and can return a subset"] = { result: batch, requests: bounded.requests };

const sparse = new Array<string>(2);
sparse[1] = "204";
for (const [name, uids] of [
  ["empty batch", []], ["101 IDs", [...hundred, "300"]],
  ["101 repeated IDs", Array.from({ length: 101 }, () => "204")],
  ["zero UID", ["204", "0"]], ["negative UID", ["-1"]], ["signed UID", ["+1"]],
  ["padded UID", ["0204"]], ["decimal UID", ["2.5"]], ["comma in UID", ["204,205"]],
  ["blank UID", [" "]], ["sparse batch", sparse],
] as const) {
  const host = controlled([]);
  const result = await host.member.readOnlineMembers({ ...mutationQuery, uids });
  assert.deepEqual(result, { kind: "invalid-input", phase: "input" }, name);
  assert.deepEqual(host.requests, [], name);
  observed[name] = { result, requests: host.requests };
}

const duplicateRequest = controlled([fixture(status), fixture(selectedPage)]);
const distinctReply = await duplicateRequest.member.readOnlineMembers({ ...mutationQuery, uids: ["204", "204"] });
assert.equal(distinctReply.kind, "online-members");
assert.deepEqual(duplicateRequest.requests, [statusURL, scopeURL + "uids&uids=204%2C204"].map(get));
observed["repeated input IDs count toward the bound and retain their wire order"] = {
  result: distinctReply, requests: duplicateRequest.requests,
};

const unpaged = controlled([]);
// @ts-expect-error a selected-ID query cannot carry a page
const invalidPageOnSelection = await unpaged.member.readOnlineMembers({ ...mutationQuery, uids: ["204"], page: 1 });
// @ts-expect-error a selected-ID query requires an ID list
const missingIds = await unpaged.member.readOnlineMembers({ accountId: "34", scope: "uids" });
// @ts-expect-error SDK member IDs use decimal strings
const numberId = await unpaged.member.readOnlineMembers({ ...mutationQuery, uids: [204] });
for (const result of [invalidPageOnSelection, missingIds, numberId]) {
  assert.deepEqual(result, { kind: "invalid-input", phase: "input" });
}
assert.deepEqual(unpaged.requests, []);
observed["public selected-query shape and runtime guards agree"] = { result: invalidPageOnSelection, requests: unpaged.requests };

const friendsQuery = { accountId: "34", scope: "friends" } as const satisfies OnlineMembersQuery;
const friends = controlled([fixture(status), fixture({ ...selectedPage, scope: "friends", see_invisible: 1,
  counts: { invisible: 5 }, members: [hidden] })]);
const friendsResult: OnlineMembersSelection | OnlineMembersFailure = await friends.member.readOnlineMembers(friendsQuery);
assert.equal(friendsResult.kind, "online-members");
assert.equal(friendsResult.scope, "friends");
assert.equal(friendsResult.seeInvisible, true);
assert.equal(friendsResult.counts.invisible, 5);
assert.deepEqual(friendsResult.members.map(({ id, invisible }) => ({ id, invisible })), [{ id: "205", invisible: true }]);
// @ts-expect-error a non-paginated result exposes no continuation
assert.equal(friendsResult.nextPage, undefined);
assert.deepEqual(friends.requests, [statusURL, scopeURL + "friends"].map(get));
observed["friends uses the non-paginated view and qualified permission"] = { result: friendsResult, requests: friends.requests };

for (const [query, url] of [
  [friendsQuery, scopeURL + "friends"],
  [{ ...mutationQuery, uids: ["204", "205"] }, scopeURL + "uids&uids=204%2C205"],
] as const) {
  const listed = { ...selectedPage, scope: query.scope };
  const host = controlled([fixture(status), fixture({ ...listed, members: [] })]);
  const result = await host.member.readOnlineMembers(query);
  assert.deepEqual(result, { kind: "online-members", scope: query.scope, accountId: "34",
    counts: { members: null, guests: null, invisible: null }, seeInvisible: null, members: [] });
  assert.deepEqual(host.requests, [statusURL, url].map(get));
  observed[`${query.scope} qualified empty with unknown visibility`] = { result, requests: host.requests };

  const checks: readonly [string, "capability" | "list", HostResponse, OnlineMembersFailure["kind"],
    OnlineMembersFailure["diagnostics"]?][] = [
    ["online flag outside a status advertisement", "capability", fixture({ ...status, actions: undefined }), "unavailable"],
    ["capability missing", "capability", fixture({ ...status, online: 0 }), "unavailable"],
    ["capability viewer missing", "capability", fixture({ ...status, uid: undefined }), "invalid-response"],
    ["capability wrong viewer", "capability", fixture({ ...status, uid: 35 }), "session-changed"],
    ["capability wrong origin", "capability", { ...fixture(status), url: "https://elsewhere.invalid/status" }, "invalid-response"],
    ["capability challenge", "capability", html(503, { "cf-mitigated": "challenge", "cf-ray": "1122334455667788-HKG" }),
      "site-challenge", { requestId: "1122334455667788-HKG" }],
    ["list viewer missing", "list", fixture({ ...listed, uid: undefined }), "invalid-response"],
    ["list wrong viewer", "list", fixture({ ...listed, uid: 35 }), "session-changed"],
    ["list scope missing", "list", fixture({ ...listed, scope: undefined }), "invalid-response"],
    ["list wrong scope", "list", fixture({ ...listed, scope: query.scope === "friends" ? "uids" : "friends" }), "invalid-response"],
    ["list wrong URL", "list", { ...fixture(listed), url: scopeURL + "members" }, "invalid-response"],
    ["list redirected", "list", { ...fixture(listed), redirect: "opaque" }, "invalid-response"],
    ["list rate limit", "list", html(429, { "Retry-After": "5", "Cf-Ray": "2233445566778899-HKG" }),
      "rate-limited", { requestId: "2233445566778899-HKG", retryAfter: { kind: "delay", seconds: 5 } }],
    ["malformed row", "list", fixture({ ...listed, members: [{ uid: 204 }] }), "incomplete"],
    ["unqualified invisible row", "list", fixture({ ...listed, members: [hidden] }), "incomplete"],
    ["unqualified continuation", "list", fixture({ ...listed, has_more: 1 }), "incomplete"],
    ["unexpected subsequent page", "list", fixture({ ...listed, page: 2 }), "incomplete"],
  ];
  for (const [name, phase, reply, kind, diagnostics] of checks) {
    const host = controlled(phase === "capability" ? [reply] : [fixture(status), reply]);
    const result = await host.member.readOnlineMembers(query);
    assert.deepEqual(result, { kind, phase, ...(diagnostics && { diagnostics }) }, name);
    assert.deepEqual(host.requests, (phase === "capability" ? [statusURL] : [statusURL, url]).map(get), name);
    observed[`${query.scope} ${name}`] = { result, requests: host.requests };
  }
  for (const phase of ["capability", "list"] as const) {
    const replace = () => {
      host.useSession("renewed-login");
      return fixture(phase === "capability" ? status : listed);
    };
    const host = controlled(phase === "capability" ? [replace] : [fixture(status), replace]);
    const result = await host.member.readOnlineMembers(query);
    assert.deepEqual(result, { kind: "session-changed", phase });
    assert.deepEqual(host.requests, (phase === "capability" ? [statusURL] : [statusURL, url]).map(get));
    observed[`${query.scope} continuity changes during ${phase}`] = { result, requests: host.requests };
  }
}

const incompatibleOptions = controlled([]);
// @ts-expect-error friends is an unpaged scope
const friendsWithPage = await incompatibleOptions.member.readOnlineMembers({ ...friendsQuery, page: 1 });
// @ts-expect-error only the selected-UID scope uses an ID list
const friendsWithIds = await incompatibleOptions.member.readOnlineMembers({ ...friendsQuery, uids: ["204"] });
// @ts-expect-error only the selected-UID scope uses an ID list
const membersWithIds = await incompatibleOptions.member.readOnlineMembers({ ...options, uids: ["204"] });
for (const result of [friendsWithPage, friendsWithIds, membersWithIds]) {
  assert.deepEqual(result, { kind: "invalid-input", phase: "input" });
}
assert.deepEqual(incompatibleOptions.requests, []);
observed["scope-specific public fields and runtime guards agree"] = { result: friendsWithPage, requests: incompatibleOptions.requests };

console.log(JSON.stringify(observed));
