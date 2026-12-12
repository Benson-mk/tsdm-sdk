import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const fixturePath = new URL("fixture.json", import.meta.url);
const bytes = readFileSync(fixturePath);
const fixture = JSON.parse(bytes);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const cases = [];

if (process.argv[2] !== "--installed") {
  assert.match(process.version, /^v26\./);
  const archive = resolve(process.argv[2] ?? "dist/tsdm-sdk-0.2.1.tgz");
  const cwd = mkdtempSync(join(tmpdir(), "tsdm-debate-consumer-"));
  try {
    writeFileSync(
      join(cwd, "package.json"),
      '{"private":true,"type":"module"}\n',
    );
    copyFileSync(fileURLToPath(import.meta.url), join(cwd, "replay.mjs"));
    copyFileSync(fixturePath, join(cwd, "fixture.json"));
    const install = [
      "install",
      "--offline",
      "--ignore-scripts",
      "--engine-strict",
      "--no-audit",
      "--no-fund",
      "--cache",
      join(cwd, "cache"),
      archive,
    ];
    execFileSync("npm", install, { cwd, stdio: ["ignore", "ignore", 2] });
    const replay = execFileSync(
      process.execPath,
      ["replay.mjs", "--installed"],
      { cwd, encoding: "utf8" },
    );
    console.log(
      JSON.stringify(
        {
          candidateSHA256: digest(readFileSync(archive)),
          replaySHA256: digest(readFileSync(new URL(import.meta.url))),
          fixtureSHA256: digest(bytes),
          stockCommit: fixture.stock.discuzCommit,
          offlineAppReference: {
            commit: fixture.appReference.commit,
            fixtures: fixture.appReference.fixtures,
          },
          replay:
            "node evidence/special-threads/debate-edit/replay.mjs dist/tsdm-sdk-0.2.1.tgz",
          cases: JSON.parse(replay),
        },
        null,
        2,
      ),
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  process.exit(0);
}

const { createSpecialThreadClient } = await import("tsdm-sdk");
const origin = "https://debate.example.invalid";
const viewer = { memberId: "2", continuity: "fixture-session" };
const target = {
  threadType: "debate",
  boardId: "2",
  threadId: "18005",
  postId: "18105",
};
const threadURL = "/forum.php?mod=viewthread&tid=18005";
const editURL =
  "/forum.php?mod=post&action=edit&fid=2&tid=18005&pid=18105&page=1";
const submitURL = `/${fixture.stock.editBefore.action}`;
const expected = {
  affirmpoint: `It's "q" a\\b & <x> 正方`,
  negapoint: "反方觀點",
  endtime: "2026-12-01 10:00",
  umpire: "",
};
const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const header = (uid) =>
  `<div id="um"><strong><a href="home.php?mod=space&amp;uid=${uid}">Owner</a></strong></div>`;

function thread({
  uid = "2",
  author = "2",
  opener = "18105",
  floor = "1",
  editLink = editURL,
} = {}) {
  return `<link rel="canonical" href="${escape(threadURL)}">${header(uid)}
    <div id="postlist"><h1 class="ts"><span id="thread_subject">Disposable debate 18005</span></h1>
    <div id="post_${opener}"><div class="pi"><strong><a id="postnum${opener}" href="${escape(floor === "1" ? threadURL : `#pid${opener}`)}"><em>${floor}</em></a></strong>
    <div class="authi"><a class="xi2" href="home.php?mod=space&amp;uid=${author}">Author</a></div></div>
    <div id="postmessage_${opener}">Original opening 18005</div>
    <div class="pob"><a class="editp" href="${escape(editLink)}">Edit</a></div></div></div>`;
}

function editor({
  uid = "2",
  values = expected,
  omit,
  action = submitURL,
  extras = "",
} = {}) {
  const controls = fixture.stock.editBefore.controls
    .filter(({ name }) => name !== omit)
    .map(({ name, type, value }) => {
      const raw = Object.hasOwn(values, name) ? values[name] : value;
      const text = ["affirmpoint", "negapoint"].includes(name)
        ? escape(raw).replace(/[\\']/g, (character) => `\\${character}`)
        : escape(raw);
      return type === "textarea"
        ? `<textarea name="${name}">${text}</textarea>`
        : `<input name="${name}" type="${type}" value="${text}" ${type === "checkbox" ? "checked" : ""}>`;
    });
  return `${header(uid)}<form id="postform" action="${escape(action)}" method="post" enctype="multipart/form-data" onsubmit="return validate(this)">${controls.join("")}${extras}<button type="submit" name="editsubmit" value="true">Edit</button></form>`;
}

async function exercise(name, exchange, publicCheck) {
  const trace = [];
  let violation;
  const client = createSpecialThreadClient({
    origin,
    session: () => viewer,
    transport: {
      async request(raw, request) {
        const url = new URL(raw);
        const entry = {
          method: request.method,
          path: url.pathname,
          mod: url.searchParams.get("mod"),
          action: url.searchParams.get("action"),
        };
        trace.push(entry);
        try {
          const appAttempt = /tsdmapp|nodoc/i.test(url.pathname + url.search);
          assert.equal(
            appAttempt,
            false,
            `TSDMApp projection attempted at ${entry.method} ${entry.path} (mod=${entry.mod}, action=${entry.action})`,
          );
          assert.ok(
            [threadURL, editURL, submitURL].some(
              (route) => origin + route === raw,
            ),
            "Non-native or unexpected request attempt",
          );
          assert.ok(
            !Object.keys(request.headers ?? {}).some((key) =>
              /tsdm|app/i.test(key),
            ),
            "Unexpected app header",
          );
          assert.equal(request.fresh, true);
          assert.deepEqual(request.session, viewer);
          const item = exchange[trace.length - 1];
          assert.equal(request.effect, request.method === "POST");
          if (request.method === "GET")
            assert.equal(request.contentType, undefined);
          assert.deepEqual(
            [request.method, url.pathname + url.search],
            [item?.method ?? "GET", item?.path],
            `${name}: unexpected request sequence`,
          );
        } catch (error) {
          violation ??= error;
          throw error;
        }
        const item = exchange[trace.length - 1];
        if (item.checkRequest) {
          try {
            await item.checkRequest(request);
          } catch (error) {
            violation ??= error;
            throw error;
          }
        }
        if (item.lost) {
          entry.response = "lost";
          throw new Error("Response lost after dispatch");
        }
        entry.response = item.status ?? 200;
        return {
          url: raw,
          status: entry.response,
          body: item.body ?? "",
          contentType: "text/html",
          redirect: "none",
          ...(item.location && { location: item.location }),
        };
      },
    },
  });
  let parity;
  try {
    parity = await publicCheck(client);
  } finally {
    if (violation) throw violation;
  }
  assert.equal(trace.length, exchange.length, `${name} request count`);
  cases.push({
    name,
    nativeTrace: { appAttempts: 0, requests: trace },
    publicParity: parity,
  });
}

const view = (body = thread()) => ({ path: threadURL, body });
const form = (body = editor()) => ({ path: editURL, body });
await exercise(
  "owner sees the four offered controls",
  [view(), form()],
  async (client) => {
    const result = await client.openSpecialThreadEdit(target);
    assert.equal(result.kind, "post-form");
    assert.deepEqual(result.form.target, target);
    assert.ok(Object.isFrozen(result.form));
    assert.ok(Object.isFrozen(result.form.target));
    assert.ok(Object.isFrozen(result.form.debate));
    assert.deepEqual(
      await client.editSpecialThread({ ...result.form }, { umpire: "" }),
      { kind: "invalid-input" },
    );
    assert.deepEqual(result.form.debate, expected);
    const projected = Object.fromEntries(
      fixture.appReference.fields.map(({ name, value }) => [
        name,
        value.replaceAll("\\'", "'").replaceAll("\\\\", "\\"),
      ]),
    );
    assert.deepEqual(result.form.debate, projected);
    return {
      kind: result.kind,
      checked: [
        "opening target",
        "four controls",
        "quote, backslash and entities",
        "present blank umpire",
      ],
    };
  },
);
for (const [name, exchange, kind] of [
  ["different viewer", [view(thread({ uid: "3" }))], "session-changed"],
  ["different author", [view(thread({ author: "3" }))], "browser-handoff"],
  [
    "matching post ID on a reply",
    [view(thread({ floor: "2" }))],
    "browser-handoff",
  ],
  [
    "mismatched opening post",
    [view(thread({ opener: "18106" }))],
    "browser-handoff",
  ],
  [
    "mismatched board edit link",
    [view(thread({ editLink: editURL.replace("fid=2", "fid=3") }))],
    "browser-handoff",
  ],
  [
    "different viewer on editor",
    [view(), form(editor({ uid: "3" }))],
    "session-changed",
  ],
  [
    "mismatched hidden opening post",
    [view(), form(editor({ values: { ...expected, pid: "18106" } }))],
    "browser-handoff",
  ],
  [
    "absent umpire control",
    [view(), form(editor({ omit: "umpire" }))],
    "browser-handoff",
  ],
  [
    "ambiguous umpire control",
    [view(), form(editor({ extras: '<input name="umpire" value="other">' }))],
    "browser-handoff",
  ],
  [
    "unqualified submission action",
    [view(), form(editor({ action: `${submitURL}&nodoc=1` }))],
    "browser-handoff",
  ],
]) {
  await exercise(name, exchange, async (client) => {
    const result = await client.openSpecialThreadEdit(target);
    assert.equal(result.kind, kind);
    return { kind, checked: ["no edit established"] };
  });
}
const selection = {
  affirmpoint: `It's "updated" \u005Ca & <b> &quot;`,
  negapoint: `Literal \u005C and </textarea>`,
  endtime: "2026-12-21 06:12",
  umpire: "labobserver",
};
const success = {
  status: fixture.stock.submit.status,
  location: fixture.stock.submit.location,
};

function write(fields, response) {
  return {
    path: submitURL,
    method: "POST",
    ...response,
    async checkRequest(request) {
      const { contentType } = request;
      assert.equal(request.effect, true);
      assert.equal(request.referer, origin + editURL);
      assert.match(contentType ?? "", /^multipart\/form-data; boundary=/);
      const decoded = await new Response(request.body, {
        headers: { "Content-Type": contentType },
      }).formData();
      assert.deepEqual(
        [...decoded],
        [...new Map(decoded)],
        "No duplicate effectful controls",
      );
      const submitted = Object.fromEntries(decoded);
      const fixed = Object.fromEntries(
        fixture.stock.editBefore.controls.map(({ name, value }) => [
          name,
          value,
        ]),
      );
      assert.deepEqual(submitted, { ...fixed, editsubmit: "true", ...fields });
    },
  };
}

const open = [view(), form()];
const verify = (values) => [view(), form(editor({ values }))];
await exercise(
  "approved edit persists all four selected fields",
  [...open, ...open, write(selection, success), ...verify(selection)],
  async (client) => {
    const ready = await client.openSpecialThreadEdit(target);
    assert.equal(ready.kind, "post-form");
    const result = await client.editSpecialThread(ready.form, selection);
    assert.equal(result.kind, "edited");
    assert.deepEqual(result.post, {
      threadId: target.threadId,
      postId: target.postId,
      url: `${origin}/forum.php?mod=redirect&goto=findpost&ptid=18005&pid=18105`,
    });
    return {
      kind: result.kind,
      checked: [
        "single approved multipart edit",
        "preserved common controls",
        "exact opening and all fields independently read back",
      ],
    };
  },
);
const expired = { endtime: "2026-12-01 09:00" };
await exercise(
  "forum refusal matches the pinned deadline error",
  [
    ...open,
    ...open,
    write({ ...expected, ...expired }, { body: fixture.refusalHTML }),
  ],
  async (client) => {
    const ready = await client.openSpecialThreadEdit(target);
    assert.equal(ready.kind, "post-form");
    const input = expired;
    const result = await client.editSpecialThread(ready.form, input);
    assert.deepEqual(result, {
      kind: "refused",
      reason: fixture.appReference.refusal,
    });
    assert.deepEqual(await client.editSpecialThread(ready.form, input), {
      kind: "invalid-input",
    });
    return {
      ...result,
      checked: [
        "past deadline reached forum",
        "single submission",
        "no success claim or retry",
      ],
    };
  },
);
const casesAfterApproval = [
  {
    name: "ordinary post rejection after the debate hook leaves effects uncertain",
    exchange: [
      ...open,
      write(selection, {
        body: '<div id="messagetext" class="alert_error"><p>Sorry, you have not entered a title or content</p></div>',
      }),
    ],
    expected: "uncertain",
  },
  {
    name: "an explicitly blank umpire clears the offered name",
    opening: verify(selection),
    input: { umpire: "" },
    exchange: [
      ...verify(selection),
      write({ ...selection, umpire: "" }, success),
      ...verify({ ...selection, umpire: "" }),
    ],
    expected: "edited",
  },
  {
    name: "a lost response consumes approval and does not submit twice",
    exchange: [...open, write(selection, { lost: true })],
    expected: "uncertain",
  },
  {
    name: "a redirect to a different post proves no edit",
    exchange: [
      ...open,
      write(selection, {
        ...success,
        location: success.location.replace("#pid18105", "#pid18106"),
      }),
    ],
    expected: "uncertain",
  },
  {
    name: "matching redirect with mismatched stored values is uncertain",
    exchange: [
      ...open,
      write(selection, success),
      ...verify({ ...selection, negapoint: expected.negapoint }),
    ],
    expected: "uncertain",
  },
  {
    name: "a missing control during approval prevents a write",
    exchange: [view(), form(editor({ omit: "umpire" }))],
    expected: "conflict",
  },
  {
    name: "the forum account changes before approval",
    exchange: [view(thread({ uid: "3" }))],
    expected: "session-changed",
  },
];
for (const {
  name,
  opening = open,
  exchange,
  input = selection,
  expected: kind,
} of casesAfterApproval) {
  await exercise(name, [...opening, ...exchange], async (client) => {
    const ready = await client.openSpecialThreadEdit(target);
    assert.equal(ready.kind, "post-form");
    const edit = input;
    const first = client.editSpecialThread(ready.form, edit);
    const duplicate = client.editSpecialThread(ready.form, edit);
    const result = await first;
    assert.equal(result.kind, kind);
    assert.deepEqual(await duplicate, { kind: "invalid-input" });
    return { kind, duplicate: "invalid-input" };
  });
}
console.log(JSON.stringify(cases));
