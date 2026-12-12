import assert from "node:assert/strict";
import { createForumClient } from "tsdm-sdk";

const path = "/home.php?mod=space&do=friend&view=online";
const online = (accountId, scope, page) => ({ accountId, scope, ...(page && { page }) });

export async function nativeOnlineRosterInstalled({ origin, member, observer, state }) {
  state("seed-native-online-roster");
  const stored = state("observe-native-online-roster");
  const expectedMembers = stored.members.filter(row => !row.invisible).map(({ id, name }) => ({ id, name }));
  const expectedFriends = stored.friends.filter(row => !row.invisible).map(({ id, name }) => ({ id, name }));
  assert.equal(expectedMembers.length, 26);
  assert.deepEqual(expectedFriends.map(row => row.id).sort(), ["5", "6"]);
  assert.ok(stored.friends.some(row => row.id === "30" && row.invisible));
  const redis = process.env.TSDM_NATIVE_NOTICE_REDIS === "1";
  const stockRedis = redis && process.env.TSDM_REDIS_FRIEND_COMPAT !== "1";
  if (stockRedis) {
    assert.deepEqual(stored.wireFriends, []);
    assert.match(stored.redisRangeError, /compare (?:number with string|string with number)/i);
  } else {
    assert.deepEqual(stored.wireFriends.map(row => row.id).sort(), ["30", "5", "6"]);
    if (!redis) assert.equal(stored.redisRangeError, null);
  }
  const trace = [];
  let fault;
  let substitute;
  let hiddenFriendRowServed = false;

  function client(jar, viewer) {
    return createForumClient({ origin, transport: { async request(destination, request) {
      try {
        const url = new URL(destination);
        assert.equal(url.origin, origin);
        assert.equal(url.protocol, "https:");
        assert.deepEqual(request, { fresh: true });
        assert.match(url.pathname + url.search, /^\/home\.php\?mod=space&do=friend&view=online&type=(?:member|friend)(?:&page=\d+)?$/);
        const response = await jar.request(url.href);
        assert.equal(response.status, 200);
        assert.match(response.headers["content-type"], /^text\/html\b/);
        trace.push({ viewer, path: url.pathname + url.search, ...(substitute && { substitute }) });
        let body = response.body;
        let contentType = response.headers["content-type"];
        if (url.searchParams.get("type") === "friend" && viewer === "2" && /id="friend_30_li"/.test(body))
          hiddenFriendRowServed = true;
        if (substitute === "next-owner") {
          body = body.replace(/<a\b[^>]*\bclass="nxt"[^>]*>/g, tag => tag.replace(/uid=2\b/g, "uid=3"));
          assert.notEqual(body, response.body);
        }
        if (substitute === "active-scope") {
          body = body.replace(/(<li[^>]*\bclass="a"[^>]*>\s*<a\b[^>]*view=online(?:&amp;|&)type=)friend/, "$1member");
          assert.notEqual(body, response.body);
        }
        if (substitute === "projection") {
          body = JSON.stringify({ ok: 1, uid: 2, document: body });
          contentType = "application/json";
        }
        return { status: 200, url: destination, redirect: "none", body, contentType };
      } catch (error) {
        fault = error;
        throw error;
      }
    } } });
  }
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }

  const memberClient = client(member, "2");
  assert.equal(typeof memberClient.readNativeOnlineMembers, "function", "The previous SDK lacks the native roster export");
  const first = expect(await memberClient.readNativeOnlineMembers(online("2", "members")), "native-online-members");
  assert.equal(first.scope, "members");
  assert.equal(first.account.id, "2");
  assert.equal(first.page, 1);
  assert.equal(first.nextPage, 2);
  assert.equal(first.members.length, 24);
  const second = expect(await memberClient.readNativeOnlineMembers(online("2", "members", first.nextPage)), "native-online-members");
  assert.equal(second.page, 2);
  assert.equal(second.nextPage, null);
  const joined = [...first.members, ...second.members];
  const compare = (left, right) => Number(left.id) - Number(right.id);
  assert.equal(new Set(joined.map(row => row.id)).size, joined.length);
  assert.deepEqual(joined.filter(row => Number(row.id) >= 4).sort(compare), expectedMembers.sort(compare));
  const friends = expect(await memberClient.readNativeOnlineMembers(online("2", "friends")), "native-online-members");
  assert.equal(friends.scope, "friends");
  assert.equal(friends.nextPage, null);
  assert.deepEqual(friends.members.sort(compare), stockRedis ? [] : expectedFriends.sort(compare));
  assert.ok(!friends.members.some(row => row.id === "30"));
  assert.equal(hiddenFriendRowServed, !stockRedis);
  const outsider = client(observer, "3");
  assert.deepEqual(expect(await outsider.readNativeOnlineMembers(online("3", "friends")), "native-online-members").members, []);
  expect(await outsider.readNativeOnlineMembers(online("2", "members")), "stale");
  substitute = "next-owner";
  expect(await memberClient.readNativeOnlineMembers(online("2", "members")), "incomplete");
  substitute = "active-scope";
  expect(await memberClient.readNativeOnlineMembers(online("2", "friends")), "incomplete");
  substitute = "projection";
  expect(await memberClient.readNativeOnlineMembers(online("2", "friends")), "incomplete");
  assert.equal(trace.length, 8);
  assert.ok(trace.every(row => row.path.startsWith(path)));
  return { sdkRequests: trace, nativeOnlyRequests: trace.length, postRequests: 0,
    cases: { memberPageSizes: [first.members.length, second.members.length], visibleSeedMembers: expectedMembers.length,
      visibleStoredFriends: expectedFriends.length, reportedFriends: friends.members.length,
      redisRangeError: !!stored.redisRangeError, hiddenFriendRowServed, hiddenFriendRowWithheld: true, explicitlyEmptyPage: true,
      staleAccountRefused: true, mismatchedContinuationRefused: true, mismatchedScopeRefused: true, projectionRefused: true } };
}
