import assert from "node:assert/strict";
import { createNoticeClient, type HostResponse, type NoticeRequest, type NoticeSession,
  type PollUnreadNoticesOptions } from "tsdm-sdk";

const origin = "https://controlled.example.invalid";
const session = { memberId: "34", continuity: "fixture-login" };
const regular = origin + "/plugin.php?id=tsdmapp%3Aapi&action=notify";
const quiet = origin + "/source/plugin/tsdmapp/poll.php?action=notify";
const initial = "&since=100&limit=200";
const next = "&limit=200&before=100_7";
const seen = origin + "/plugin.php?id=tsdmapp%3Aapi&action=seen";
const observed: Record<string, unknown> = {};
const first = {
  ok: 1, uid: 34, time: 160, formhash: "fixture-first", has_more: 1, next: "100_7",
  counts: { notice: 3 }, notices: [{ id: 8, dateline: 120, new: 1 }, { id: 7, dateline: 100, new: 1 }],
};
const last = {
  ok: 1, uid: 34, time: 175, formhash: "fixture-last", has_more: 0,
  notices: [{ id: 6, dateline: 90, new: 1 }],
};
const complete = { ...first, has_more: 0, next: "", counts: { notice: 2 } };
const json = (body: unknown, status = 200): HostResponse => ({
  url: "", redirect: "none", status, contentType: "application/json", body: JSON.stringify(body),
});

function controlled(responses: readonly (HostResponse | (() => HostResponse))[], initialSession: NoticeSession | null = session) {
  let current = initialSession;
  const requests: { url: string; request: NoticeRequest }[] = [];
  const client = createNoticeClient({
    origin,
    session: () => current,
    transport: {
      async request(url, request) {
        const response = responses[requests.length];
        requests.push({ url, request });
        assert.ok(response, "Unexpected dispatch");
        const result = typeof response === "function" ? response() : response;
        return { ...result, url: result.url || url };
      },
    },
  });
  return { client, requests, useSession(value: NoticeSession | null) { current = value; } };
}
const get = (url: string) => ({ url, request: { fresh: true, session, method: "GET" } });

for (const [name, policy, route, url] of [
  ["default regular", undefined, "regular", regular],
  ["explicit regular", "regular", "regular", regular],
  ["strict quiet", "quiet-required", "quiet", quiet],
  ["quiet with permission uses quiet when available", "quiet-with-fallback", "quiet", quiet],
] as const) {
  const host = controlled([json(complete)]);
  const poll = await host.client.pollUnreadNotices({ since: 100, policy });
  assert.deepEqual(host.requests, [get(url + initial)], name);
  assert.equal(poll.route, route, name);
  assert.equal(poll.stop, "exhausted", name);
  observed[name] = { poll, requests: host.requests };
}

const html = (status: number, body: string): HostResponse => ({
  url: "", redirect: "none", status, contentType: "text/html", body,
});
const missing = html(404, "<h1>Script not found</h1>");
const action = json({ ok: 0, error: "action" });
const challenge = {
  ...html(503, "<html><title>Just a moment...</title></html>"),
  headers: { "CF-Mitigated": "challenge", "CF-Ray": "1122334455667788-HKG" },
};

for (const [reason, reply] of [["404", missing], ["unsupported action", action]] as const) {
  for (const policy of ["quiet-required", "quiet-with-fallback"] as const) {
    const host = controlled([reply, json(complete)]);
    const poll = await host.client.pollUnreadNotices({ since: 100, policy, maxPages: 1 });
    const fallback = policy === "quiet-with-fallback";
    assert.equal(poll.stop, fallback ? "exhausted" : "quiet-unavailable", reason);
    assert.equal(poll.route, fallback ? "regular-fallback" : "quiet", reason);
    assert.deepEqual(poll.rows.map(({ id }) => id), fallback ? ["8", "7"] : [], reason);
    assert.deepEqual(host.requests, fallback ? [get(quiet + initial), get(regular + initial)] : [get(quiet + initial)], reason);
    observed[`${policy} ${reason}`] = { poll, requests: host.requests };
  }
}

const negative = [
  ["marked challenge HTML", challenge, "site-challenge"],
  ["429", { ...html(429, "wait"), headers: { "Retry-After": "12" } }, "rate-limited"],
  ["plugin busy", json({ ok: 0, error: "busy" }), "rate-limited"],
  ["permission", html(403, "forbidden"), "refused"],
  ["plain 503", html(503, "service unavailable"), "invalid-response"],
  ["ambiguous HTML", html(200, "<p>unavailable</p>"), "unsupported"],
  ["off envelope", json({ ok: 0, error: "off" }), "unsupported"],
  ["wrong URL on 404", { ...missing, url: regular + initial }, "invalid-response"],
  ["redirected 404", { ...missing, redirect: "followed" } as const, "invalid-response"],
  ["wrong viewer on unsupported action", json({ ok: 0, error: "action", uid: 35 }), "session-changed"],
  ["invalid viewer on unsupported action", json({ ok: 0, error: "action", uid: null }), "invalid-response"],
  ["wrong action on unsupported action", json({ ok: 0, error: "action", action: "seen" }), "invalid-response"],
  ["login evidence on unsupported action", json({ ok: 0, error: "action", login: 1 }), "refused"],
  ["valid page for wrong viewer", json({ ...complete, uid: 35 }), "session-changed"],
  ["network failure", () => { throw new Error("synthetic loss"); }, "network"],
] as const;
for (const [name, reply, stop] of negative) {
  const host = controlled([reply]);
  const poll = await host.client.pollUnreadNotices({ since: 100, policy: "quiet-with-fallback" });
  assert.equal(poll.stop, stop, name);
  assert.equal(poll.route, "quiet", name);
  assert.equal(poll.nextSince, 100, name);
  assert.equal(poll.window, "unknown", name);
  assert.deepEqual(host.requests, [get(quiet + initial)], name);
  observed[name] = { poll, requests: host.requests };
}

const options: PollUnreadNoticesOptions = { since: 100, policy: "quiet-with-fallback", coverage: "account" };
for (const [name, replies, pages, stop, window, coverage, bound, urls] of [
  ["quiet account exhaustion", [json(first), json(last)], 2, "exhausted", "complete", "exhausted", 160,
    [quiet + initial, quiet + next]],
  ["quiet accepted page consumes budget", [json(first)], 1, "page-limit", "partial", "unproven", 100,
    [quiet + initial]],
  ["fallback accepted page consumes budget", [missing, json(first)], 1, "page-limit", "partial", "unproven", 100,
    [quiet + initial, regular + initial]],
  ["fallback continuations remain regular", [action, json(first), json(last)], 2, "exhausted", "complete", "exhausted", 160,
    [quiet + initial, regular + initial, regular + next]],
] as const) {
  const host = controlled(replies);
  const poll = await host.client.pollUnreadNotices({ ...options, maxPages: pages });
  assert.equal(poll.stop, stop, name);
  assert.equal(poll.window, window, name);
  assert.equal(poll.accountCoverage, coverage, name);
  assert.equal(poll.nextSince, bound, name);
  assert.equal(poll.route, urls.at(-1)?.startsWith(regular) ? "regular-fallback" : "quiet", name);
  assert.deepEqual(poll.rows.map(({ id }) => id), ["8", "7"], name);
  assert.deepEqual(host.requests, urls.map(get), name);
  observed[name] = { poll, requests: host.requests };
}

const replacedOnProbe = controlled([() => {
  replacedOnProbe.useSession({ ...session, continuity: "next-login" });
  return missing;
}]);
const stoppedProbe = await replacedOnProbe.client.pollUnreadNotices(options);
assert.equal(stoppedProbe.stop, "session-changed");
assert.equal(stoppedProbe.route, "quiet");
assert.deepEqual(replacedOnProbe.requests, [get(quiet + initial)]);
observed["session change during 404 probe prevents fallback"] = { poll: stoppedProbe, requests: replacedOnProbe.requests };

const boundary = controlled([json(first), json({ ...last, has_more: 1, next: "90_6" })]);
const window = await boundary.client.pollUnreadNotices({ ...options, coverage: "window" });
assert.equal(window.stop, "window-boundary");
assert.equal(window.window, "complete");
assert.equal(window.accountCoverage, "unproven");
assert.equal(window.nextSince, 160);
assert.deepEqual(window.rows.map(({ id }) => id), ["8", "7"]);
assert.deepEqual(await boundary.client.acknowledgeAllUnreadNotices(window), { kind: "not-dispatched" });
assert.deepEqual(boundary.requests, [get(quiet + initial), get(quiet + next)]);
observed["inclusive window with older backlog"] = { poll: window, requests: boundary.requests };

for (const [name, reply, stop] of [
  ["404 continuation", missing, "invalid-response"],
  ["unsupported continuation", action, "unsupported"],
  ["challenge continuation", challenge, "site-challenge"],
  ["limited continuation", html(429, "wait"), "rate-limited"],
  ["nonadvancing cursor", json({ ...first, notices: [first.notices[1]] }), "invalid-cursor"],
  ["invalid continuation row", json({ ...last, notices: [{ id: 0, new: 1 }] }), "invalid-response"],
  ["wrong viewer continuation", json({ ...last, uid: 35 }), "session-changed"],
] as const) {
  const host = controlled([json(first), reply]);
  const poll = await host.client.pollUnreadNotices(options);
  assert.equal(poll.stop, stop, name);
  assert.equal(poll.route, "quiet", name);
  assert.equal(poll.window, "partial", name);
  assert.equal(poll.accountCoverage, "unproven", name);
  assert.equal(poll.nextSince, 100, name);
  assert.deepEqual(poll.rows.map(({ id }) => id), ["8", "7"], name);
  if (name === "challenge continuation") assert.equal(poll.diagnostics?.requestId, "1122334455667788-HKG");
  assert.deepEqual(await host.client.acknowledgeAllUnreadNotices(poll), { kind: "not-dispatched" }, name);
  assert.deepEqual(host.requests, [get(quiet + initial), get(quiet + next)], name);
  observed[name] = { poll, requests: host.requests };
}

for (const changed of [{ memberId: "35", continuity: "other" }, { ...session, continuity: "relogin" }]) {
  const host = controlled([json(first), () => {
    host.useSession(changed);
    return json({ ...last, notices: [{ id: 6, dateline: 100, new: 1 }] });
  }]);
  const poll = await host.client.pollUnreadNotices(options);
  assert.equal(poll.stop, "session-changed");
  assert.equal(poll.memberId, "34");
  assert.equal(poll.route, "quiet");
  assert.equal(poll.nextSince, 100);
  assert.deepEqual(poll.rows.map(({ id }) => id), ["8", "7"]);
  assert.deepEqual(await host.client.acknowledgeAllUnreadNotices(poll), { kind: "not-dispatched" });
  assert.deepEqual(host.requests, [get(quiet + initial), get(quiet + next)]);
  observed[`continuity changed to ${changed.continuity}`] = { poll, requests: host.requests };
}

for (const [name, initialSession, input, stop] of [
  ["missing session", null, options, "session-required"],
  ["invalid budget", session, { ...options, maxPages: 0 }, "invalid-input"],
] as const) {
  const host = controlled([], initialSession);
  const poll = await host.client.pollUnreadNotices(input);
  assert.equal(poll.stop, stop);
  assert.equal(poll.route, "none");
  assert.deepEqual(host.requests, []);
  observed[name] = { poll, requests: host.requests };
}

const acknowledge = controlled([json(first), json(last), challenge, json(first), json(last), json({ ok: 1, uid: 34, notice: 1 })]);
const proof = await acknowledge.client.pollUnreadNotices(options);
const unknown = await acknowledge.client.acknowledgeAllUnreadNotices(proof);
const reused = await acknowledge.client.acknowledgeAllUnreadNotices(proof);
const fresh = await acknowledge.client.pollUnreadNotices(options);
const cleared = await acknowledge.client.acknowledgeAllUnreadNotices(fresh);
const post = { url: seen, request: { fresh: true, session, method: "POST", body: "formhash=fixture-first&notice=160" } };
assert.deepEqual(unknown, { kind: "unknown-effect" });
assert.deepEqual(reused, { kind: "not-dispatched" });
assert.deepEqual(cleared, { kind: "cleared" });
assert.deepEqual(acknowledge.requests, [get(quiet + initial), get(quiet + next), post, get(quiet + initial), get(quiet + next), post]);
observed["deliberate acknowledgement after fresh proof"] = { proof, unknown, reused, cleared, requests: acknowledge.requests };

for (const [name, page, renew] of [
  ["missing first-page form hash", { ...first, formhash: " " }, false],
  ["missing first-page time", { ...first, time: undefined }, false],
  ["proof expires after renewed sign-in", first, true],
] as const) {
  const host = controlled([json(page), json(last)]);
  const poll = await host.client.pollUnreadNotices(options);
  assert.equal(poll.accountCoverage, "exhausted");
  if (renew) host.useSession({ ...session, continuity: "next-login" });
  const withheld = await host.client.acknowledgeAllUnreadNotices(poll);
  assert.deepEqual(withheld, { kind: "not-dispatched" });
  assert.deepEqual(host.requests, [get(quiet + initial), get(quiet + next)]);
  observed[name] = { poll, withheld, requests: host.requests };
}

console.log(JSON.stringify(observed));
