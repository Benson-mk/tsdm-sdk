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
const fromFiles = mode === "--attended-files";
const fromBridge = mode === "--attended";
const attended = fromFiles || fromBridge;
assert.ok(
  (attended || mode === "--offline") &&
    archivePath &&
    deployment &&
    /^[1-9]\d*$/.test(boardId ?? "") &&
    (fromFiles ? input === undefined : input) &&
    !extra.length,
  "Usage: node scripts/check-live-guest-browser.mjs (--attended ARCHIVE HTTPS_ORIGIN BOARD_ID TAB_ID | --attended-files ARCHIVE HTTPS_ORIGIN BOARD_ID | --offline ARCHIVE HTTPS_ORIGIN BOARD_ID DOCUMENTS.json)",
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
let version;
let result;
let failure;
let phase = "install";
let inputLines;
let selectedTab = fromBridge ? input : undefined;
let visiblePost;
const emit = (event) => console.log(JSON.stringify(event));

// Keep only known labels from unsuccessful handoffs. Document payloads and tab
// identifiers never make it into a receipt.
function stop(reason) {
  failure = reason;
  throw new Error(reason);
}
function acceptDocument(document, request) {
  if (document?.type === "cancel") stop("cancelled");
  if (document?.type !== "document") stop("invalid-document");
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
  if (document.status !== 200 || document.redirected !== false)
    stop("non-public-response");
  if (document.guest !== true || document.visible !== true)
    stop("not-public-guest");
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
        const target = new URL(url);
        const index = requests.length;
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
        const visit = { route, method: "GET" };
        requests.push(visit);
        const request = {
          type: "request",
          id: randomUUID(),
          issuedAt: Date.now(),
          tab: selectedTab,
          ...(fromFiles && { journey }),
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
        const supplied = acceptDocument(document, request);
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
  const listing = await client.readBoard(
    `${origin}/forum.php?mod=forumdisplay&fid=${boardId}`,
    { representation: "native" },
  );
  if (
    listing.kind !== "board" ||
    listing.account.kind !== "guest" ||
    listing.board.id !== boardId
  )
    stop(failure ?? "board-unverified");
  const row = listing.board.threads.find(
    (item) => !item.moved && !item.restriction,
  );
  if (!row) stop("no-public-thread");

  phase = "thread";
  const opened = await client.readThread(row.url, { representation: "native" });
  if (
    opened.kind !== "thread" ||
    opened.account.kind !== "guest" ||
    opened.thread.id !== row.id
  )
    stop(failure ?? "thread-unverified");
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
  result = {
    outcome: "board-and-thread",
    thread: opened.thread.id,
    boardViewer: listing.account.kind,
    threadViewer: opened.account.kind,
    readablePost: post.id,
    readableCharacters: readable.length,
  };
} catch {
  process.exitCode = 1;
  result = { outcome: failure ?? "check-failed", failurePhase: phase };
} finally {
  if (inputLines) {
    inputLines.close();
    process.stdin.pause();
  }
  await rm(consumer, { recursive: true, force: true });
  emit({
    type: "receipt",
    observedAt: new Date().toISOString(),
    origin,
    board: boardId,
    archive: basename(archive),
    sdkVersion: version,
    archiveSha256: sha256,
    node: process.version,
    evidence:
      fromFiles &&
      (requests.length !== 2 ||
        requests.some((visit) => visit.navigation !== "after-request"))
        ? "operator-attested-visible-documents"
        : attended
          ? "operator-attested-fresh-navigation"
          : "offline-document-replay",
    requests,
    ...result,
  });
}
