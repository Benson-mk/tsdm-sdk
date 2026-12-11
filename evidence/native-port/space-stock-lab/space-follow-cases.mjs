import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

// Failure cases: App transport, implicit cleanup, absent native offer, wrong
// target, a form without its own hash, duplicate dispatch, or stale readback.
export async function exerciseSpaceFollow({ origin, founder, member, fixture, publish }) {
  const trace = [];
  let appRequests = 0;
  const client = (session) => createSpaceClient({
    origin,
    mode: "native",
    session: () => "stock-space-session",
    transport: {
      async request(url, options) {
        const target = new URL(url);
        const app = target.pathname === "/plugin.php" ||
          ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key));
        if (app) appRequests++;
        const parsed = new URLSearchParams(options.body);
        trace.push({
          path: `${target.pathname}${target.search}`,
          method: options.method,
          effect: options.effect,
          fields: [...parsed.keys()].sort(),
        });
        assert.ok(!app, "Space requested an App route or representation");
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/home.php");
        assert.equal(options.fresh, true);
        const response = await session.request(url, options);
        return {
          status: response.status, url, body: response.body,
          contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none",
        };
      },
    },
  });
  const spaces = client(founder);
  const follower = client(member);
  const followPage = (query) => `${origin}/home.php?mod=follow&${query}`;
  const ownFollowing = followPage("do=following");
  const memberFollowing = followPage("do=following&uid=2");
  const memberFollowers = followPage("do=follower&uid=2");

  for (const address of [followPage("view=follow"), followPage("do=feed"), memberFollowers]) {
    assert.equal((await spaces.read(address)).kind, "requires-acknowledgment", address);
  }
  assert.equal(trace.length, 0, "Opening a potentially acknowledging page requires intent");
  async function page(sdk, address, view, owner, entries, intent) {
    const result = await sdk.read(address, intent);
    assert.equal(result.kind, "page", JSON.stringify(result));
    assert.equal(result.view, view);
    assert.equal(result.owner?.id, owner);
    assert.deepEqual(result.entries.map(row => row.id), entries);
    return result;
  }
  await page(spaces, ownFollowing, "following", "1", []);
  const accidental = await spaces.prepare({
    accountId: "1", source: memberFollowing, command: { action: "follow", memberId: "42" },
  });
  assert.equal(accidental.kind, "invalid");

  async function effect(source, command, target = "2") {
    const handle = await spaces.prepare({ accountId: "1", source, command });
    assert.equal(handle.kind, "prepared", JSON.stringify(handle));
    assert.equal(handle.targetId, target);
    const before = trace.length;
    assert.equal((await spaces.submit(handle, { deliberate: false })).kind, "invalid");
    assert.equal(trace.length, before);
    const receipt = await spaces.submit(handle, { deliberate: true });
    assert.equal(receipt.kind, "confirmed", JSON.stringify(receipt));
    assert.equal(receipt.action, command.action);
    assert.equal((await spaces.submit(handle, { deliberate: true })).kind, "stale");
    assert.equal(trace.length, before + 1);
    return receipt;
  }
  await effect(memberFollowing, { action: "follow", memberId: "2" });
  await page(spaces, ownFollowing, "following", "1", ["2"]);
  const pending = fixture("state");
  assert.deepEqual(pending, { relationship: true, nickname: "", followerNotices: 1 });
  await page(spaces, memberFollowers, "followers", "2", ["1"], { acknowledge: true });
  assert.deepEqual(fixture("state"), pending, "A foreign follower page changed its owner's notice");
  await page(follower, memberFollowers, "followers", "2", ["1"], { acknowledge: true });
  assert.deepEqual(fixture("state"), { ...pending, followerNotices: 0 });

  await effect(ownFollowing, { action: "rename-follow", memberId: "2", name: "Stock note" });
  const renamed = await page(spaces, ownFollowing, "following", "1", ["2"]);
  assert.equal(renamed.entries[0].text, "Stock note");
  assert.equal(fixture("state").nickname, "Stock note");

  await effect(ownFollowing, { action: "unfollow", memberId: "2" });
  await page(spaces, ownFollowing, "following", "1", []);
  assert.deepEqual(fixture("state"), { relationship: false, nickname: null, followerNotices: 0 });
  await page(spaces, followPage("view=follow"), "timeline", "1", [], { acknowledge: true });

  const memberTimeline = followPage("uid=2&do=view");
  const ownTimeline = followPage("uid=1&do=view");
  await publish(member, "Source broadcast for native relay");
  const [original] = fixture("feed-state");
  assert.equal(original.uid, "2");
  await page(spaces, memberTimeline, "timeline", "2", [original.id]);
  await effect(memberTimeline, { action: "relay", feedId: original.id, note: "Stock relay", reply: false }, original.id);
  const [, relayed] = fixture("feed-state");
  assert.equal(relayed.uid, "1");
  assert.equal(relayed.tid, original.tid);
  assert.equal(relayed.note, "Stock relay");
  const relayPage = await page(spaces, ownTimeline, "timeline", "1", [relayed.id]);
  assert.equal(relayPage.entries[0].text, "Stock relay");
  await effect(ownTimeline, { action: "delete-feed", feedId: relayed.id }, relayed.id);
  await page(spaces, ownTimeline, "timeline", "1", []);
  await page(spaces, memberTimeline, "timeline", "2", [original.id]);
  assert.deepEqual(fixture("feed-state"), [original]);

  const reply = "Stock relay with a thread reply";
  await effect(memberTimeline, { action: "relay", feedId: original.id, note: reply, reply: true }, original.id);
  const [, relayedWithReply] = fixture("feed-state");
  assert.equal(relayedWithReply.uid, "1");
  assert.equal(relayedWithReply.tid, original.tid);
  assert.equal(relayedWithReply.note, reply);
  await page(spaces, ownTimeline, "timeline", "1", [relayedWithReply.id]);
  const thread = await member.request(`/forum.php?mod=viewthread&tid=${original.tid}`);
  assert.equal(thread.status, 200);
  assert.ok(thread.body.includes(reply), "The forum thread must show the requested relay reply");

  assert.equal(appRequests, 0);
  assert.deepEqual(trace.filter(call => call.method === "POST").map(call => {
    const route = new URL(call.path, origin);
    assert.equal(call.effect, true);
    return [route.searchParams.get("op"), call.fields];
  }), [
    ["add", ["handlekey", "hash"]],
    ["bkname", ["bkname", "editbkname", "formhash", "handlekey", "referer"]],
    ["del", ["handlekey", "hash"]],
    ["relay", ["formhash", "handlekey", "note", "referer", "relaysubmit", "tid"]],
    ["delete", ["deletesubmit", "formhash", "handlekey", "referer"]],
    ["relay", ["addnewreply", "formhash", "handlekey", "note", "referer", "relaysubmit", "tid"]],
  ]);
  assert.deepEqual(trace.filter(call => call.method === "GET" && call.path.includes("ac=follow")).map(call => {
    const target = new URL(call.path, origin);
    return [target.searchParams.get("op"), target.searchParams.get("handlekey")];
  }), [
    ["bkname", "followbkame_2"],
    ["relay", `qrelay_${original.id}`],
    ["delete", `c_delete_${relayed.id}`],
    ["relay", `qrelay_${original.id}`],
  ]);
  assert.deepEqual(trace.filter(call => call.method === "GET" && call.effect).map(call => call.path), [
    "/home.php?mod=follow&do=follower&uid=2",
    "/home.php?mod=follow&do=follower&uid=2",
    "/home.php?mod=follow&view=follow",
  ]);
  if (process.env.TSDM_NATIVE_SPACE_FOLLOW_PAGER === "1") {
    const { ids } = fixture("seed-pager");
    const following = await page(spaces, followPage("do=following&uid=1"), "following", "1", ids.slice(0, 20));
    const followers = await page(spaces, followPage("do=follower&uid=1"), "followers", "1", ids.slice(0, 20), { acknowledge: true });
    const foreign = await page(follower, followPage("do=following&uid=1"), "following", "1", ids.slice(0, 20));
    for (const [first, sdk, intent] of [
      [following, spaces], [followers, spaces, { acknowledge: true }], [foreign, follower],
    ]) {
      assert.ok(first.next, `The SDK lost the stock continuation for ${first.url}`);
      const offered = new URL(first.next);
      assert.equal(offered.searchParams.get("page"), "2");
      assert.equal(offered.searchParams.get("uid"), sdk === follower ? "1" : null);
      const before = trace.length;
      if (intent) {
        assert.equal((await sdk.readNext(first)).kind, "requires-acknowledgment");
        assert.equal(trace.length, before);
      }
      const second = await sdk.readNext(first, intent);
      assert.equal(second.kind, "page", JSON.stringify(second));
      assert.equal(second.view, first.view);
      assert.equal(second.owner?.id, "1");
      assert.deepEqual(second.entries.map(row => row.id), ids.slice(20));
      assert.equal(second.next, null);
      assert.equal(trace.length, before + 1);
      assert.equal(trace.at(-1).effect, !!intent);
    }
    assert.equal(appRequests, 0);
  }
  return { appRequests, nativeSDKRequests: trace.length, trace };
}
