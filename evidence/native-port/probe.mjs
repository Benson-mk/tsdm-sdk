import { createForumClient } from "../../dist/sdk/index.js";
import { attr, byId, descendants, documentFrom } from "../../src/forum-client/html.ts";

const origin = "https://www.tsdm39.com";
const boardId = "17";
const native = { representation: "native" };
const requests = [];
const receipt = {
  observedAt: new Date().toISOString(),
  origin,
  session: "signed-out",
  requests,
  results: {},
};

class ProbeFailure extends Error {}

function requireEvidence(condition, message) {
  if (!condition) throw new ProbeFailure(message);
}

async function request(url) {
  const target = new URL(url);
  requireEvidence(
    target.origin === origin &&
      !target.username &&
      !target.password &&
      target.pathname === "/forum.php" &&
      [null, "forumdisplay", "viewthread"].includes(target.searchParams.get("mod")) &&
      [...target.searchParams.keys()].every((key) =>
        ["mod", "fid", "tid", "page", "extra", "showoldetails"].includes(key),
      ) &&
      requests.length < 4,
    "Unexpected native request",
  );
  const observed = { path: target.pathname + target.search };
  requests.push(observed);
  const response = await fetch(target, {
    method: "GET",
    credentials: "omit",
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  const contentType = response.headers.get("content-type") ?? "";
  const challenge = response.headers.get("cf-mitigated") === "challenge";
  Object.assign(observed, { status: response.status, contentType, challenge });
  if (response.status !== 200 || challenge || !/^text\/html\b/i.test(contentType)) {
    await response.body?.cancel();
    throw new ProbeFailure("Expected a native HTML response without a redirect or challenge");
  }
  return {
    url: response.url,
    status: response.status,
    contentType,
    body: await response.text(),
    redirect: "none",
  };
}

function qualifiedRead(result, kind) {
  requireEvidence(result.kind === kind, `Expected ${kind}, received ${result.kind}`);
  requireEvidence(result.account.kind === "guest", `Expected guest identity for ${kind}`);
  return result[kind];
}

function rosterDestination(document) {
  const section = byId(document, "online");
  const expand = section && descendants(section, (node) =>
    node.tagName === "a" && attr(node, "href").includes("showoldetails=yes"),
  )[0];
  requireEvidence(expand, "Homepage did not offer native roster expansion");
  const url = new URL(attr(expand, "href"), origin);
  requireEvidence(
    url.origin === origin &&
      url.pathname === "/forum.php" &&
      url.search === "?showoldetails=yes",
    "Unexpected roster expansion destination",
  );
  url.hash = "";
  return url.href;
}

async function probe() {
  let homeDocument;
  const client = createForumClient({
    origin,
    transport: {
      async request(url) {
        const response = await request(url);
        if (requests.length === 1) homeDocument = documentFrom(response.body);
        return response;
      },
    },
  });
  const home = qualifiedRead(await client.readHomepage(undefined, native), "homepage");
  receipt.results.homepage = { groups: home.groups.length };
  const boardLink = home.groups.flatMap((group) => group.boards).find((board) => board.id === boardId);
  requireEvidence(boardLink, "Homepage did not offer the reference board");
  const board = qualifiedRead(await client.readBoard(boardLink.url, native), "board");
  requireEvidence(board.id === boardId, "Returned board ID differs from the reference board");
  receipt.results.board = { id: board.id, rows: board.threads.length };

  const row = board.threads.find((item) => !item.moved && !item.restriction && !item.pinned);
  requireEvidence(row, "Board did not offer an eligible thread");
  const thread = qualifiedRead(await client.readThread(row.url, native), "thread");
  requireEvidence(thread.id === row.id, "Returned thread ID differs from the selected thread");
  const readablePosts = thread.posts.filter((post) => !post.restriction && post.content.length > 0);
  requireEvidence(readablePosts.length > 0, "Thread did not contain a readable post");
  receipt.results.thread = { id: thread.id, posts: thread.posts.length, readablePosts: readablePosts.length };

  const response = await request(rosterDestination(homeDocument));
  const section = byId(documentFrom(response.body), "online");
  const list = section && byId(section, "onlinelist");
  requireEvidence(list, "Expanded response did not contain the native roster");
  const rows = descendants(list, (node) => node.tagName === "li");
  const linkedRows = rows.filter((row) =>
    descendants(row, (node) => {
      if (node.tagName !== "a" || !attr(node, "href")) return false;
      const url = URL.parse(attr(node, "href"), origin);
      return url?.origin === origin &&
        url.pathname === "/home.php" &&
        /^[1-9]\d*$/.test(url.searchParams.get("uid") ?? "");
    }).length > 0,
  );
  requireEvidence(linkedRows.length > 0, "Expanded roster did not establish any profile links");
  receipt.results.homepageRoster = { rows: rows.length, linkedRows: linkedRows.length };
}

try {
  await probe();
  receipt.outcome = "verified";
} catch (error) {
  receipt.outcome = "incomplete";
  receipt.failure = error instanceof ProbeFailure ? error.message : error.cause?.code ?? error.name;
  process.exitCode = 1;
}
console.log(JSON.stringify(receipt, null, 2));
