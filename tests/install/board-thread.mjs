import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createForumClient } from "tsdm-sdk";

const fixtureRoot = process.env.TSDM_READ_FIXTURES;
const pins = JSON.parse(
  readFileSync(new URL("./board-thread-pins.json", import.meta.url)),
);
const fixture = (name) => {
  const path = `${name.includes("/") ? name.replace(/^\.\//, "") : `tsdmapp/${name}`}`;
  const body = readFileSync(join(fixtureRoot, path), "utf8");
  assert.equal(
    createHash("sha256").update(body).digest("hex"),
    pins.files[path],
  );
  return body;
};
const json = (name) => JSON.parse(fixture(`${name}.json`));
const origin = "https://forum.test";
const board = (id, query = "") =>
  `${origin}/forum.php?mod=forumdisplay&fid=${id}${query}`;
const thread = (id, query = "") =>
  `${origin}/forum.php?mod=viewthread&tid=${id}${query}`;
const exact = (pid, tid) =>
  `${origin}/forum.php?mod=redirect&goto=findpost${tid ? `&ptid=${tid}` : ""}&pid=${pid}`;
const last = (id) => `${origin}/forum.php?mod=redirect&goto=lastpost&tid=${id}`;
const structured = { representation: "structured" };
const native = { representation: "native" };
const observations = [];
const visible = (nodes) =>
  nodes.map((n) => (n.kind === "text" ? n.text : visible(n.children))).join("");

function setup(name, ...answers) {
  const requests = [];
  const client = createForumClient({
    origin,
    transport: {
      async request(url, { fresh }) {
        assert.equal(fresh, true);
        const target = new URL(url);
        assert.equal(target.origin, origin);
        const request = { path: target.pathname, query: {} };
        for (const [key, value] of target.searchParams) {
          // Record which representation was dispatched without retaining the detector value.
          request.query[key] = key === "tsdmapp" ? "present" : value;
        }
        requests.push(request);
        const answer = answers.shift();
        assert.ok(answer, "no unplanned GET");
        const { body, omitRedirect, ...options } = answer;
        return {
          status: 200,
          url,
          ...(!omitRedirect && { redirect: "none" }),
          contentType:
            typeof body === "string" ? "text/html" : "application/json",
          body: typeof body === "string" ? body : JSON.stringify(body),
          ...options,
        };
      },
    },
  });
  return {
    client,
    requests,
    done(result, observed) {
      assert.equal(answers.length, 0);
      assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
      observations.push({ name, observed, requests });
    },
  };
}
function resultOf(result, kind) {
  assert.equal(result.kind, kind, result.message);
  return result[kind];
}

{
  const run = setup("FID 12 document-free", { body: json("forum_v2_fid12") });
  const result = await run.client.readBoard(board(12), structured);
  const view = resultOf(result, "board");
  const ids = view.threads.map((row) => row.id);
  assert.deepEqual(
    ids,
    [
      9199945, 9199944, 9199943, 9199884, 9199882, 9199881, 9199868, 9199833,
      9199832, 9199831, 9199665, 9199648, 9199623, 9199607, 9199587, 9199572,
      9199553, 9199360, 9199355, 9199354,
    ].map(String),
  );
  assert.equal(view.title, "繪圖・插畫");
  assert.equal(view.pages.current, "1");
  assert.equal(view.pages.total, "10");
  assert.equal(result.account.id, "35");
  assert.equal(run.requests[0].query.nodoc, "1");
  run.done(result, {
    id: view.id,
    ids,
    page: view.pages.current,
    total: view.pages.total,
    viewer: result.account.id,
  });
}
{
  const run = setup(
    "Guest homepage, section, board, subforum link and returned thread",
    { body: json("index_v5_guest") },
    { body: json("index_v5_guest") },
    { body: json("forum_v2_fid2_guest") },
    { body: json("thread_v3_plain_guest") },
  );
  const result = await run.client.readHomepage(undefined, structured);
  const home = resultOf(result, "homepage");
  assert.equal(result.account.kind, "guest");
  assert.equal(home.groups.length, 5);
  const selected = await run.client.readHomepage(
    home.groups[0].sourceURL,
    structured,
  );
  const section = resultOf(selected, "homepage");
  assert.equal(section.groups.length, 1);
  const view = resultOf(
    await run.client.readBoard(section.groups[0].boards[0].url, structured),
    "board",
  );
  assert.equal(view.id, "2");
  assert.equal(view.boards[0].id, "15");
  const opened = await run.client.readThread(
    view.threads.find((row) => row.id === "9199345").url,
    structured,
  );
  const posts = resultOf(opened, "thread").posts;
  assert.equal(opened.account.kind, "guest");
  assert.deepEqual(
    posts.map((p) => p.id),
    [3938, 3954, 3940, 3942, 3950, 3951, 3952, 3953, 3955].map(String),
  );
  assert.equal(posts.find((p) => p.id === "3940").restriction, "locked");
  assert.match(visible(posts[2].content), /此帖仅作者可见/);
  assert.equal(posts[0].url, exact(3938, 9199345));
  run.done(opened, {
    groups: home.groups.length,
    board: view.id,
    subforum: view.boards[0].id,
    thread: opened.thread.id,
    posts: posts.map((p) => p.id),
    viewer: opened.account.kind,
  });
}
{
  const payload = json("thread_v3_long_p1");
  delete payload.posts[0].message;
  const run = setup("Ten structured posts with rendered content", {
    body: payload,
  });
  const result = await run.client.readThread(thread(1120), structured);
  const view = resultOf(result, "thread");
  assert.deepEqual(
    view.posts.map((p) => p.id),
    Array.from({ length: 10 }, (_, n) => String(100019 + n)),
  );
  assert.match(visible(view.posts[0].content), /本期年終獎申報/);
  assert.equal(view.parent.url, board(6));
  assert.equal(result.account.id, "35");
  run.done(result, {
    id: view.id,
    posts: view.posts.map((p) => p.id),
    viewer: result.account.id,
    rendered: true,
  });
}
for (const [name, url, fixtureName, page, total, expected] of [
  [
    "Board page wraps",
    board(11, "&page=23"),
    "forum_v2_282_beyond",
    "1",
    "18",
    "board",
  ],
  [
    "Thread page clamps",
    thread(1120, "&page=99"),
    "thread_v3_overpage",
    "31",
    "31",
    "thread",
  ],
  [
    "Reverse order",
    thread(1120, "&ordertype=1"),
    "thread_v3_long_reverse",
    "1",
    "31",
    "thread",
  ],
  [
    "Author filter",
    thread(1120, "&authorid=31"),
    "thread_v3_long_author",
    "1",
    "1",
    "thread",
  ],
]) {
  const run = setup(name, { body: json(fixtureName) });
  const result =
    expected === "board"
      ? await run.client.readBoard(url, structured)
      : await run.client.readThread(url, structured);
  const data = resultOf(result, expected);
  assert.equal(data.pages.current, page);
  assert.equal(data.pages.total, total);
  if (name === "Reverse order") {
    assert.equal(data.order, "descending");
    assert.deepEqual(
      data.posts.slice(0, 4).map((post) => post.id),
      ["100019", "4043", "100319", "100318"],
    );
  }
  if (name === "Author filter") {
    assert.equal(data.authorId, "31");
    assert.deepEqual(
      data.posts.map((post) => post.id),
      ["4043"],
    );
  }
  run.done(result, {
    current: page,
    total,
    order: data.order,
    authorId: data.authorId,
  });
}
{
  const filter = board(13, "&filter=typeid&typeid=3");
  const payload = json("forum_v2_fid13_type3");
  const run = setup(
    "Empty filter, missing list, and native fallback keeps criteria",
    { body: payload },
    { body: { ...payload, threads: undefined } },
    { body: "<p>Unavailable</p>" },
  );
  const result = await run.client.readBoard(filter, structured);
  const data = resultOf(result, "board");
  assert.deepEqual(data.threads, []);
  assert.equal(data.count, 0);
  assert.equal(data.query.typeid, "3");
  assert.ok(
    data.filters.some(
      (link) => new URL(link.url).searchParams.get("typeid") === "4",
    ),
  );
  const missing = await run.client.readBoard(filter, structured);
  assert.equal(missing.kind, "incomplete");
  assert.deepEqual(run.requests[2].query, {
    mod: "forumdisplay",
    fid: "13",
    filter: "typeid",
    typeid: "3",
  });
  run.done(result, { emptyCount: data.count, incomplete: missing.kind });
}
{
  const url = thread(9199345, "&page=1&ordertype=0");
  const legacy = JSON.parse(
    readFileSync(new URL("./thread_plain.json", import.meta.url)),
  );
  const run = setup(
    "Incomplete structured response falls back once",
    { body: { ...json("thread_v3_plain_guest"), posts: [] } },
    { body: legacy },
  );
  const result = await run.client.readThread(url, structured);
  const data = resultOf(result, "thread");
  assert.equal(data.posts.length, 9);
  assert.deepEqual(run.requests[1].query, {
    mod: "viewthread",
    tid: "9199345",
    page: "1",
    ordertype: "0",
  });
  run.done(result, { posts: data.posts.length });
}
{
  const legacy = JSON.parse(
    readFileSync(new URL("./thread_plain.json", import.meta.url)),
  );
  const run = setup("Usable legacy document from a generic error", {
    body: { ...legacy, ok: 0, error: "unknown" },
  });
  const result = await run.client.readThread(thread(9199345), structured);
  assert.equal(resultOf(result, "thread").posts.length, 9);
  run.done(result, { posts: 9 });
}
for (const [status, kind, expectedRoutes] of [
  [403, "permission", ["present"]],
  [429, "limited", ["present"]],
  [503, "incomplete", ["present", undefined]],
]) {
  for (const withHeaders of [false, true]) {
    const response = {
      status,
      body: "",
      omitRedirect: true,
      ...(withHeaders && {
        headers: {
          "cf-mitigated": "challenge",
          "cf-ray": "abcdef-HKG",
          "retry-after": "17",
        },
      }),
    };
    const run = setup(
      `Header diagnostics require redirect evidence: ${status}, headers ${withHeaders}`,
      ...expectedRoutes.map(() => response),
    );
    const result = await run.client.readBoard(board(12));
    assert.equal(result.kind, kind);
    assert.equal(Object.hasOwn(result, "diagnostics"), false);
    assert.deepEqual(
      run.requests.map(({ query }) => query.tsdmapp),
      expectedRoutes,
    );
    run.done(result, { status, kind, withHeaders });
  }
}
{
  const blocked = {
    status: 503,
    body: "",
    headers: { "cf-mitigated": "challenge", "cf-ray": "abcdef-HKG" },
  };
  const run = setup(
    "Homepage preserves legacy failures and fallback",
    blocked,
    { body: json("index_v5_guest") },
    { ...blocked, status: 403 },
    { ...blocked, status: 429 },
  );
  const recovered = await run.client.readHomepage();
  assert.equal(recovered.kind, "homepage");
  const denied = await run.client.readHomepage();
  assert.equal(denied.kind, "permission");
  assert.equal(Object.hasOwn(denied, "diagnostics"), false);
  const limited = await run.client.readHomepage();
  assert.equal(limited.kind, "limited");
  assert.equal(Object.hasOwn(limited, "diagnostics"), false);
  assert.deepEqual(
    run.requests.map(({ query }) => query.tsdmapp),
    ["present", undefined, "present", "present"],
  );
  run.done(recovered, {
    recovered: recovered.kind,
    denied: denied.kind,
    limited: limited.kind,
  });
}
for (const [operation, destination, status, options, fixtureName, success] of [
  ["readBoard", board(12), 403, structured, "forum_v2_fid12", "board"],
  ["readThread", thread(1120), 503, structured, "thread_v3_long_p1", "thread"],
  ["readBoard", board(12), 503, native, "forum_v2_fid12", "board"],
  ["readThread", thread(1120), 403, native, "thread_v3_long_p1", "thread"],
]) {
  const diagnostics = {
    requestId: "abcdef-HKG",
    retryAfter: { kind: "delay", seconds: 17 },
  };
  const run = setup(
    `${operation} ${options.representation}: HTTP ${status} challenge and deliberate fresh read`,
    {
      status,
      body: { ok: 0, login: 1 },
      headers: {
        "CF-Mitigated": [" challenge "],
        "Retry-After": "17",
        "CF-Ray": "abcdef-HKG",
      },
    },
    { body: json(fixtureName) },
  );
  const result = await run.client[operation](destination, options);
  assert.equal(result.kind, "site-challenge");
  assert.equal(result.sourceURL, destination);
  assert.deepEqual(result.account, { kind: "unknown" });
  assert.deepEqual(result.diagnostics, diagnostics);
  assert.equal(run.requests.length, 1);
  const recovered = await run.client[operation](destination, structured);
  assert.equal(recovered.kind, success);
  assert.equal(run.requests.length, 2);
  assert.equal(
    run.requests[0].query.tsdmapp,
    options === structured ? "present" : undefined,
  );
  assert.equal(run.requests[1].query.tsdmapp, "present");
  run.done(result, {
    status,
    kind: result.kind,
    diagnostics,
    freshRead: recovered.kind,
  });
}
for (const [operation, destination] of [
  ["readBoard", board(12)],
  ["readThread", thread(1120)],
]) {
  for (const options of [structured, native]) {
    const run = setup(
      `${operation} ${options.representation}: ordinary HTTP failures`,
      { status: 403, body: "forbidden", headers: { "CF-Ray": "aaa-HKG" } },
      { status: 403, body: "forbidden" },
      { status: 429, body: "slow down" },
      {
        status: 429,
        body: "slow down",
        headers: {
          "retry-after": "Sun, 06 Dec 2026 10:00:00 GMT",
          "cf-ray": "bbb-HKG",
        },
      },
    );
    const refused = await run.client[operation](destination, options);
    assert.equal(refused.kind, "permission");
    assert.deepEqual(refused.diagnostics, { requestId: "aaa-HKG" });
    const bare403 = await run.client[operation](destination, options);
    assert.equal(bare403.kind, "permission");
    assert.equal(bare403.diagnostics, undefined);
    const bare = await run.client[operation](destination, options);
    assert.equal(bare.kind, "limited");
    assert.equal(bare.diagnostics, undefined);
    const limited = await run.client[operation](destination, options);
    assert.equal(limited.kind, "limited");
    assert.equal(limited.sourceURL, destination);
    assert.deepEqual(limited.diagnostics, {
      requestId: "bbb-HKG",
      retryAfter: { kind: "date", at: "2026-12-06T10:00:00.000Z" },
    });
    assert.deepEqual(
      run.requests.map(({ query }) => query.tsdmapp),
      Array(4).fill(options === structured ? "present" : undefined),
    );
    run.done(limited, {
      forbidden: refused.kind,
      bare403: bare403.kind,
      bare429: bare.kind,
      retry429: limited.diagnostics,
    });
  }
}
{
  const unavailable = {
    status: 503,
    body: "unavailable",
    headers: { "cf-ray": "aaa-HKG", "retry-after": "5" },
  };
  const run = setup(
    "Plain 503 retains fallback and request-local diagnostics",
    unavailable,
    { body: json("forum_v2_fid12") },
    unavailable,
    { status: 429, body: "limited", headers: { "cf-ray": "bbb-HKG" } },
    unavailable,
    { body: "no view" },
    { body: "no view" },
    unavailable,
    { status: 503, body: "unavailable" },
    { body: "no view" },
    {
      ...unavailable,
      headers: { "cf-mitigated": "challenge", "cf-ray": "ccc-HKG" },
    },
  );
  const recovered = await run.client.readBoard(board(12));
  assert.equal(recovered.kind, "board");
  assert.equal(recovered.diagnostics, undefined);
  const limited = await run.client.readBoard(board(12));
  assert.equal(limited.kind, "limited");
  assert.deepEqual(limited.diagnostics, { requestId: "bbb-HKG" });
  const unresolved = await run.client.readBoard(board(12));
  assert.equal(unresolved.kind, "incomplete");
  assert.equal(unresolved.diagnostics, undefined);
  const failed = await run.client.readBoard(board(12));
  assert.equal(failed.kind, "incomplete");
  assert.deepEqual(failed.diagnostics, {
    requestId: "aaa-HKG",
    retryAfter: { kind: "delay", seconds: 5 },
  });
  const bare = await run.client.readBoard(board(12), native);
  assert.equal(bare.kind, "incomplete");
  assert.equal(bare.diagnostics, undefined);
  const challenged = await run.client.readBoard(board(12));
  assert.equal(challenged.kind, "site-challenge");
  assert.deepEqual(challenged.diagnostics, { requestId: "ccc-HKG" });
  const both = ["present", undefined];
  assert.deepEqual(
    run.requests.map(({ query }) => query.tsdmapp),
    [...both, ...both, ...both, ...both, undefined, ...both],
  );
  run.done(failed, {
    recovered: recovered.kind,
    fallbackRateLimit: limited.diagnostics,
    missingDiagnostics: unresolved.kind,
    final503: failed.diagnostics,
    bare503: bare.kind,
    fallbackChallenge: challenged.diagnostics,
  });
}
{
  const run = setup(
    "Repeated and malformed headers preserve the legacy body challenge",
    {
      status: 503,
      body: "<title>Just a moment</title>",
      headers: {
        "cf-mitigated": ["challenge", "challenge"],
        "CF-Ray": "bad id",
        "Retry-After": "2, 8",
      },
    },
  );
  const result = await run.client.readThread(thread(1120));
  assert.equal(result.kind, "challenge");
  assert.equal(result.diagnostics, undefined);
  assert.equal(run.requests.length, 1);
  run.done(result, result.kind);
}
{
  const challenge = {
    status: 503,
    body: "blocked",
    headers: { "cf-mitigated": "challenge", "cf-ray": "aaa-HKG" },
  };
  const run = setup(
    "Failure metadata requires qualified response URL and redirect evidence",
    { ...challenge, url: "https://elsewhere.test/forum.php" },
    { ...challenge, url: board(13), redirect: "none" },
    { ...challenge, url: board(13), redirect: "followed" },
    { ...challenge, url: "bad URL" },
    { ...challenge, url: "", redirect: "opaque" },
    {
      ...challenge,
      url: thread(1125, "&page=1#pid200010"),
      redirect: "followed",
    },
    {
      ...challenge,
      url: thread(1125, "&page=1#pid200011"),
      redirect: "followed",
    },
    { ...challenge, url: thread(1125, "&page=1"), redirect: "followed" },
  );
  for (let i = 0; i < 4; i++) {
    const result = await run.client.readBoard(board(12));
    assert.equal(result.kind, "invalid");
    assert.equal(result.diagnostics, undefined);
  }
  const opaque = await run.client.readThread(exact(200010));
  assert.equal(opaque.kind, "document-navigation");
  assert.equal(opaque.diagnostics, undefined);
  const followed = await run.client.readThread(exact(200010));
  assert.equal(followed.kind, "site-challenge");
  assert.equal(followed.sourceURL, thread(1125, "&page=1#pid200010"));
  assert.deepEqual(followed.diagnostics, { requestId: "aaa-HKG" });
  const mismatch = await run.client.readThread(exact(200010, 1125));
  assert.equal(mismatch.kind, "invalid");
  assert.equal(mismatch.diagnostics, undefined);
  const missing = await run.client.readThread(exact(200010, 1125));
  assert.equal(missing.kind, "invalid");
  assert.equal(Object.hasOwn(missing, "diagnostics"), false);
  assert.equal(run.requests.length, 8);
  assert.ok(run.requests.every(({ query }) => query.tsdmapp === "present"));
  run.done(followed, {
    invalidBoardResponses: 4,
    opaque: opaque.kind,
    followed: followed.diagnostics,
    mismatchedPid: mismatch.kind,
    missingPid: missing.kind,
  });
}
for (const [name, answer, kind] of [
  ["Login", { body: json("thread_v3_denied_guest") }, "login"],
  [
    "Permission",
    { body: "<div id=messagetext>抱歉，您没有权限访问该版块</div>" },
    "permission",
  ],
  [
    "Missing",
    { status: 404, body: "gone", contentType: "text/plain" },
    "missing",
  ],
  [
    "Rate limit",
    { status: 429, body: "slow down", contentType: "text/plain" },
    "limited",
  ],
  [
    "Challenge",
    { status: 403, body: "<title>Just a moment</title>" },
    "challenge",
  ],
]) {
  const run = setup(name, answer);
  const result = await run.client.readThread(thread(9199132), structured);
  assert.equal(result.kind, kind);
  run.done(result, kind);
}
{
  const payload = json("thread_v3_findpost");
  const landed = {
    body: payload,
    url: thread(1125, "&page=1#pid200010"),
    redirect: "followed",
  };
  const run = setup(
    "Exact PID, conflicting TID and opaque redirect",
    landed,
    landed,
    { body: "", status: 302, url: "", redirect: "opaque" },
  );
  const result = await run.client.readThread(exact(200010), structured);
  const data = resultOf(result, "thread");
  assert.equal(data.id, "1125");
  assert.equal(data.target, "200010");
  assert.equal(
    data.posts.find((post) => post.id === data.target).url,
    exact(200010, 1125),
  );
  const mismatch = await run.client.readThread(exact(200010, 1120), structured);
  assert.equal(mismatch.kind, "invalid");
  const handoff = await run.client.readThread(exact(200010), structured);
  assert.equal(handoff.kind, "document-navigation");
  assert.equal(handoff.destination, exact(200010));
  run.done(result, {
    thread: data.id,
    target: data.target,
    mismatch: mismatch.kind,
    handoff: handoff.destination,
  });
}
{
  const run = setup(
    "Last-post update, promoted occurrence and poll read data",
    {
      body: json("thread_v3_overpage"),
      url: thread(1120, "&page=31#pid4043"),
      redirect: "followed",
    },
    { body: json("thread_v15_282_hot") },
    { body: json("special_v15_poll_single_guest") },
  );
  const newest = await run.client.readThread(last(1120), structured);
  assert.equal(resultOf(newest, "thread").target, "4043");
  const hot = resultOf(
    await run.client.readThread(thread(9200647), structured),
    "thread",
  );
  assert.equal(hot.posts[2].id, "6742");
  assert.equal(hot.posts[2].promoted, true);
  const result = await run.client.readThread(thread(9200368), structured);
  const poll = resultOf(result, "thread").special;
  assert.equal(poll.type, "poll");
  assert.ok(poll.choices.length > 0);
  run.done(result, {
    latest: newest.thread.target,
    promoted: hot.posts[2].id,
    special: poll.type,
  });
}
{
  const url = board(8, "&orderby=dateline&forumdefstyle=yes");
  const run = setup(
    "Board monitoring reads newest subjects without preview fetches",
    { body: json("forum_watch_v2_fid8_before") },
    { body: json("forum_watch_v2_fid8_after") },
  );
  const before = resultOf(await run.client.readBoard(url, structured), "board");
  const next = await run.client.readBoard(url, structured);
  const after = resultOf(next, "board");
  assert.equal(before.query.orderby, "dateline");
  assert.equal(after.threads[0].id, "9202876");
  assert.equal(before.threads[0].id, "9202818");
  assert.equal(run.requests[0].query.tsdmpreview, undefined);
  run.done(next, { before: before.threads[0].id, after: after.threads[0].id });
}
{
  const url = board(13, "&filter=dateline&dateline=86400");
  const run = setup("Opt-in listing previews", {
    body: json("preview_v2_forum"),
  });
  const result = await run.client.readBoard(url, {
    ...structured,
    previews: true,
  });
  const view = resultOf(result, "board");
  assert.equal(run.requests[0].query.tsdmpreview, "1");
  assert.match(view.threads[0].preview.excerpt, /VIS_K01A_000000/);
  assert.equal(view.threads[0].preview.imageTotal, 4);
  assert.equal(
    view.threads.find((row) => row.id === "9990005").preview.reason,
    "password",
  );
  run.done(result, {
    firstPreview: view.threads[0].id,
    restrictedPreview: "password",
  });
}
{
  const url = board(2);
  const run = setup(
    "Native activities, board and legacy thread",
    { body: fixture("./activities_home_x5.html") },
    { body: fixture("tsdmapp/forum_fid2.html") },
    { body: fixture("tsdmapp/thread_plain.html") },
  );
  const home = resultOf(
    await run.client.readHomepage(undefined, native),
    "homepage",
  );
  assert.deepEqual(
    home.activities.map((item) => new URL(item.url).searchParams.get("tid")),
    [
      "906393",
      "1186692",
      "693531",
      "1092646",
      "1182918",
      "944494",
      "926985",
      "1170710",
      "1257827",
      "1196907",
      "1257292",
      "1257296",
      "1188016",
      "1262463",
      "1259113",
      "1235636",
      "1084274",
    ],
  );
  const view = resultOf(await run.client.readBoard(url, native), "board");
  assert.equal(view.threads.length, 20);
  const result = await run.client.readThread(thread(9199345), native);
  assert.equal(resultOf(result, "thread").posts.length, 9);
  assert.ok(
    run.requests.every((request) => !Object.hasOwn(request.query, "tsdmapp")),
  );
  run.done(result, {
    activities: home.activities.length,
    boardRows: view.threads.length,
    posts: result.thread.posts.length,
  });
}
{
  const payload = json("forum_v2_fid12");
  const malformed = { ...payload, threads: [null] };
  const unknown = {
    ...payload,
    uid: undefined,
    page: undefined,
    pages: undefined,
  };
  const run = setup(
    "Malformed rows, wrong board and unknown fields",
    { body: malformed },
    { body: "<p>Unavailable</p>" },
    { body: payload },
    { body: unknown },
  );
  assert.equal(
    (await run.client.readBoard(board(12), structured)).kind,
    "incomplete",
  );
  assert.equal(
    (await run.client.readBoard(board(2), structured)).kind,
    "invalid",
  );
  const result = await run.client.readBoard(board(12), structured);
  assert.equal(result.account.kind, "unknown");
  assert.equal(resultOf(result, "board").pages.current, "");
  assert.equal(result.board.pages.total, undefined);
  run.done(result, {
    rows: result.board.threads.length,
    viewer: result.account.kind,
    page: result.board.pages.current,
  });
}
{
  const payload = json("thread_v3_findpost");
  const run = setup(
    "Missing exact post and cross-origin redirect",
    { body: payload, url: thread(1125, "&page=1"), redirect: "followed" },
    {
      body: payload,
      url: "https://other.test/forum.php?mod=viewthread&tid=1125",
      redirect: "followed",
    },
  );
  const result = await run.client.readThread(exact(220000), structured);
  assert.equal(result.kind, "invalid");
  assert.equal(
    (await run.client.readThread(exact(200010), structured)).kind,
    "invalid",
  );
  run.done(result, { missingPid: result.kind, crossOrigin: "invalid" });
}
{
  const run = setup("Favorite boards from the homepage", {
    body: json("index_v5_favorites"),
  });
  const result = await run.client.readHomepage(undefined, structured);
  const home = resultOf(result, "homepage");
  assert.deepEqual(
    home.favoriteBoards.slice(0, 4).map((item) => item.id),
    ["15", "2", "26", "7"],
  );
  assert.equal(home.favoriteBoards[0].url, board(15));
  run.done(result, { favorites: home.favoriteBoards.map((item) => item.id) });
}
const specials = {
  activity_open_guest: ["activity", "PLACE_222088"],
  debate_open_guest: ["debate", "正方觀點 AFF_925316"],
  reward_open_guest: ["reward", 2],
  trade_guest: ["trade", 3],
};
for (const [name, key] of [
  ["activity_open_guest", "place"],
  ["debate_open_guest", "affirmpoint"],
  ["reward_open_guest", "price"],
  ["trade_guest", "count"],
]) {
  const body = json(`special_v15_${name}`);
  const run = setup(`Read ${name} special data`, { body });
  const result = await run.client.readThread(
    thread(body.thread.tid),
    structured,
  );
  const special = resultOf(result, "thread").special;
  assert.deepEqual([special.type, special.details[key]], specials[name]);
  assert.ok(!JSON.stringify(special).includes("formhash"));
  run.done(result, { type: special.type, [key]: special.details[key] });
}
const reviewCases = process.env.TSDM_THREAD_REVIEW_CASE;
if (reviewCases !== "media") {
  const cases = [
    [
      "thread_v14_plain",
      14,
      "9199849",
      "35",
      [["4546", "32", "1"]],
      "原生发帖页。",
    ],
    [
      "thread_v14_attachments",
      14,
      "9200046",
      "35",
      [
        ["4989", "32", "1"],
        ["4990", "35", "2"],
        ["4991", "32", "3"],
        ["4992", "35", "4"],
        ["4993", "32", "5"],
        ["4994", "32", "6"],
        ["4995", "35", "7"],
        ["4996", "32", "8"],
        ["4997", "35", "9"],
        ["4998", "32", "10"],
      ],
      "表情與各種標籤 282713",
      "2",
    ],
    [
      "post_comment/thread_api_member",
      18,
      "1234567",
      "31",
      [
        ["11262", "31", "1"],
        ["11263", "35", "2"],
        ["11264", "35", "3"],
      ],
      "CM測試 主樓內容",
    ],
    [
      "moderate/thread_stuck_api",
      21,
      "1234567",
      "30",
      [
        ["7654320", "42", "1"],
        ["7654321", "42", "4"],
        ["7654322", "31", "2"],
        ["7654323", "30", "3"],
      ],
      "樓層操作測試主題首樓內容。",
    ],
    [
      "tsdmapp_390/thread_viewip",
      23,
      "9203116",
      "32",
      [["15505", "104", "1"]],
      "tsdmapp390 reward first",
    ],
  ];
  const reads = await Promise.all(
    cases.map(async ([fixtureName, schema, id]) => {
      const body = json(fixtureName);
      assert.equal(body.schema, schema);
      assert.equal(body.document, undefined);
      const requests = [];
      const client = createForumClient({
        origin,
        transport: {
          async request(url, { fresh }) {
            assert.equal(fresh, true);
            const structured = new URL(url).searchParams.has("tsdmapp");
            requests.push(structured ? "structured" : "native");
            return {
              url,
              status: 200,
              redirect: "none",
              contentType: structured ? "application/json" : "text/html",
              body: structured ? JSON.stringify(body) : "<p>Unavailable</p>",
            };
          },
        },
      });
      return {
        result: await client.readThread(thread(id), structured),
        requests,
      };
    }),
  );
  assert.deepEqual(
    reads.map(({ result }) => result.kind),
    cases.map(() => "thread"),
  );
  for (const [
    index,
    [fixtureName, schema, id, viewer, rows, bodyText, total = "1"],
  ] of cases.entries()) {
    const { result, requests } = reads[index];
    const view = resultOf(result, "thread");
    assert.equal(view.id, id);
    assert.equal(result.account.id, viewer);
    assert.deepEqual(
      view.posts.map(({ id, authorId, floor }) => [id, authorId, floor]),
      rows,
    );
    assert.equal(view.pages.current, "1");
    assert.equal(view.pages.total, total);
    assert.ok(visible(view.posts[0].content).includes(bodyText));
    const details = {};
    if (fixtureName === "thread_v14_attachments") {
      const image = `${origin}/data/attachment/forum/202610/16/095551dcacw748nxjowxnk.png`;
      const images = (nodes) =>
        nodes.flatMap((node) =>
          node.kind === "text"
            ? []
            : [
                ...(node.kind === "element" && node.tag === "img"
                  ? [node.attributes.src]
                  : []),
                ...images(node.children),
              ],
        );
      const restricted = view.posts.find((post) => post.id === "4995");
      assert.ok(images(view.posts[0].content).includes(image));
      assert.ok(images(restricted.content).includes(image));
      assert.equal(restricted.restriction, "password");
      assert.ok(visible(restricted.content).includes("密碼樓的內文 282713"));
      assert.ok(
        visible(view.posts[8].content).includes("日本語とemoji 😀 結尾"),
      );
      details.attachmentImage = image;
      details.restriction = restricted.restriction;
    }
    assert.equal(view.posts[0].url, exact(rows[0][0], id));
    assert.deepEqual(requests, ["structured"]);
    if (schema === 23) assert.equal(view.special?.type, "reward");
    observations.push({
      name: `Pinned structured thread schema ${schema}: ${fixtureName}`,
      observed: { fixtureName, schema, id, viewer, rows, total, ...details },
      requests,
    });
  }
  const body = json("post_comment/thread_api_member");
  const run = setup(
    "Later thread schemas still require TID, PID and an observable body",
    { body },
    { body, url: thread(222222), redirect: "followed" },
    { body, url: thread(1234567), redirect: "followed" },
    { body: { ...body, thread: { ...body.thread, tid: undefined } } },
    { body: "<p>Unavailable</p>" },
    {
      body: {
        ...body,
        posts: [{ ...body.posts[0], body_html: "", message: "" }],
      },
    },
    { body: "<p>Unavailable</p>" },
  );
  const wrongThread = await run.client.readThread(thread(222222), structured);
  assert.equal(wrongThread.kind, "invalid");
  assert.equal(
    (await run.client.readThread(thread(1234567), structured)).kind,
    "invalid",
  );
  assert.equal(
    (await run.client.readThread(exact(999999, 1234567), structured)).kind,
    "invalid",
  );
  assert.equal(
    (await run.client.readThread(thread(1234567), structured)).kind,
    "incomplete",
  );
  assert.equal(
    (await run.client.readThread(thread(1234567), structured)).kind,
    "incomplete",
  );
  run.done(wrongThread, {
    mismatches: "invalid",
    missingIdentityOrBody: "incomplete",
  });
}
if (reviewCases !== "schemas") {
  const payload = json("thread_v15_282_hot");
  const first = payload.posts[0];
  const cell = 'id="postmessage_6731">';
  const previewUrl = "https://m.bilibili.com/video/BV123456789A?p=2";
  const hidden =
    "<blockquote>https://www.bilibili.com/video/BV123456789B</blockquote><span hidden>https://www.bilibili.com/video/BV123456789C</span>";
  const unrelated =
    "<div>https://www.bilibili.com/video/BV123456789D</div><table><tr><td class=t_f id=postmessage_999999>https://www.bilibili.com/video/BV123456789E</td></tr></table>";
  assert.ok(first.body_html.includes(cell));
  const withLink = {
    ...payload,
    posts: [
      {
        ...first,
        body_html:
          unrelated +
          first.body_html.replace(cell, `${cell}${hidden}${previewUrl} `),
      },
      ...payload.posts.slice(1),
    ],
  };
  const run = setup(
    "Structured linked video only from the owning postmessage cell",
    { body: withLink },
    {
      body: {
        ...payload,
        posts: [
          {
            ...first,
            message: previewUrl,
            body_html:
              unrelated + first.body_html.replace(cell, `${cell}${hidden}`),
          },
          ...payload.posts.slice(1),
        ],
      },
    },
  );
  const result = await run.client.readThread(thread(9200647), structured);
  const view = resultOf(result, "thread");
  const media = (post) =>
    post.content.flatMap((node) => (node.media ? [node.media] : []));
  assert.deepEqual(media(view.posts[0]), [
    { kind: "video", url: "https://www.bilibili.com/video/BV123456789A/?p=2" },
  ]);
  assert.ok(visible(view.posts[0].content).includes(previewUrl));
  assert.equal(view.posts[2].id, "6742");
  assert.equal(view.posts[2].promoted, true);
  const control = resultOf(
    await run.client.readThread(thread(9200647), structured),
    "thread",
  );
  assert.deepEqual(media(control.posts[0]), []);
  run.done(result, {
    media: media(view.posts[0]),
    excludedMedia: media(control.posts[0]),
  });
}
console.log(
  JSON.stringify({ pin: pins.commit, fixtureSha256: pins.files, observations }),
);
