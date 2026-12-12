import assert from "node:assert/strict";
import { createForumClient, createMemberClient, createNoticeClient } from "tsdm-sdk";

const noticePath = "/home.php?mod=space&do=notice&view=interactive&type=friend";
const settings = "/home.php?mod=spacecp";
const native = { representation: "native" };

function links(nodes) {
  return nodes.flatMap(node => {
    if (node.kind === "text") return [];
    return [
      ...(node.kind === "element" && node.tag === "a" && node.attributes.href ? [node.attributes.href] : []),
      ...links(node.children),
    ];
  });
}

// Verify the one-way pending request, exact served approval and both stored
// directions. The actors, readers and mail destinations are disposable.
export async function nativeFriendsInstalled({ origin, member, observer, loginApplicant, state }) {
  state("seed-native-stock-friends");
  const observe = () => state("observe-native-stock-friends");
  const before = observe();
  const trace = [];
  const sender = { memberId: "2", continuity: "disposable-friend-sender" };
  const recipient = { memberId: "3", continuity: "disposable-friend-recipient" };
  const note = "Disposable friend request";
  const input = { accountId: "2", memberId: "3", groupId: "2", note };
  let fault;
  let approved;
  let mismatchedGroup = false;
  let observedFollowControl = false;
  const posts = () => trace.filter(row => row.method === "POST").length;
  const noticeScope = "/home.php?mod=spacecp&ac=friend&op=add&uid=2&from=notice";
  const loginReader = async (viewer, name) => createForumClient({ origin,
    transport: transport(await loginApplicant(name), viewer, "independent-friend-list") });

  function transport(jar, viewer, continuity) {
    return { async request(destination, request) {
      const url = new URL(destination);
      const query = url.searchParams;
      const path = url.pathname + url.search;
      const method = request?.method ?? "GET";
      trace.push({ viewer, path, method });
      try {
        assert.equal(url.origin, origin);
        assert.equal(url.protocol, "https:");
        assert.equal(url.pathname, "/home.php");
        assert.doesNotMatch(decodeURIComponent(url.href), /tsdmapp|tsdmform|tsdmv|nodoc/i);
        assert.equal(query.size, new Set(query.keys()).size);
        assert.equal(request.fresh, true);
        if (path === noticePath) {
          assert.equal(method, "GET");
          assert.equal(request.effect, true);
          assert.deepEqual(request.session, viewer === "3" ? recipient : sender);
        } else if (path === settings || query.get("do") === "friend") {
          assert.equal(method, "GET");
          if (path !== settings) {
            assert.equal(query.get("mod"), "space");
            assert.equal(query.get("uid"), viewer);
          }
        } else {
          assert.equal(request.session, continuity);
          assert.equal(query.get("mod"), "spacecp");
          assert.equal(query.get("ac"), "friend");
          assert.equal(query.get("op"), "add");
          assert.equal(query.get("inajax"), "1");
          assert.equal(request.headers?.Referer, origin + (viewer === "3" ? noticePath : settings));
          const target = viewer === "2" ? "3" : "2";
          assert.equal(query.get("uid"), target);
          if (method === "POST") {
            assert.ok(approved);
            assert.equal(approved.viewer, viewer);
            assert.equal(request.effect, true);
            const fields = new URLSearchParams(request.body);
            assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
            const approve = viewer === "3";
            const offered = approve ? { add2submit: "true", from: "notice", handlekey: "afr_2", gid: "3" }
              : { addsubmit: "true", handlekey: "addfriendhk_3", gid: "2", note };
            const referer = fields.get("referer");
            assert.ok(referer && new URL(referer).origin === origin);
            fields.delete("formhash");
            fields.delete("referer");
            assert.equal(fields.size, Object.keys(offered).length);
            assert.deepEqual(Object.fromEntries(fields), offered);
            approved = undefined;
          } else {
            assert.equal(method, "GET");
            assert.equal(request.effect, false);
            assert.equal(query.get("formhash"), null);
            assert.equal(request.body, undefined);
          }
        }
      } catch (error) {
        fault = error;
        throw error;
      }
      const response = await jar.request(url.href, { method, body: request?.body, referer: request.headers?.Referer });
      trace.at(-1).status = response.status;
      let body = response.body;
      if (query.get("do") === "friend" && viewer === "2" && query.get("group") === "2") {
        observedFollowControl ||= /ac=follow(?:&|&amp;)op=add(?:&|&amp;)fuid=3\b/.test(body);
        if (mismatchedGroup) {
          const patched = body.replace(/group=2(" id="friend_groupname_2")/, "group=3$1");
          assert.notEqual(patched, body);
          body = patched;
        }
      }
      return { status: response.status, url: destination, redirect: "none", body, contentType: response.headers["content-type"] };
    } };
  }
  const source = createMemberClient({ origin, session: () => sender.continuity, transport: transport(member, "2", sender.continuity) });
  const destination = createMemberClient({ origin, session: () => recipient.continuity, transport: transport(observer, "3", recipient.continuity) });
  const inbox = async (jar, viewer) => {
    const notices = createNoticeClient({ origin, session: () => viewer, transport: transport(jar, viewer.memberId, viewer.continuity) });
    const prepared = expect(notices.prepareNativeNoticePage(origin + noticePath), "handoff");
    const result = expect(await notices.openNativeNoticePage(prepared), "notices");
    assert.equal(result.readEffect, "possible");
    return result;
  };
  const read = async (client, accountId, groupId) => expect(
    await client.readFriends({ scope: "own", accountId, ...(groupId && { groupId }) }, native), "friends");
  const senderReader = await loginReader("2", "labmember");
  const recipientReader = await loginReader("3", "labthird");
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }

  assert.deepEqual(before.pending, []);
  assert.deepEqual(before.edges.map(row => [row.uid, row.fuid, row.gid]), [[1, 2, 1], [1, 3, 1], [2, 1, 1], [3, 1, 1]]);
  assert.deepEqual((await read(senderReader, "2", "2")).members, []);
  assert.deepEqual((await read(recipientReader, "3", "3")).members, []);
  expect(await destination.sendFriendRequest(input, native), "stale");
  expect(await source.sendFriendRequest({ ...input, groupId: "999" }, native), "invalid");
  expect(await destination.approveFriendRequest({ accountId: "3", noticeURL: "https://example.invalid" + noticeScope }, native), "invalid");
  expect(await destination.approveFriendRequest({ accountId: "3", noticeURL: origin + noticeScope }, native), "invalid");
  assert.equal(posts(), 0);
  assert.deepEqual(observe(), before);

  approved = { viewer: "2" };
  expect(await source.sendFriendRequest(input, native), "request-sent");
  assert.equal(approved, undefined);
  assert.equal(posts(), 1);
  const pending = observe();
  assert.deepEqual(pending.pending, [{ uid: 3, fuid: 2, fusername: "labmember", gid: 2, note }]);
  assert.deepEqual(pending.edges, before.edges);
  assert.deepEqual(pending.counts, before.counts);
  assert.deepEqual(pending.notices.map(row => [row.uid, row.authorid, row.from_id, row.from_idtype, row.new]),
    [[3, 2, 2, "friendrequest", 1]]);
  expect(await source.sendFriendRequest(input, native), "pending");
  assert.equal(posts(), 1);
  assert.deepEqual(observe(), pending);

  const page = await inbox(observer, recipient);
  assert.deepEqual(page.entries.map(row => row.id), [pending.notices[0].id]);
  const matching = links(page.entries[0].body).filter(url => url === origin + noticeScope);
  assert.deepEqual(matching, [origin + noticeScope]);
  const approval = { accountId: "3", noticeURL: matching[0], groupId: "3" };
  expect(await destination.approveFriendRequest({ ...approval, groupId: "999" }, native), "invalid");
  assert.equal(posts(), 1);
  approved = { viewer: "3" };
  expect(await destination.approveFriendRequest(approval, native), "approved");
  assert.equal(approved, undefined);
  assert.equal(posts(), 2);

  const after = observe();
  assert.deepEqual(after.pending, []);
  assert.deepEqual(after.edges.filter(row => row.uid === 1 || row.fuid === 1), before.edges);
  assert.deepEqual(after.edges.filter(row => row.uid !== 1 && row.fuid !== 1), [
    { uid: 2, fuid: 3, fusername: "labthird", gid: 2 },
    { uid: 3, fuid: 2, fusername: "labmember", gid: 3 },
  ]);
  assert.deepEqual(after.counts, before.counts.map(row => ({ ...row, friends: row.friends + Number(row.uid !== 1) })));
  const approvalNotices = after.notices.filter(row => row.uid === 2 && row.authorid === 3 && row.new === 1);
  assert.equal(approvalNotices.length, 1);
  assert.equal(after.notices.some(row => row.uid === 1), false);
  assert.deepEqual(after.notices.find(row => row.id === pending.notices[0].id), { ...pending.notices[0], new: 0 });
  const selectedSender = await read(senderReader, "2", "2");
  const selectedRecipient = await read(recipientReader, "3", "3");
  assert.deepEqual(selectedSender.members.map(row => [row.id, row.groupId]), [["3", "2"]]);
  assert.deepEqual(selectedRecipient.members.map(row => [row.id, row.groupId]), [["2", "3"]]);
  assert.ok(observedFollowControl);
  mismatchedGroup = true;
  expect(await senderReader.readFriends({ scope: "own", accountId: "2", groupId: "2" }, native), "incomplete");
  mismatchedGroup = false;
  assert.ok(selectedSender.groups.some(group => group.id === "2"));
  assert.ok(selectedRecipient.groups.some(group => group.id === "3"));
  assert.deepEqual((await read(senderReader, "2", "1")).members.map(row => row.id), ["1"]);
  assert.deepEqual((await read(recipientReader, "3", "1")).members.map(row => row.id), ["1"]);
  expect(await destination.approveFriendRequest(approval, native), "already-friends");
  assert.equal(posts(), 2);
  assert.deepEqual(observe(), after);
  const [approvalNotice] = approvalNotices;
  const delivered = await inbox(member, sender);
  assert.deepEqual(delivered.entries.map(row => row.id), [approvalNotice.id]);
  assert.ok(links(delivered.entries[0].body).includes(`${origin}/home.php?mod=space&uid=3`));
  const afterNotice = observe();
  assert.deepEqual(afterNotice, { ...after, notices: after.notices.map(row => row.id === approvalNotice.id ? { ...row, new: 0 } : row) });
  return { stockFriends: { trace, postCount: posts(), appAttempts: 0, before, pending, after,
    approvalPath: noticeScope, observedFollowControl, refusedMismatchedGroup: true,
    independentGroups: { sender: selectedSender.members, recipient: selectedRecipient.members }, afterNotice } };
}
