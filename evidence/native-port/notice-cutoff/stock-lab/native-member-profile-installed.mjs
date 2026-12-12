import assert from "node:assert/strict";
import { createForumClient } from "tsdm-sdk";

const native = { representation: "native" };
const profilePath = "/home.php?mod=space&do=profile";
const ownerIdentity = { id: "2", name: "labmember" };
const elements = nodes => nodes.flatMap(node => node.kind === "text" ? [] : [node, ...elements(node.children)]);

export async function nativeMemberProfileInstalled({ origin, founder, observer, loginApplicant, state }) {
  const owner = await loginApplicant("labmember");
  state("seed-native-member-profile");
  assert.deepEqual(state("observe-native-member-profile-visits"), []);
  const stored = state("observe-native-member-profile");
  assert.equal(stored.username, ownerIdentity.name);
  assert.equal(Number(stored.friends), 1);
  const trace = [];
  let fault;
  let substitute;

  function client(jar, viewer) {
    return createForumClient({ origin, transport: { async request(destination, request) {
      const url = new URL(destination);
      const path = url.pathname + url.search;
      try {
        assert.equal(url.origin, origin);
        assert.equal(url.protocol, "https:");
        assert.equal(url.pathname, "/home.php");
        assert.deepEqual(request, { fresh: true });
        assert.doesNotMatch(decodeURIComponent(url.href), /tsdmapp|tsdmform|tsdmv|nodoc/i);
        assert.equal(url.searchParams.get("mod"), "space");
        assert.equal(url.searchParams.get("do"), "profile");
        assert.equal(url.searchParams.size, 3);
        assert.equal(url.searchParams.has("uid") !== url.searchParams.has("username"), true);
      } catch (error) {
        fault = error;
        throw error;
      }
      const response = await jar.request(url.href);
      trace.push({ viewer, path, status: response.status, ...(substitute && { substitute }) });
      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /^text\/html\b/);
      let body = response.body;
      let finalURL = url.href;
      let contentType = response.headers["content-type"];
      if (substitute === "owner") {
        body = body.replace(/\(UID: 2\b/, "(UID: 3");
        assert.notEqual(body, response.body);
      }
      if (substitute === "route") finalURL = `${origin}/home.php?mod=space&do=index&uid=2`;
      if (substitute === "projection") {
        body = JSON.stringify({ ok: 1, type: "profile", schema: 4, uid: 3, user: { uid: 2, username: "labmember" }, document: body });
        contentType = "application/json";
      }
      return { status: response.status, url: finalURL, redirect: "none", body, contentType };
    } } });
  }
  function expect(result, kind) {
    if (fault) throw fault;
    assert.equal(result.kind, kind, JSON.stringify({ result, trace }));
    return result;
  }
  const stranger = client(observer, "3");
  assert.deepEqual(expect(await stranger.lookupMember({ id: "2" }, native), "member").member, ownerIdentity);
  assert.deepEqual(expect(await stranger.lookupMember({ username: "LabMember" }, native), "member").member, ownerIdentity);
  const publicView = expect(await stranger.readMemberProfile({ id: "2" }, native), "member-profile");
  const ownView = expect(await client(owner, "2").readMemberProfile({ username: "labmember" }, native), "member-profile");
  const founderView = expect(await client(founder, "1").readMemberProfile({ id: "2" }, native), "member-profile");
  const viaName = expect(await stranger.readMemberProfile({ username: "labmember" }, native), "member-profile");
  assert.deepEqual(viaName.profile.fields, publicView.profile.fields);
  for (const [view, viewer] of [[publicView, "3"], [ownView, "2"], [founderView, "1"]]) {
    assert.equal(view.representation, "native");
    assert.deepEqual(view.member, ownerIdentity);
    assert.equal(view.account.member?.id ?? view.account.id, viewer, JSON.stringify(view.account));
    const profile = view.profile;
    assert.equal(profile.emailVerified, Number(stored.emailstatus) === 1);
    assert.equal(profile.customTitle, stored.customstatus);
    const signature = { kind: "element", tag: "strong", attributes: {}, children: [{ kind: "text", text: "Disposable signature" }] };
    assert.equal(stored.sightml, `<strong>${signature.children[0].text}</strong>`);
    assert.deepEqual(elements(profile.signature).filter(node => node.tag === "strong"), [signature]);
    assert.ok(profile.avatarURL);
    assert.equal(profile.groups.member?.id, String(stored.groupid));
    assert.equal(profile.activity.onlineHours, Number(stored.oltime));
    assert.match(profile.activity.registeredAt, /2023/);
    assert.match(profile.activity.lastPostedAt, /2023/);
    assert.ok(profile.activity.lastVisitedAt);
    assert.ok(profile.activity.lastActiveAt);
    assert.ok(profile.activity.timezone);
    assert.equal(profile.stats.friends, Number(stored.friends));
    assert.equal(new URL(profile.stats.friendsURL).searchParams.get("uid"), ownerIdentity.id);
    assert.equal(profile.stats.points, Number(stored.credits));
    assert.ok(profile.stats.credits.some(row => row.value === Number(stored.extcredits1)));
    assert.ok(!profile.stats.credits.some(row => ["Used Space", "Buyer Credit", "Credits"].includes(row.title)));
    assert.ok(profile.fields.some(field => elements(field.content).some(node => node.attributes.href === stored.site)));
    assert.equal(profile.fields.some(field => field.text === stored.bio), viewer === "2");
    assert.equal(profile.fields.some(field => field.text === stored.email), viewer === "1");
  }
  assert.equal(publicView.profile.activity.registeredIP, null);
  assert.equal(publicView.profile.activity.lastVisitIP, null);
  assert.ok(ownView.profile.activity.registeredIP.startsWith(stored.regip + ":"));
  assert.ok(ownView.profile.activity.lastVisitIP.startsWith(stored.lastip + ":"));
  for (const result of [
    await stranger.lookupMember({ id: "999999" }, native),
    await stranger.lookupMember({ username: "stock-nonexistent-profile" }, native),
    await stranger.lookupMember({ username: "stock-old-profile-name" }, native),
  ]) expect(result, "invalid");
  substitute = "owner";
  expect(await stranger.readMemberProfile({ id: "2" }, native), "invalid");
  substitute = "route";
  expect(await stranger.readMemberProfile({ username: "labmember" }, native), "invalid");
  substitute = "projection";
  expect(await stranger.readMemberProfile({ id: "2" }, native), "incomplete");
  substitute = undefined;
  state("native-member-profile-ordinary-layout");
  const ordinary = expect(await stranger.readMemberProfile({ id: "2" }, native), "member-profile");
  assert.deepEqual(ordinary.account, publicView.account);
  assert.deepEqual(ordinary.member, publicView.member);
  assert.ok(ordinary.profile.avatarURL);
  assert.equal(ordinary.profile.emailVerified, false);
  assert.equal(Number(state("observe-native-member-profile").emailstatus), 0);
  assert.deepEqual(ordinary.profile.stats, publicView.profile.stats);
  const visits = state("observe-native-member-profile-visits");
  assert.deepEqual(visits, [{ uid: 2, vuid: 1 }, { uid: 2, vuid: 3 }]);
  assert.equal(trace.length, 13);
  assert.ok(trace.every(row => row.path.startsWith(profilePath + "&")));
  return { sdkRequests: trace, nativeOnlyRequests: trace.length, postRequests: 0, visits,
    cases: { byID: true, byName: true, separateViewer: true, self: true, founder: true, privateBioOwnerOnly: true,
      emailFounderOnly: true, ipWithheldForStranger: true, ordinaryLayout: true, themedLayout: true, unknownTargetsRefused: true, historicalNameRefused: true,
      wrongOwnerRefused: true, wrongRouteRefused: true, structuredProjectionRefused: true } };
}
