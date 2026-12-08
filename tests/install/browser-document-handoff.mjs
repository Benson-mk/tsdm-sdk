import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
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
const alternateHref = "forum.php?mod=viewthread&tid=84";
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
function publicCapture(
  event,
  storage,
  approve = true,
  { wallStatus, boardHrefs = [returnedHref], subjectHref = returnedHref, canonicalHref } = {},
) {
  const { origin: captureOrigin, searchParams } = new URL(event.url);
  const isBoard = searchParams.get("mod") === "forumdisplay";
  const element = (props) => ({ getClientRects: () => [1], ...props });
  const boardHeading = element({
    href: board.replace(origin, captureOrigin),
    innerText: "Example board",
  });
  const threadHeading = element({
    href: subjectHref ? new URL(subjectHref, captureOrigin).href : undefined,
    innerText: "Example thread",
  });
  const rows = boardHrefs.map((href) => {
    const url = new URL(href, captureOrigin);
    const rowAnchor = element({
      href: url.href,
      getAttribute: (name) => (name === "href" ? href : null),
      innerText: "Example thread",
    });
    return element({
      id: `normalthread_${url.searchParams.get("tid")}`,
      innerText: "Example thread",
      querySelector: (selector) => (selector === "a.xst" ? rowAnchor : null),
    });
  });
  const message = element({
    id: "postmessage_101",
    innerText: text,
    closest: () => ({ querySelector: () => null }),
  });
  const wall = element({
    innerText: "MEMBERS ONLY\n欢迎回来\n这是属于会员的交流空间。登录后，继续探索论坛里的精彩内容。",
    querySelector: (selector) =>
      selector === "h1, h2, [role=heading]"
        ? element({ innerText: "欢迎回来" })
        : null,
    querySelectorAll: (selector) =>
      selector === "a[href]"
        ? [
            element({
              href: `${captureOrigin}/member.php?mod=logging&action=login&referer=%2Fforum.php`,
            }),
            element({ href: `${captureOrigin}/member.php?mod=register` }),
          ]
        : [],
  });
  let captured;
  let downloaded = false;
  const isWall = wallStatus !== undefined;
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
          responseStatus: wallStatus ?? 200,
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
      querySelector: (selector) => {
        if (selector === "main#loginwall.card" && isWall) return wall;
        if (selector === "#threadlisttableid" && isBoard && !isWall)
          return element({});
        if (selector === "#postlist #thread_subject" && !isBoard && !isWall)
          return threadHeading;
        if (selector === 'link[rel="canonical"]' && canonicalHref)
          return {
            href: URL.canParse(canonicalHref, captureOrigin)
              ? new URL(canonicalHref, captureOrigin).href
              : canonicalHref,
          };
        if (selector === "#thread_subject")
          return element({ innerText: "Unrelated footer" });
        return null;
      },
      querySelectorAll: (selector) => {
        if (selector.startsWith("form#lsform"))
          return [element({ id: "lsform" })];
        if (selector.startsWith("#ct h1")) return [boardHeading];
        if (selector.startsWith("#threadlisttableid")) return rows;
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

async function directFirstCases() {
  // The CLI uses ordinary fetch against a disposable, loopback-only forum.
  execFileSync(
    "openssl",
    [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
      "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
      "-keyout", "key.pem", "-out", "cert.pem",
    ],
    { cwd: offlineDir, stdio: "pipe" },
  );
  const direct = [];
  let replies;
  const bodies = {
    board: boardHTML,
    thread: threadHTML,
    challenge: "<title>Just a moment</title>",
    "restricted-login": "<main><h1>Sign in</h1></main>",
    "restricted-permission": "<main><h1>Access denied</h1></main>",
    "native-login": '<div id="messagetext"><p>登录后，继续探索论坛里的精彩内容。</p></div>',
    "structured-permission": '{"ok":0,"message":"权限不足"}',
    "duplicate-challenge-header": "<main>Access denied</main>",
    "invalid-json": '{"login":',
    "invalid-html": "<main",
  };
  const server = createServer(
    {
      key: await readFile(join(offlineDir, "key.pem")),
      cert: await readFile(join(offlineDir, "cert.pem")),
    },
    (incoming, outgoing) => {
      const { method, url, headers } = incoming;
      const index = direct.length;
      direct.push({
        method,
        url,
        credentialed: Boolean(headers.cookie || headers.authorization),
      });
      const [status, kind] = replies[index] ?? [500, "unexpected"];
      if (kind === "network") {
        incoming.socket.destroy();
        return;
      }
      outgoing.writeHead(status, {
        "content-type": ["invalid-json", "structured-permission"].includes(kind)
          ? "application/json"
          : "text/html",
        ...(kind === "site-challenge" && { "cf-mitigated": "challenge" }),
        ...(kind === "duplicate-challenge-header" && { "cf-mitigated": ["challenge", "challenge"] }),
        ...(kind === "redirect" && { location: "/member.php?mod=logging" }),
        ...(kind === "restricted-permission" && { "set-cookie": "forum_session=fixture" }),
      });
      outgoing.end((bodies[kind] ?? "").replaceAll(origin, local));
    },
  );
  await new Promise((listening, failed) => {
    server.once("error", failed);
    server.listen(0, "127.0.0.1", listening);
  });
  const local = `https://127.0.0.1:${server.address().port}`;
  const restrictionCases = [
    ["accepts permission from the exact signed-out board request", 403, "restricted-permission", "permission", "signed-out-restriction"],
    ["accepts login from an HTTP 401 response", 401, "restricted-login", "login", "signed-out-restriction"],
    ["accepts a native login refusal with HTTP 200", 200, "native-login", "login", "signed-out-restriction"],
    ["accepts a structured permission refusal with HTTP 200", 200, "structured-permission", "permission", "signed-out-restriction"],
    ["fails when the board is readable", 200, "board", "board", "restriction-not-observed"],
    ["fails at a qualified challenge without a handoff", 403, "site-challenge", "site-challenge", "site-challenge"],
    ["fails at a challenge body labeled HTTP 403", 403, "challenge", "challenge", "challenge"],
    ["fails at a challenge body labeled HTTP 401", 401, "challenge", "login", "challenge"],
    ["fails at a challenge header labeled HTTP 401", 401, "site-challenge", "login", "challenge"],
    ["fails at repeated challenge headers labeled HTTP 403", 403, "duplicate-challenge-header", "permission", "challenge"],
    ["fails on an HTTP redirect without following it", 302, "redirect", "document-navigation", "document-navigation"],
    ["fails on an HTTP denial with malformed JSON", 403, "invalid-json", "permission", "invalid-restriction-response"],
    ["fails on an HTTP denial with malformed HTML", 401, "invalid-html", "login", "invalid-restriction-response"],
    ["fails on a network disconnect", null, "network", "network", "network"],
  ].map(([name, status, response, sdkOutcome, outcome]) => ({
    name: `expected restriction ${name}`,
    http: [[status, response]],
    expectedRestriction: true,
    sdkOutcome,
    outcome,
  }));
  try {
    for (const {
      name, http, browser = [], boardHrefs, outcome, expectedRestriction,
      sdkOutcome, threadIdentity, captureError,
    } of [
      ...restrictionCases,
      {
        name: "matching subject rejects a conflicting canonical thread ID",
        http: [[403, "site-challenge"]],
        browser: [200, 200],
        threadIdentity: { canonicalHref: "/thread-84-1-1.html" },
        captureError: /subject and canonical links disagree/i,
        outcome: "cancelled",
      },
      {
        name: "matching canonical rejects a conflicting subject thread ID",
        http: [[403, "site-challenge"]],
        browser: [200, 200],
        threadIdentity: { subjectHref: alternateHref, canonicalHref: returnedHref },
        captureError: /subject and canonical links disagree/i,
        outcome: "cancelled",
      },
      {
        name: "canonical link alone establishes the visible thread identity",
        http: [[403, "site-challenge"]],
        browser: [200, 200],
        threadIdentity: { subjectHref: null, canonicalHref: "/thread-42-1-1.html" },
        outcome: "board-and-thread",
      },
      {
        name: "matching subject and canonical accept the same thread ID",
        http: [[403, "site-challenge"]],
        browser: [200, 200],
        threadIdentity: { canonicalHref: "/thread-42-1-1.html" },
        outcome: "board-and-thread",
      },
      {
        name: "valid subject establishes identity when the canonical URL is unusable",
        http: [[403, "site-challenge"]],
        browser: [200, 200],
        threadIdentity: { canonicalHref: "https://[" },
        outcome: "board-and-thread",
      },
      {
        name: "qualified board challenge continues through the same chosen tab",
        http: [[403, "site-challenge"]],
        browser: [200, 200],
        outcome: "board-and-thread",
      },
      {
        name: "initial permission is terminal",
        http: [[403, "permission"]],
        outcome: "permission",
      },
      {
        name: "initial login is terminal",
        http: [[401, "login"]],
        outcome: "login",
      },
      {
        name: "unqualified verification page is terminal",
        http: [[200, "challenge"]],
        outcome: "challenge",
      },
      {
        name: "members-only browser board is terminal even with HTTP 200",
        http: [[403, "site-challenge"]],
        browser: ["wall-200"],
        outcome: "login-required",
      },
      {
        name: "members-only browser thread is terminal",
        http: [[503, "site-challenge"]],
        browser: [200, "wall-403"],
        outcome: "login-required",
      },
      {
        name: "members-only browser observation retains unknown status",
        http: [[403, "site-challenge"]],
        browser: ["wall-0"],
        outcome: "login-required",
      },
      {
        name: "ordinary successful HTTP needs no browser",
        http: [[200, "board"], [200, "thread"]],
        outcome: "board-and-thread",
      },
      {
        name: "thread challenge keeps the requested row after reordering",
        http: [[200, "board"], [403, "site-challenge"]],
        browser: [200, 200],
        boardHrefs: [alternateHref, returnedHref],
        outcome: "board-and-thread",
      },
      {
        name: "thread challenge stops when the originally requested row disappears",
        http: [[200, "board"], [403, "site-challenge"]],
        browser: [200],
        boardHrefs: [alternateHref],
        outcome: "thread-target-missing",
      },
      {
        name: "thread challenge stops when the original ID has a changed URL",
        http: [[200, "board"], [403, "site-challenge"]],
        browser: [200],
        boardHrefs: [returnedHref.replace("page%3D1", "page%3D2")],
        outcome: "thread-target-url-changed",
      },
    ]) {
      replies = http;
      direct.length = 0;
      const child = spawn(
        process.execPath,
        [
          checker,
          expectedRestriction ? "--expect-signed-out-restriction" : "--direct-first",
          archive, local, "17",
        ],
        {
          stdio: ["pipe", "pipe", "pipe"],
          env: {
            ...process.env,
            NODE_EXTRA_CA_CERTS: join(offlineDir, "cert.pem"),
            NODE_USE_ENV_PROXY: "0",
            NO_PROXY: "127.0.0.1",
          },
        },
      );
      const closed = new Promise((done) =>
        child.once("close", (...args) => done(args)),
      );
      const timeout = setTimeout(() => child.kill(), 15_000);
      let errors = "";
      child.stderr.setEncoding("utf8").on("data", (chunk) => {
        errors += chunk;
      });
      const stdout = createInterface({ input: child.stdout });
      const storage = new Map();
      const observed = [];
      let receipt;
      try {
        for await (const line of stdout) {
          const event = JSON.parse(line);
          if (event.type === "receipt") {
            receipt = event;
            continue;
          }
          const stage = observed.length;
          assert.equal(event.type, "request");
          assert.equal(
            direct.length,
            http.length,
            "HTTP must finish before the browser handoff",
          );
          assert.equal(event.url, [board, thread][stage]?.replace(origin, local));
          assert.equal(event.tab, stage ? tab : undefined);
          assert.deepEqual(
            event.threadTarget,
            stage === 0 && http[1]?.[1] === "site-challenge"
              ? { id: "42", url: thread.replace(origin, local) }
              : undefined,
          );
          const control = browser[stage];
          assert.ok(control, "unexpected browser request");
          const wallStatus = control === 200 ? undefined : Number(control.slice(5));
          const capture = { wallStatus, boardHrefs, ...threadIdentity };
          if (wallStatus !== undefined) {
            const declined = publicCapture(event, storage, false, capture);
            assert.equal(declined.downloaded, false);
          }
          const shared = publicCapture(event, storage, true, capture);
          if (stage === 1 && captureError) {
            assert.equal(shared.downloaded, false);
            assert.equal(shared.captured, undefined);
            assert.match(shared.alerts[0], captureError);
            observed.push(event);
            child.stdin.write("cancel\n");
            continue;
          }
          assert.deepEqual(shared.alerts, []);
          assert.equal(shared.downloaded, true);
          const payload = JSON.parse(await shared.captured.text());
          if (wallStatus !== undefined) {
            assert.equal(payload.type, "refusal");
            assert.equal(payload.html, undefined);
          }
          if (outcome === "thread-target-missing") {
            assert.equal(payload.type, "target-unavailable");
            assert.equal(payload.html, undefined);
          }
          observed.push(event);
          const file = join(offlineDir, `direct-first-${stage}.json`);
          await writeFile(file, JSON.stringify(payload));
          child.stdin.write(`${file}\n`);
        }
        const exit = await closed;
        assert.deepEqual(
          exit,
          [["board-and-thread", "signed-out-restriction"].includes(outcome) ? 0 : 1, null],
          errors,
        );
        assert.equal(receipt?.outcome, outcome, JSON.stringify(receipt) ?? errors);
        assert.equal(receipt.archiveSha256, sha256);
        assert.deepEqual(
          direct,
          [board, thread].slice(0, http.length).map((url) => ({
            method: "GET",
            url: url.slice(origin.length),
            credentialed: false,
          })),
        );
        assert.deepEqual(
          receipt.directRequests.map(({ route, status, outcome }) => [
            route, status, outcome,
          ]),
          http.map(([status, kind], i) => [
            ["forumdisplay", "viewthread"][i], status, sdkOutcome ?? kind,
          ]),
        );
        assert.equal(observed.length, browser.length);
        assert.equal(receipt.requests.length, browser.length);
        assert.equal(
          receipt.interruptedThreadId,
          http[1]?.[1] === "site-challenge" ? "42" : undefined,
        );
        if (outcome === "board-and-thread") {
          assert.equal(receipt.thread, "42");
          assert.equal(receipt.readablePost, "101");
        }
        if (expectedRestriction) {
          assert.equal(receipt.check, "expected-signed-out-restriction");
          assert.equal(receipt.evidence, "direct-http");
          assert.equal(receipt.thread, undefined);
          assert.equal(receipt.verdict, exit[0] === 0 ? "passed" : "failed");
          assert.equal(
            receipt.credentialPostCount,
            direct.filter(({ method }) => method === "POST").length,
          );
          assert.equal(receipt.credentialPostCount, 0);
          assert.equal(
            receipt.restriction,
            outcome === "signed-out-restriction" ? sdkOutcome : undefined,
          );
        } else {
          assert.equal(receipt.verdict, undefined);
          assert.equal(receipt.credentialPostCount, undefined);
        }
        if (outcome === "login-required") {
          assert.equal(receipt.requests.at(-1).outcome, "login-required");
          assert.equal(
            receipt.requests.at(-1).status,
            Number(browser.at(-1).slice(5)) || null,
          );
        }
        assert.ok(!JSON.stringify(receipt).includes(text));
        assert.ok(!JSON.stringify(receipt).includes(tab));
        console.log(
          JSON.stringify({ name, execution: "controlled-replay", ...receipt }),
        );
      } finally {
        clearTimeout(timeout);
        stdout.close();
        if (child.exitCode === null && child.signalCode === null) child.kill();
      }
    }
  } finally {
    await new Promise((done) => server.close(done));
  }
}

try {
  await directFirstCases();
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
          execution: "controlled-replay",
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
