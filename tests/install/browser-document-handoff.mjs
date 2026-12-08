import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const archive = resolve(process.argv[2]);
const sha256 = createHash("sha256")
  .update(await readFile(archive))
  .digest("hex");
const checker = fileURLToPath(
  new URL("../../scripts/check-live-guest-browser.mjs", import.meta.url),
);
const origin = "https://forum.invalid";
const board = `${origin}/forum.php?mod=forumdisplay&fid=17`;
const returnedHref = "forum.php?mod=viewthread&tid=42&extra=page%3D1";
const thread = `${origin}/${returnedHref}`;
const tab = "chosen-tab";
const text =
  "Fictional readable opening post. Do not retain this content in a receipt.";
const guest = '<form id="lsform"></form>';
const boardHTML = `${guest}<div id="ct"><h1><a href="${board}">Example board</a></h1></div><table id="threadlisttableid"><tbody id="normalthread_42"><tr><th><a class="xst" href="${thread}">Example thread</a></th></tr></tbody></table>`;
const threadHTML = `<link rel="canonical" href="${thread}">${guest}<div id="postlist"><a id="thread_subject" href="${thread}">Example thread</a><div id="post_101"><div id="postmessage_101">${text}</div></div></div>`;
const attached = (url) => ({
  type: "document",
  url,
  tab,
  status: 200,
  redirected: false,
  guest: true,
  visible: true,
  html: url === board ? boardHTML : threadHTML,
  ...(url === thread && { post: { id: "101", excerpt: text } }),
});

// Run the actual encoded bookmark in a controlled DOM without opening Chrome.
const bookmark = execFileSync(
  process.execPath,
  [
    fileURLToPath(
      new URL(
        "../../scripts/make-guest-share-bookmarklet.mjs",
        import.meta.url,
      ),
    ),
  ],
  { encoding: "utf8" },
).trim();
const bookmarkCode = decodeURIComponent(bookmark.slice("javascript:".length));
function publicCapture(event, storage, approve = true) {
  const isBoard = event.url === board;
  const element = (props) => ({ getClientRects: () => [1], ...props });
  const boardHeading = element({ href: board, innerText: "Example board" });
  const threadHeading = element({
    href: thread,
    getAttribute: (name) => (name === "href" ? returnedHref : null),
    innerText: "Example thread",
  });
  const row = element({
    id: "normalthread_42",
    innerText: "Example thread",
    querySelector: (selector) => (selector === "a.xst" ? threadHeading : null),
  });
  const message = element({
    id: "postmessage_101",
    innerText: text,
    closest: () => ({ querySelector: () => null }),
  });
  let captured;
  let downloaded = false;
  class BrowserURL extends URL {
    static createObjectURL(blob) {
      captured = blob;
      return "blob:fixture";
    }
    static revokeObjectURL() {}
  }
  const root = {};
  root.top = root;
  const alerts = [];
  runInNewContext(bookmarkCode, {
    window: root,
    location: { href: event.url },
    URL: BrowserURL,
    Blob,
    getComputedStyle: () => ({ visibility: "visible" }),
    performance: {
      timeOrigin: event.issuedAt,
      getEntriesByType: () => [
        {
          name: event.url,
          responseStatus: 200,
          redirectCount: 0,
          type: "navigate",
          transferSize: 200,
          startTime: 0,
        },
      ],
    },
    document: {
      hidden: false,
      title: "Example forum",
      createElement: () => ({
        click: () => {
          downloaded = true;
        },
      }),
      querySelector: (selector) =>
        selector === "#postlist #thread_subject" && !isBoard
          ? threadHeading
          : selector === "#thread_subject"
            ? element({ innerText: "Unrelated footer" })
            : null,
      querySelectorAll: (selector) => {
        if (selector.startsWith("form#lsform"))
          return [element({ id: "lsform" })];
        if (selector.startsWith("#ct h1")) return [boardHeading];
        if (selector.startsWith("#threadlisttableid")) return [row];
        if (selector.startsWith("#postlist")) return [message];
        return [];
      },
    },
    prompt: () => JSON.stringify(event),
    confirm: () => approve,
    alert: (message) => alerts.push(message),
    sessionStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    crypto: { randomUUID: () => tab },
    setTimeout: () => {},
  });
  return { captured, downloaded, alerts };
}

const offlineDir = await mkdtemp(join(tmpdir(), "tsdm-attended-test-"));
const offline = join(offlineDir, "offline.json");
await writeFile(offline, JSON.stringify([attached(board), attached(thread)]));
try {
  for (const [name, rejectAt, alter, expected] of [
    ["attended navigation protocol", null, null, "board-and-thread"],
    ["saved documents", null, null, "board-and-thread"],
    ["files fresh", null, null, "board-and-thread"],
    [
      "files already-visible board",
      0,
      (doc) => ({ ...doc, navigatedAt: 1 }),
      "board-and-thread",
    ],
    [
      "files cached board",
      0,
      (doc) => ({ ...doc, networkNavigation: false }),
      "board-and-thread",
    ],
    [
      "files wrong run",
      0,
      (doc) => ({ ...doc, journey: "different-run" }),
      "wrong-request",
    ],
    [
      "files wrong tab on thread",
      1,
      (doc) => ({ ...doc, tab: "other-tab" }),
      "wrong-tab",
    ],
    ["different URL", 0, (doc) => ({ ...doc, url: thread }), "wrong-url"],
    [
      "different tab on thread",
      1,
      (doc) => ({ ...doc, tab: "other-tab" }),
      "wrong-tab",
    ],
    [
      "different tab on board",
      0,
      (doc) => ({ ...doc, tab: "other-tab" }),
      "wrong-tab",
    ],
    [
      "previous board navigation",
      0,
      (doc) => ({ ...doc, navigatedAt: 1 }),
      "not-fresh",
    ],
    [
      "old saved transcript presented as attended",
      0,
      (doc) => attached(doc.url),
      "wrong-request",
    ],
    [
      "not visibly guest",
      0,
      (doc) => ({ ...doc, guest: false }),
      "not-public-guest",
    ],
    ["challenge", 0, (doc) => ({ ...doc, status: 403 }), "non-public-response"],
    [
      "SDK sees no guest marker",
      0,
      (doc) => ({ ...doc, html: doc.html.replace(guest, "") }),
      "board-unverified",
    ],
    [
      "different visible post text",
      1,
      (doc) => ({ ...doc, post: { ...doc.post, excerpt: "Different text." } }),
      "readable-post-unverified",
    ],
    ["operator cancels", 0, () => ({ type: "cancel" }), "cancelled"],
    ["handoff closes", 0, () => null, "input-closed"],
  ]) {
    const saved = name === "saved documents";
    const files = name.startsWith("files ");
    const success = expected === "board-and-thread";
    const runtime = saved
      ? ["--offline", archive, origin, "17", offline]
      : files
        ? ["--attended-files", archive, origin, "17"]
        : ["--attended", archive, origin, "17", tab];
    const child = spawn(process.execPath, [checker, ...runtime], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const requests = [];
    const storage = new Map();
    let receipt;
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (value) => {
      errors += value;
    });
    const timeout = setTimeout(() => child.kill(), 10_000);
    const stdout = createInterface({ input: child.stdout });
    try {
      for await (const line of stdout) {
        const event = JSON.parse(line);
        if (event.type === "request") {
          const stage = requests.length;
          requests.push(event);
          assert.equal(event.url, [board, thread][stage]);
          assert.equal(event.tab, files && stage === 0 ? undefined : tab);
          let doc = {
            ...attached(event.url),
            requestId: event.id,
            ...(files && { journey: event.journey, networkNavigation: true }),
            navigatedAt: event.issuedAt,
            capturedAt: Date.now(),
          };
          if (files) {
            if (stage === 0) {
              const declined = publicCapture(event, storage, false);
              assert.equal(declined.downloaded, false);
              assert.equal(storage.size, 0);
            } else {
              const otherTab = publicCapture(event, new Map());
              assert.equal(otherTab.downloaded, false);
              assert.match(otherTab.alerts[0], /same tab/);
            }
            const shared = publicCapture(event, storage);
            assert.deepEqual(shared.alerts, []);
            assert.equal(shared.downloaded, true);
            doc = JSON.parse(await shared.captured.text());
            if (stage === 0)
              assert.ok(
                doc.html.includes(
                  `href="${returnedHref.replaceAll("&", "&amp;")}"`,
                ),
                "preserves the observed board href",
              );
            assert.equal(storage.size, stage === 0 ? 1 : 0);
          }
          const response = stage === rejectAt ? alter(doc) : doc;
          if (response === null) child.stdin.end();
          else if (files) {
            const file = join(offlineDir, `capture-${stage}.json`);
            await writeFile(file, JSON.stringify(response));
            child.stdin.write(`${file}\n`);
          } else child.stdin.write(`${JSON.stringify(response)}\n`);
        } else {
          assert.equal(event.type, "receipt");
          receipt = event;
        }
      }
      if (child.exitCode === null && child.signalCode === null)
        await new Promise((done) => child.once("exit", done));
      assert.equal(child.signalCode, null, errors);
      assert.equal(
        receipt?.outcome,
        expected,
        JSON.stringify(receipt) ?? errors,
      );
      assert.equal(child.exitCode, success ? 0 : 1, errors);
      assert.equal(receipt.archiveSha256, sha256);
      assert.equal(
        receipt.evidence,
        saved
          ? "offline-document-replay"
          : files && name !== "files fresh"
            ? "operator-attested-visible-documents"
            : "operator-attested-fresh-navigation",
      );
      assert.equal(receipt.requests.length, success ? 2 : rejectAt + 1);
      assert.equal(requests.length, saved ? 0 : receipt.requests.length);
      if (success) {
        assert.equal(receipt.thread, "42");
        assert.equal(receipt.readablePost, "101");
      }
      assert.ok(!JSON.stringify(receipt).includes(text));
      assert.ok(!JSON.stringify(receipt).includes(tab));
      console.log(
        JSON.stringify({
          name,
          outcome: receipt.outcome,
          evidence: receipt.evidence,
          archiveSha256: sha256,
        }),
      );
    } finally {
      clearTimeout(timeout);
      stdout.close();
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
  }
} finally {
  await rm(offlineDir, { recursive: true, force: true });
}
