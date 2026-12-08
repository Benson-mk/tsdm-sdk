import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const [mode, archivePath, deployment, boardId, input, ...extra] =
  process.argv.slice(2);
assert.match(process.version, /^v26\./);
const directFirst = mode === "--direct-first";
const expectedRestriction = mode === "--expect-signed-out-restriction";
const fromFiles = directFirst || mode === "--attended-files";
const fromBridge = mode === "--attended";
const attended = fromFiles || fromBridge;
assert.ok(
  (attended || expectedRestriction || mode === "--offline") &&
    archivePath &&
    deployment &&
    /^[1-9]\d*$/.test(boardId ?? "") &&
    (fromFiles || expectedRestriction ? input === undefined : input) &&
    !extra.length,
  "Usage: node scripts/check-live-guest-browser.mjs (--direct-first ARCHIVE HTTPS_ORIGIN BOARD_ID | --expect-signed-out-restriction ARCHIVE HTTPS_ORIGIN BOARD_ID | --attended ARCHIVE HTTPS_ORIGIN BOARD_ID TAB_ID | --attended-files ARCHIVE HTTPS_ORIGIN BOARD_ID | --offline ARCHIVE HTTPS_ORIGIN BOARD_ID DOCUMENTS.json)",
);
const origin = new URL(deployment).origin;
assert.equal(deployment, origin);
assert.equal(new URL(origin).protocol, "https:");
const tabId = /^[\w.:-]{1,128}$/;
if (fromBridge) assert.match(input, tabId);
const journey = fromFiles ? randomUUID() : undefined;

const archive = resolve(archivePath);
const bytes = await readFile(archive);
const sha256 = createHash("sha256").update(bytes).digest("hex");
const integrity =
  "sha512-" + createHash("sha512").update(bytes).digest("base64");
const consumer = await mkdtemp(join(tmpdir(), "tsdm-guest-documents-"));
const requests = [];
const directRequests = [];
const boardURL = `${origin}/forum.php?mod=forumdisplay&fid=${boardId}`;
const native = { representation: "native" };
let version;
let result;
let failure;
let phase = "install";
let inputLines;
let selectedTab = fromBridge ? input : undefined;
let visiblePost;
let interruptedThread;
const emit = (event) => console.log(JSON.stringify(event));

// Keep only known labels from unsuccessful handoffs. Document payloads and tab
// identifiers never make it into a receipt.
function stop(reason) {
  failure = reason;
  throw new Error(reason);
}
function acceptDocument(document, request, visit) {
  if (document?.type === "cancel") stop("cancelled");
  const refusal = fromFiles && document?.type === "refusal";
  const unavailableTarget =
    fromFiles && request.threadTarget && document?.type === "target-unavailable";
  if (!refusal && !unavailableTarget && document?.type !== "document")
    stop("invalid-document");
  if (document.url !== request.url) stop("wrong-url");
  if (
    typeof document.tab !== "string" ||
    !tabId.test(document.tab) ||
    (selectedTab !== undefined && document.tab !== selectedTab)
  )
    stop("wrong-tab");
  selectedTab ??= document.tab;
  if (attended) {
    if (
      document.requestId !== request.id ||
      (fromFiles && document.journey !== journey)
    )
      stop("wrong-request");
    const { navigatedAt, capturedAt } = document;
    if (
      !Number.isSafeInteger(navigatedAt) ||
      !Number.isSafeInteger(capturedAt) ||
      navigatedAt < 1 ||
      capturedAt < request.issuedAt ||
      (fromBridge && navigatedAt < request.issuedAt) ||
      capturedAt < navigatedAt ||
      capturedAt > Date.now() + 1_000
    )
      stop("not-fresh");
  }
  if (refusal) {
    if (
      document.reason !== "login-required" ||
      document.visible !== true ||
      (document.status !== null &&
        (!Number.isInteger(document.status) ||
          document.status < 100 ||
          document.status > 599)) ||
      ![null, false, true].includes(document.redirected)
    )
      stop("invalid-document");
    visit.outcome = document.reason;
    visit.status = document.status;
    visit.redirected = document.redirected;
    stop(document.reason);
  }
  if (document.status !== 200 || document.redirected !== false)
    stop("non-public-response");
  if (document.guest !== true || document.visible !== true)
    stop("not-public-guest");
  if (unavailableTarget) {
    visit.status = document.status;
    visit.outcome = "thread-target-missing";
    stop(visit.outcome);
  }
  if (
    typeof document.html !== "string" ||
    !document.html.trim() ||
    document.html.length > 4_000_000
  )
    stop("invalid-document");
  return document;
}

const text = (nodes) =>
  nodes
    .map((node) =>
      node.kind === "text"
        ? node.text
        : node.kind === "element"
          ? text(node.children)
          : "",
    )
    .join(" ");
const normalized = (value) => value.replace(/\s+/gu, " ").trim();
const containsWords = (value) => /[\p{L}\p{N}]/u.test(value);
const eligibleThread = (listing) =>
  listing.board.threads.find((item) => !item.moved && !item.restriction);

function publicRoute(url, options, index) {
  const target = new URL(url);
  const route = ["forumdisplay", "viewthread"][index];
  if (
    !route ||
    target.origin !== origin ||
    target.pathname !== "/forum.php" ||
    target.searchParams.get("mod") !== route ||
    !options?.fresh ||
    options.method !== undefined
  )
    stop("unexpected-sdk-request");
  return route;
}

async function checkDirect(createForumClient) {
  let boardResponse;
  let threadRequestURL;
  const client = createForumClient({
    origin,
    transport: {
      async request(url, options) {
        if (expectedRestriction && (directRequests.length || url !== boardURL))
          stop("unexpected-sdk-request");
        const route = publicRoute(url, options, directRequests.length);
        if (route === "viewthread") threadRequestURL = url;
        const visit = { route, method: "GET", status: null, redirect: null };
        directRequests.push(visit);
        const response = await fetch(url, {
          method: visit.method,
          credentials: "omit",
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(20_000),
        });
        visit.status = response.status;
        visit.redirect =
          response.status >= 300 && response.status < 400 ? "opaque" : "none";
        const received = {
          status: response.status,
          url: response.url,
          contentType: response.headers.get("content-type") ?? "",
          body: visit.redirect === "opaque" ? "" : await response.text(),
          redirect: visit.redirect,
          headers: {
            "cf-mitigated": response.headers.get("cf-mitigated") ?? undefined,
            "retry-after": response.headers.get("retry-after") ?? undefined,
            "cf-ray": response.headers.get("cf-ray") ?? undefined,
          },
        };
        if (expectedRestriction) boardResponse = received;
        return received;
      },
    },
  });
  phase = "board";
  const listing = await client.readBoard(boardURL, native);
  if (directRequests.length) directRequests.at(-1).outcome = listing.kind;
  if (failure) stop(failure);
  if (expectedRestriction) return checkRestriction(listing, boardResponse);
  if (listing.kind === "site-challenge") return;
  if (listing.kind !== "board") stop(listing.kind);
  if (listing.account.kind !== "guest" || listing.board.id !== boardId)
    stop("board-unverified");
  const row = eligibleThread(listing);
  if (!row) stop("no-public-thread");

  phase = "thread";
  const opened = await client.readThread(row.url, native);
  if (directRequests.length === 2) directRequests.at(-1).outcome = opened.kind;
  if (failure) stop(failure);
  if (opened.kind === "site-challenge") {
    interruptedThread = { id: row.id, rowURL: row.url, url: threadRequestURL };
    return;
  }
  if (opened.kind !== "thread") stop(opened.kind);
  if (opened.account.kind !== "guest" || opened.thread.id !== row.id)
    stop("thread-unverified");
  for (const post of opened.thread.posts) {
    if (post.restriction) continue;
    const readable = normalized(text(post.content));
    if (containsWords(readable))
      return success(listing, opened, post, readable);
  }
  stop("readable-post-unverified");
}

function checkRestriction(listing, response) {
  const restriction = refusalOutcome(listing.kind);
  if (!restriction)
    stop(listing.kind === "board" ? "restriction-not-observed" : listing.kind);
  if (
    directRequests.length !== 1 ||
    response?.url !== boardURL ||
    listing.sourceURL !== boardURL ||
    response.redirect !== "none" ||
    ![200, 401, 403].includes(response.status) ||
    listing.account.kind === "member"
  )
    stop("invalid-restriction-response");

  // The SDK can classify 401 or 403 by status. Require a usable response
  // envelope and reject evidence of verification before qualifying a refusal.
  const mitigation = response.headers["cf-mitigated"];
  if (mitigation !== undefined)
    stop(/(?:^|,)\s*challenge\s*(?:,|$)/i.test(mitigation)
      ? "challenge"
      : "invalid-restriction-response");
  const mediaType = response.contentType.split(";", 1)[0].trim().toLowerCase();
  const body = response.body.trim();
  let document = body;
  if (/^application\/(?:json|[\w.+-]+\+json)$/.test(mediaType)) {
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      stop("invalid-restriction-response");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      stop("invalid-restriction-response");
    document = typeof payload.document === "string" ? payload.document : "";
  } else if (
    mediaType !== "text/html" ||
    !body.startsWith("<") ||
    !/<[a-z][\w:-]*(?:\s[^<>]*)?\/?>/i.test(body)
  ) {
    stop("invalid-restriction-response");
  }
  if (
    /<title\b[^>]*>[^<]*(?:just a moment|checking your browser|安全验证|驗證您的瀏覽器)/i.test(document) ||
    /\sid\s*=\s*["']?(?:challenge-form|cf-challenge-running)(?=["'\s/>])/i.test(document)
  )
    stop("challenge");
  return { outcome: "signed-out-restriction", restriction };
}

function success(listing, opened, post, readable) {
  return {
    outcome: "board-and-thread",
    thread: opened.thread.id,
    boardViewer: listing.account.kind,
    threadViewer: opened.account.kind,
    readablePost: post.id,
    readableCharacters: readable.length,
  };
}

async function checkDocuments(createForumClient) {
  phase = "input";
  let lines;
  let documents;
  if (attended) {
    inputLines = createInterface({ input: process.stdin, crlfDelay: Infinity });
    lines = inputLines[Symbol.asyncIterator]();
  } else {
    documents = JSON.parse(await readFile(input, "utf8"));
    if (!Array.isArray(documents) || documents.length !== 2)
      stop("invalid-offline-documents");
  }

  const client = createForumClient({
    origin,
    transport: {
      async request(url, options) {
        const index = requests.length;
        const route = publicRoute(url, options, index);
        if (interruptedThread && index === 1 && url !== interruptedThread.url)
          stop("thread-target-url-changed");
        const visit = { route, method: "GET" };
        requests.push(visit);
        const request = {
          type: "request",
          id: randomUUID(),
          issuedAt: Date.now(),
          tab: selectedTab,
          ...(fromFiles && { journey }),
          ...(interruptedThread && index === 0 && {
            threadTarget: { id: interruptedThread.id, url: interruptedThread.url },
          }),
          url,
          method: "GET",
        };
        let document;
        if (attended) {
          emit(request);
          const line = await lines.next();
          if (line.done) stop("input-closed");
          const value = line.value.trim();
          if (fromFiles && value === "cancel") stop("cancelled");
          if (fromFiles && !isAbsolute(value)) stop("invalid-document");
          try {
            document = JSON.parse(
              fromFiles ? await readFile(value, "utf8") : value,
            );
          } catch {
            stop("invalid-document");
          }
        } else {
          document = documents[index];
        }
        const supplied = acceptDocument(document, request, visit);
        visit.status = supplied.status;
        if (fromFiles)
          visit.navigation =
            supplied.networkNavigation === true &&
            supplied.navigatedAt >= request.issuedAt
              ? "after-request"
              : "already-visible-or-cached";
        if (index === 1) visiblePost = supplied.post;
        // A host-supplied inert document, never a request made by this process.
        return {
          url,
          status: supplied.status,
          redirect: "none",
          contentType: "text/html",
          body: supplied.html,
        };
      },
    },
  });

  phase = "board";
  const listing = await client.readBoard(boardURL, native);
  if (
    listing.kind !== "board" ||
    listing.account.kind !== "guest" ||
    listing.board.id !== boardId
  )
    stop(failure ?? refusalOutcome(listing.kind) ?? "board-unverified");
  const row = interruptedThread
    ? listing.board.threads.find(
        (item) =>
          item.id === interruptedThread.id && !item.moved && !item.restriction,
      )
    : eligibleThread(listing);
  if (!row) stop(interruptedThread ? "thread-target-missing" : "no-public-thread");
  if (interruptedThread && row.url !== interruptedThread.rowURL)
    stop("thread-target-url-changed");

  phase = "thread";
  const opened = await client.readThread(row.url, native);
  if (
    opened.kind !== "thread" ||
    opened.account.kind !== "guest" ||
    opened.thread.id !== row.id
  )
    stop(failure ?? refusalOutcome(opened.kind) ?? "thread-unverified");
  const post = opened.thread.posts.find(
    (item) => item.id === visiblePost?.id && !item.restriction,
  );
  const excerpt =
    typeof visiblePost?.excerpt === "string" &&
    visiblePost.excerpt.length <= 512
      ? normalized(visiblePost.excerpt)
      : "";
  const readable = post && normalized(text(post.content));
  if (!readable || !containsWords(excerpt) || !readable.includes(excerpt))
    stop("readable-post-unverified");
  return success(listing, opened, post, readable);
}

function refusalOutcome(kind) {
  if (kind === "permission" || kind === "login") return kind;
}

try {
  await writeFile(
    join(consumer, "package.json"),
    '{"private":true,"type":"module"}\n',
  );
  execFileSync(
    "npm",
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--engine-strict",
      "--no-audit",
      "--no-fund",
      "--cache",
      join(consumer, "cache"),
      archive,
    ],
    { cwd: consumer, stdio: "pipe" },
  );
  const lock = JSON.parse(
    await readFile(join(consumer, "package-lock.json"), "utf8"),
  );
  const installed = lock.packages["node_modules/tsdm-sdk"];
  assert.equal(installed.integrity, integrity);
  version = installed.version;
  await writeFile(
    join(consumer, "public.mjs"),
    'export { createForumClient } from "tsdm-sdk";\n',
  );
  const { createForumClient } = await import(
    pathToFileURL(join(consumer, "public.mjs"))
  );

  if (directFirst || expectedRestriction) {
    result = await checkDirect(createForumClient);
    if (directFirst && !result)
      console.error(
        `SDK site-challenge at ${phase}. To continue, navigate the exact request URL in your chosen signed-out tab and share it with the bookmark. Type cancel to stop.`,
      );
  }
  if (!result && !expectedRestriction)
    result = await checkDocuments(createForumClient);
} catch {
  process.exitCode = 1;
  result = { outcome: failure ?? "check-failed", failurePhase: phase };
} finally {
  if (inputLines) {
    inputLines.close();
    process.stdin.pause();
  }
  await rm(consumer, { recursive: true, force: true });
  let evidence = "offline-document-replay";
  if (attended) evidence = "operator-attested-fresh-navigation";
  if (
    fromFiles &&
    (requests.length !== 2 ||
      requests.some((visit) => visit.navigation !== "after-request"))
  )
    evidence = "operator-attested-visible-documents";
  if ((directFirst || expectedRestriction) && requests.length === 0)
    evidence = "direct-http";
  emit({
    type: "receipt",
    observedAt: new Date().toISOString(),
    origin,
    board: boardId,
    archive: basename(archive),
    sdkVersion: version,
    archiveSha256: sha256,
    node: process.version,
    evidence,
    ...((directFirst || expectedRestriction) && { directRequests }),
    ...(expectedRestriction && {
      check: "expected-signed-out-restriction",
      verdict: result.outcome === "signed-out-restriction" ? "passed" : "failed",
      credentialPostCount: directRequests.filter(({ method }) => method === "POST")
        .length,
    }),
    ...(interruptedThread && { interruptedThreadId: interruptedThread.id }),
    requests,
    ...result,
  });
}
