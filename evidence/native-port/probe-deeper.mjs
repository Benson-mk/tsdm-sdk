import { createActivityClient, createCollectionClient, createMediaClient } from "../../dist/sdk/index.js";
import { byId, descendants, documentFrom, hasClass, label } from "../../src/forum-client/html.ts";

const origin = "https://www.tsdm39.com";
const guest = { memberId: "0", continuity: "native-research-guest" };
const app = "/plugin.php?id=tsdmapp%3Aapi&action=";
const threadId = "1273045";
const postId = "78497483";
const ratings = `/forum.php?mod=misc&action=viewratings&tid=${threadId}&pid=${postId}&infloat=yes&handlekey=viewratings&inajax=1&ajaxtarget=fwin_content_viewratings`;
const smileys = "/data/cache/common_smilies_var.js";
const collections = "/forum.php?mod=collection";
const receipt = {
  observedAt: new Date().toISOString(),
  origin,
  session: "signed-out",
  requests: [],
  simulatedApp404s: [],
  results: {},
};

function requireEvidence(condition, message) {
  if (!condition) throw new Error(message);
}

async function get(url, request, expectedPath, type) {
  requireEvidence(request.method === "GET" && request.effect === false, "Expected a read-only GET");
  requireEvidence(url === origin + expectedPath, "Unexpected native destination");
  requireEvidence(receipt.requests.length < 5, "Exceeded the native request limit");
  const observed = { path: expectedPath };
  receipt.requests.push(observed);
  const response = await fetch(url, {
    method: "GET",
    redirect: "manual",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const contentType = response.headers.get("content-type") ?? "";
  const challenge = response.headers.get("cf-mitigated") === "challenge";
  Object.assign(observed, { status: response.status, contentType, challenge });
  if (response.status !== 200 || response.url !== url || challenge || !type.test(contentType)) {
    await response.body?.cancel();
    throw new Error("Native response failed the HTTP and representation checks");
  }
  return { url, status: response.status, contentType, redirect: "none", body: await response.text() };
}

function simulatedUnavailable(url, request, action) {
  requireEvidence(url === origin + app + action, "Unexpected simulated App route");
  requireEvidence(request.method === "GET" && request.effect === false, "Expected a simulated read");
  requireEvidence(!receipt.simulatedApp404s.includes(action), "Duplicate simulated App response");
  receipt.simulatedApp404s.push(action);
  return { url, status: 404, contentType: "text/plain", redirect: "none", body: "" };
}

async function probeRatings() {
  let markers;
  const client = createActivityClient({
    origin,
    session: () => guest,
    transport: {
      async request(url, request) {
        if (url === origin + app + "status") return simulatedUnavailable(url, request, "status");
        const response = await get(url, request, ratings, /xml/i);
        const fragment = /<root>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/root>/.exec(response.body)?.[1];
        const doc = documentFrom(fragment ?? "");
        const table = descendants(doc, (node) => node.tagName === "table" && hasClass(node, "list"))[0];
        const head = table && descendants(table, (node) => node.tagName === "thead")[0];
        const data = table && descendants(table, (node) => node.tagName === "tbody");
        markers = {
          cdata: Boolean(fragment),
          expectedWindow: Boolean(byId(doc, "return_viewratings")),
          headers: head ? descendants(head, (node) => ["th", "td"].includes(node.tagName)).map(label) : [],
          rows: data?.flatMap((body) => descendants(body, (node) => node.tagName === "tr")).length ?? 0,
        };
        return response;
      },
    },
  });
  const result = await client.readActivity({ view: "ratings", threadId, postId });
  receipt.results.ratings = { ...markers, sdkResult: result.kind, decodedRows: result.rows?.length ?? null };
  requireEvidence(markers?.cdata && markers.expectedWindow && markers.rows > 0, "Ratings fragment lacks its expected evidence");
}

async function probeSmilies() {
  let markers;
  const client = createMediaClient({
    origin,
    session: () => guest,
    transport: {
      async request(url, request) {
        let response;
        if (url === origin + app + "smilies") {
          response = simulatedUnavailable(url, request, "smilies");
        } else {
          response = await get(url, request, smileys, /javascript|ecmascript|text\/plain/i);
          markers = {
            typeAssignments: [...response.body.matchAll(/\bsmilies_type\['_([1-9]\d*)'\]\s*=/g)].length,
            arrayPages: [...response.body.matchAll(/\bsmilies_array\[\d+\]\[\d+\]\s*=/g)].length,
          };
        }
        return { ...response, headers: {}, bytes: new TextEncoder().encode(response.body) };
      },
    },
  });
  const result = await client.readSmileys();
  receipt.results.smileys = {
    ...markers,
    sdkResult: result.kind,
    source: result.source ?? null,
    groups: result.groups?.length ?? null,
    items: result.items?.length ?? null,
  };
  requireEvidence(markers?.typeAssignments > 0 && markers.arrayPages > 0, "Smiley script lacks catalogue assignments");
}

async function probeCollections() {
  let expected = collections;
  let commentsView;
  const client = createCollectionClient({
    origin,
    session: () => null,
    transport: {
      async request(url, request) {
        const response = await get(url, request, expected, /^text\/html\b/i);
        if (expected.includes("&op=comment&")) {
          const doc = documentFrom(response.body);
          const main = byId(doc, "ct");
          commentsView = {
            main: Boolean(main),
            commentList: Boolean(main && descendants(main, (n) => hasClass(n, "xld")).length),
            commentForm: Boolean(main && descendants(main, (n) => n.tagName === "textarea").length),
            emptyMarker: Boolean(main && descendants(main, (n) => hasClass(n, "emp")).length),
          };
        }
        return response;
      },
    },
  });
  const directory = await client.readList({ tab: "recommended" });
  const result = { directory: directory.kind, entries: directory.items?.length ?? null };
  receipt.results.collections = result;
  const id = directory.items?.[0]?.id;
  requireEvidence(directory.kind === "list" && /^[1-9]\d*$/.test(id ?? ""), "No qualified collection in the native directory");

  expected = `${collections}&action=view&ctid=${id}`;
  const detail = await client.readDetail(id);
  Object.assign(result, { id, detail: detail.kind, threads: detail.threads?.length ?? null });
  requireEvidence(detail.kind === "detail" && detail.id === id, "The native detail did not identify the selected collection");

  expected = `${collections}&action=view&op=comment&ctid=${id}`;
  const comments = await client.readComments(id);
  Object.assign(result, { comments: comments.kind, commentView: commentsView });
  requireEvidence(commentsView, "The native comments request did not return usable HTTP evidence");
}

const failures = [];
for (const [name, run] of [["ratings", probeRatings], ["smileys", probeSmilies], ["collections", probeCollections]]) {
  try {
    await run();
  } catch (error) {
    failures.push({ name, reason: error.message });
  }
}
receipt.outcome = failures.length ? "incomplete" : "observed";
if (failures.length) {
  receipt.failures = failures;
  process.exitCode = 1;
}
console.log(JSON.stringify(receipt, null, 2));
