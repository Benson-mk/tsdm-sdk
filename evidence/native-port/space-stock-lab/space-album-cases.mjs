import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

// Failures: App negotiation, implicit deletion, incorrect scope, inaccessible
// album treated as empty, a private picture leaked, or a foreign handoff.
export async function exerciseSpaceAlbums({ origin, sessions, fixture }) {
  const { publicAlbum, emptyAlbum, privateAlbum, publicPicture, privatePicture } = fixture("setup");
  const trace = [];
  let appRequests = 0;
  const space = (viewer) => createSpaceClient({
    origin, mode: "native", session: () => `stock-album-${viewer}`,
    transport: {
      async request(url, request) {
        const target = new URL(url);
        const app = target.pathname === "/plugin.php" ||
          ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key));
        if (app) appRequests++;
        assert.ok(!app);
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/home.php");
        assert.equal(request.method, "GET");
        const response = await sessions[viewer].request(url, request);
        trace.push({ path: `${target.pathname}${target.search}`, effect: request.effect, status: response.status });
        return {
          status: response.status, url, body: response.body, headers: response.headers,
          contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none",
        };
      },
    },
  });
  const owner = space("1");
  const visitor = space("2");
  const list = `${origin}/home.php?mod=space&do=album&uid=1&view=me`;
  const album = id => `${origin}/home.php?mod=space&do=album&uid=1&id=${id}`;
  const picture = id => `${origin}/home.php?mod=space&do=album&uid=1&picid=${id}`;

  const before = fixture("state");
  for (const url of [album(emptyAlbum), album(publicAlbum), album(privateAlbum)]) {
    assert.equal((await visitor.read(url)).kind, "requires-confirmation", JSON.stringify({ url, trace, before, state: fixture("state") }));
    assert.equal(trace.length, 0, "Opening a potentially cleaning album GET needs deliberate consent");
  }
  assert.equal((await visitor.read(`${picture(publicPicture)}&id=${emptyAlbum}`)).kind, "invalid");
  assert.equal(trace.length, 0, "A mixed album and photo address must not bypass the album consent check");
  assert.deepEqual(fixture("state"), before);

  const directory = await owner.read(list);
  assert.equal(directory.kind, "page", JSON.stringify(directory));
  assert.equal(directory.view, "albums");
  assert.equal(directory.owner?.id, "1");
  for (const id of [publicAlbum, emptyAlbum, privateAlbum])
    assert.ok(directory.entries.some(entry => entry.id === id));
  assert.equal(trace.at(-1).effect, false);

  const opened = await visitor.read(album(publicAlbum), { deliberate: true });
  assert.equal(opened.kind, "page", JSON.stringify(opened));
  assert.equal(opened.view, "photos");
  assert.equal(opened.owner?.id, "1");
  assert.deepEqual(opened.entries.map(entry => entry.id), [publicPicture]);
  assert.equal(trace.at(-1).effect, true);
  assert.notEqual(opened.entries[0].image, null);
  const offered = new URL(opened.entries[0].url);
  assert.equal(offered.searchParams.get("picid"), publicPicture);
  assert.equal(offered.searchParams.get("uid"), "1");
  const beforePhoto = trace.length;
  const handoff = await visitor.read(picture(publicPicture));
  assert.equal(handoff.kind, "document-navigation", JSON.stringify(handoff));
  assert.equal(handoff.destination, picture(publicPicture));
  assert.equal(trace.length, beforePhoto);
  const visible = await sessions["2"].request(handoff.destination);
  assert.equal(visible.status, 200);
  assert.match(visible.body, /Disposable public picture/);

  const refusal = await visitor.read(album(privateAlbum), { deliberate: true });
  assert.equal(refusal.kind, "permission", JSON.stringify(refusal));
  assert.deepEqual(fixture("state"), before, "A privacy refusal must preserve storage");
  const privateView = await owner.read(album(privateAlbum), { deliberate: true });
  assert.equal(privateView.kind, "page", JSON.stringify(privateView));
  assert.deepEqual(privateView.entries.map(entry => entry.id), [privatePicture]);

  const empty = await owner.read(album(emptyAlbum), { deliberate: true });
  assert.equal(empty.kind, "page", JSON.stringify(empty));
  assert.deepEqual(empty.entries, []);
  assert.deepEqual(fixture("state"), before, "The owner's empty album must survive its own view");

  const cleaned = await visitor.read(album(emptyAlbum), { deliberate: true });
  assert.ok(
    cleaned.kind === "document-navigation" ||
      (cleaned.kind === "permission" && /does not exist or is under moderation/.test(cleaned.message)),
    JSON.stringify(cleaned),
  );
  assert.deepEqual(fixture("state"), {
    ...before, albums: before.albums.filter(id => id !== emptyAlbum),
  });
  assert.equal(appRequests, 0);
  return { appRequests, nativeSDKRequests: trace.length, trace };
}
