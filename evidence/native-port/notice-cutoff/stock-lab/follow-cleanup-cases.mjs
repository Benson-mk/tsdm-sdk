import assert from "node:assert/strict";

const feed = "/home.php?mod=follow&do=feed&view=follow";
const followers = uid => `/home.php?mod=follow&do=follower&uid=${uid}`;
const policy = "native-quiet-required";

export async function exerciseFollowCleanup({ origin, owner, other, observer, ackClient, fixture, overlap, checkHeader }) {
  const state = () => {
    const snapshot = fixture("follow-cleanup-observe");
    snapshot.rows = snapshot.rows.map(row => ({ ...row, new: Number(row.new), from_num: Number(row.from_num) }));
    return snapshot;
  };
  const seed = name => fixture("seed-follow-cleanup", name);
  const cases = [];
  const failures = [];
  const routes = [
    { type: "follow", path: feed },
    { type: "follower", path: followers(1), name: "labmember" },
  ];

  async function add(session, uid) {
    const path = `/home.php?mod=follow&do=view&uid=${uid}`;
    const profile = await session.request(path);
    assert.equal(profile.status, 200);
    const target = [...profile.body.matchAll(/<a\b[^>]*href="([^"]+)"/g)]
      .map(([, href]) => new URL(href.replaceAll("&amp;", "&"), origin))
      .find(url => url.origin === origin && url.pathname === "/home.php" && url.searchParams.get("mod") === "spacecp" &&
        url.searchParams.get("ac") === "follow" && url.searchParams.get("op") === "add" &&
        url.searchParams.get("fuid") === String(uid) && !url.searchParams.has("special"));
    assert.ok(target, "Stock profile must supply the follow action");
    assert.match(target.searchParams.get("hash"), /^[a-f0-9]{8}$/);
    const response = await session.request(target.href, { referer: new URL(path, origin).href });
    assert.equal(response.status, 200);
    assert.match(response.body, /Followed successfully/i);
  }

  function assertFollowers(body, name, highlighted) {
    const list = body.match(/<ul class="flw_ulist">([\s\S]*?)<\/ul>/)?.[1];
    assert.ok(list, "Stock follower list must be present");
    const entry = [...list.matchAll(/<li class="(cl(?: unread)?)">([\s\S]*?)<\/li>/g)]
      .find(([, , html]) => html.includes(`title="${name}"`));
    assert.ok(entry, `Fixture follower ${name} must be listed`);
    assert.equal(entry[1], highlighted ? "cl unread" : "cl", `Highlight for ${name}`);
  }

  async function visit({ path, name }, highlighted = false) {
    const response = await owner.request(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers["content-type"] ?? "", /^text\/html\b/);
    if (name) assertFollowers(response.body, name, highlighted);
    else assert.match(response.body, /id="flw_header"/);
    return response.status;
  }

  function expect(snapshot, { rows, total, map, remote }) {
    assert.deepEqual(snapshot.rows, rows, "Notice IDs, flags and grouped counts");
    assert.equal(Number(snapshot.prompts.newprompt), total, "Raw notice total");
    assert.equal(Number(snapshot.prompts.newpm), 7, "Independent PM total");
    assert.deepEqual(snapshot.category, map, "Raw badge map");
    assert.equal(snapshot.storedMap === null, Object.keys(map).length === 0, "Presence of the stored badge map");
    assert.deepEqual(snapshot.other, remote, "Remote rows, notice total, PM total and raw map");
  }

  async function check(name, run) {
    try {
      cases.push({ name, ...await run() });
    } catch (error) {
      failures.push({ name, error: error.message });
    }
  }

  await add(other, 1);
  await add(owner, 2);
  const native = state();
  assert.deepEqual(native.rows.map(row => [row.type, Number(row.new), Number(row.from_id), Number(row.from_num)]), [["follower", 1, 2, 1]]);
  assert.deepEqual(native.other[0].map(row => [row.type, Number(row.new), Number(row.from_id)]), [["follower", 1, 1]]);
  cases.push({ name: "native-follow-produced-both-follower-notices" });

  seed("mixed");
  const original = state();
  assert.deepEqual(original.rows.map(row => [row.type, Number(row.new), Number(row.from_num)]),
    [["follow", 0, 3], ["follow", 1, 4], ["follower", 1, 5], ["follower", 0, 0], ["system", 1, 9]]);
  await visit({ path: followers(2), name: "labfounder" });
  assert.deepEqual(state(), original, "Remote navigation must preserve both members' notices and badges");
  await checkHeader(other, 2, { system: 1 });
  cases.push({ name: "remote-followers-preserve-both-members", status: 200 });

  const feedStatus = await visit(routes[0]);
  const afterFeed = original.rows.filter(row => row.type !== "follow");
  expect(state(), { rows: afterFeed, total: 3, map: { follower: 1, system: 2 }, remote: original.other });
  await checkHeader(observer, 3, { system: 2 });
  cases.push({ name: "feed-deletes-read-and-unread-follow-only", status: feedStatus });

  // The newest matching row is read history. Stock uses it for the one
  // available highlight slot and deletes it along with the older unread row.
  const followerStatus = await visit(routes[1], true);
  expect(state(), { rows: original.rows.filter(row => row.type === "system"), total: 2, map: { system: 2 }, remote: original.other });
  await visit(routes[1]);
  await checkHeader(observer, 2, { system: 2 });
  cases.push({ name: "own-followers-highlight-from-history-and-delete-only-follower", status: followerStatus });

  seed("unlisted-newest");
  const unlisted = state();
  await visit(routes[1]);
  expect(state(), { rows: unlisted.rows.filter(row => row.type !== "follower"), total: 3,
    map: { follow: 1, system: 2 }, remote: unlisted.other });
  cases.push({ name: "follower-badge-count-limits-highlight-selection" });

  for (const shape of ["no-key", "hidden-map"]) {
    seed(shape);
    const prior = state();
    for (const route of routes) await visit(route);
    assert.deepEqual(state(), prior);
    cases.push({ name: `${shape}-preserves-read-and-unread-history` });
  }

  for (const route of routes) {
    const { type, path, name } = route;
    seed(type);
    const prior = state();
    await visit(route, Boolean(name));
    expect(state(), { rows: prior.rows.filter(row => row.type !== type), total: 0, map: [], remote: prior.other });
    await checkHeader(observer, 0, {});
    cases.push({ name: `${type}-last-key-removes-map-and-zeroes-total` });

    if (!ackClient) continue;
    await check(`${type}-projection-failure-rolls-back`, async () => {
      seed(type);
      const before = state();
      fixture("inject-ack-failure");
      try {
        const response = await owner.request(path);
        assert.equal(response.status, 503);
        assert.deepEqual(state(), before, "A prompt-store failure must roll back deleted history");
        return { status: response.status };
      } finally {
        fixture("remove-ack-failure");
      }
    });

    for (const order of ["cleanup-first-exact-cutoff", "cutoff-first-exact-cutoff", "cutoff-first-older-only"]) {
      await check(`${type}-${order}`, async () => {
        seed("mixed");
        const proof = await ackClient.pollUnreadNotices({ since: 0, coverage: "account", policy });
        assert.equal(proof.accountCoverage, "exhausted");
        assert.equal(proof.rows.length, 3);
        assert.ok(proof.rows.every(row => row.dateline < proof.nextSince));
        const cleanupFirst = order === "cleanup-first-exact-cutoff";
        const olderOnly = order === "cutoff-first-older-only";
        const { id } = fixture("place-follow-cleanup-cutoff", type, olderOnly ? "older" : String(proof.nextSince));
        const before = state();
        assert.deepEqual(before.rows.filter(row => row.new && Number(row.dateline) >= proof.nextSince).map(row => String(row.id)), olderOnly ? [] : [id]);
        const open = () => visit(route, Boolean(name) && !olderOnly);
        const acknowledge = () => ackClient.acknowledgeAllUnreadNotices(proof);
        const { results, waits } = await overlap(id, ...(cleanupFirst ? [open, acknowledge] : [acknowledge, open]));
        assert.deepEqual(waits, ["grouped-notice-row", "recipient-member-row"]);
        const kept = olderOnly ? before.rows : before.rows.filter(row => row.type !== type);
        const cleared = cleanupFirst || olderOnly;
        const remaining = cleared ? kept.map(row => Number(row.new) ? { ...row, new: 0, from_num: 0 } : row) : kept;
        const map = cleared ? [] : type === "follow" ? { follower: 1, system: 2 } : { follow: 1, system: 2 };
        const acknowledgement = cleared ? "cleared" : "newer-unread";
        assert.deepEqual(results[cleanupFirst ? 1 : 0], { kind: acknowledgement });
        expect(state(), { rows: remaining, total: cleared ? 0 : 3, map, remote: before.other });
        return { status: results[cleanupFirst ? 0 : 1], waits, acknowledgement };
      });
    }
  }
  return { cases, failures };
}
