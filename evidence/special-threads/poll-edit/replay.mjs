import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const entry = new URL(import.meta.url);
const [command, inputArchive, inputReferences, inputStock] =
  process.argv.slice(2);
if (command !== "--installed") {
  assert.match(process.version, /^v26\./);
  assert.equal(
    process.argv.length,
    5,
    "Usage: node replay.mjs SDK_TARBALL APP_FIXTURE_DIR DISCUZ_UPLOAD_DIR",
  );
  const archive = resolve(command);
  const references = resolve(inputArchive);
  const stock = resolve(inputReferences);
  const cwd = mkdtempSync(join(tmpdir(), "tsdm-poll-edit-consumer-"));
  try {
    writeFileSync(
      join(cwd, "package.json"),
      '{"private":true,"type":"module"}\n',
    );
    copyFileSync(entry, join(cwd, "replay.mjs"));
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
        join(cwd, "cache"),
        archive,
      ],
      { cwd, stdio: ["ignore", "ignore", 2] },
    );
    const replay = spawnSync(
      process.execPath,
      ["replay.mjs", "--installed", archive, references, stock],
      {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    if (replay.error) throw replay.error;
    process.stdout.write(replay.stdout);
    process.exitCode = replay.status ?? 1;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  process.exit(process.exitCode ?? 0);
}

const stockFiles = {
  "template/default/forum/post.php":
    "2ae5c3d8e1bd119cbf0cccd1aef7c84674b24a86fa2b6b5dfec50399229dd3fd",
  "template/default/forum/post_poll.php":
    "244735ff173e2703464a172ccc4ee117e9ecb45f6780bfe6b3d2a2ee1b7341f6",
  "source/app/forum/extend/extend_thread_poll.php":
    "b65f17f1adc440e576d5cb2f10c8449b9f9bfe750020ddfabff72f617dfbbe92",
};
for (const [file, sha256] of Object.entries(stockFiles))
  assert.equal(digest(readFileSync(join(inputStock, file))), sha256, file);

const references = [
  [
    "post_v16_edit_poll_editable.json",
    "e3b334092e98aa0ee5b998dfa527dfc2aaabdd4b77c9807c38d7a4ae653fd0d4",
  ],
  [
    "post_v16_edit_poll.json",
    "76e0be9f2395f17e6e9b7ad72039a78b065b9141763fa1609b546d7d9fb587b4",
  ],
].map(([file, sha256]) => {
  const bytes = readFileSync(join(inputReferences, file));
  assert.equal(digest(bytes), sha256, file);
  const { schema, action, first, poll } = JSON.parse(bytes);
  assert.deepEqual([schema, action, first], [16, "edit", 1]);
  const control = (name) => poll.inputs.find((item) => item.name === name);
  return {
    file,
    sha256,
    options: poll.options.map(({ id, displayorder, text, readonly }) => ({
      id: String(id),
      displayOrder: displayorder,
      labelSha256: digest(text),
      labelWritable: readonly === 0,
    })),
    expiration: control("expiration").value,
    maxChoices: control("maxchoices").value,
    resultsAfterVoting: control("visibilitypoll").checked === 1,
    publicVoters: control("overt").checked === 1,
  };
});
assert.deepEqual(
  references.map(({ options, expiration }) => [
    options.every(({ labelWritable }) => labelWritable),
    expiration,
  ]),
  [
    [true, "5"],
    [false, "3"],
  ],
);

const { createSpecialThreadClient } = await import("tsdm-sdk");
const origin = "https://poll.example.invalid";
const session = { memberId: "31", continuity: "offline-poll-session" };
const target = {
  threadType: "poll",
  boardId: "7",
  threadId: "9600050",
  postId: "9700050",
};
const viewPath = "/forum.php?mod=viewthread&tid=9600050";
const editPath =
  "/forum.php?mod=post&action=edit&fid=7&tid=9600050&pid=9700050&page=1";
const submitPath = "/forum.php?mod=post&action=edit&extra=&editsubmit=yes";
const attr = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
const page = (head, body) => `<!doctype html><html><head>${head}</head><body>
  <div id="um"><strong><a href="home.php?mod=space&amp;uid=31">Example owner</a></strong></div>
  ${body}</body></html>`;
const thread = page(
  `<link rel="canonical" href="${attr(viewPath)}">`,
  `
  <div id="postlist"><h1 class="ts"><span id="thread_subject">Example poll</span></h1>
    <div id="post_9700050"><div class="pi">
      <strong><a id="postnum9700050" href="${attr(viewPath)}"><em>1</em></a></strong>
      <div class="authi"><a class="xi2" href="home.php?mod=space&amp;uid=31">Example owner</a></div>
    </div><div class="pcb"><div id="postmessage_9700050">Original opening post</div></div>
    <div class="pob"><a class="editp" href="${attr(editPath)}">Edit</a></div></div>
  </div>`,
);
const editor = page(
  "",
  `
  <form id="postform" method="post" enctype="multipart/form-data" action="${attr(submitPath)}" onsubmit="return validate(this)">
    <input type="hidden" name="formhash" value="offline-form">
    <input type="hidden" name="posttime" value="1700000000">
    <input type="hidden" name="delattachop" value="0">
    <input type="hidden" name="wysiwyg" value="1">
    <input type="hidden" name="fid" id="fid" value="7">
    <input type="hidden" name="tid" value="9600050">
    <input type="hidden" name="pid" value="9700050">
    <input type="hidden" name="page" value="1">
    <input type="hidden" name="special" value="1">
    <input type="text" name="subject" value="Example poll">
    <input type="hidden" name="polls" value="yes">
    <div class="exfm cl"><div class="sinf sppoll z">
      <input type="hidden" name="fid" value="7">
      <p><input type="hidden" name="polloptionid[2001]" value="2001">
        <input type="text" name="displayorder[2001]" value="0">
        <input type="text" name="polloption[2001]" value="選項甲 &amp; &quot;乙&quot;改">
        <span id="pollUploadProgress_0"><input type="hidden" name="pollimage[2001]" value=""></span>
      </p>
      <p><input type="hidden" name="polloptionid[2002]" value="2002">
        <input type="text" name="displayorder[2002]" value="0">
        <input type="text" name="polloption[2002]" value="選項二改">
        <span id="pollUploadProgress_1"><input type="hidden" name="pollimage[2002]" value=""></span>
      </p>
      <p><input type="hidden" name="polloptionid[2003]" value="2003">
        <input type="text" name="displayorder[2003]" value="0">
        <input type="text" name="polloption[2003]" value="選項三改">
        <span id="pollUploadProgress_2"><input type="hidden" name="pollimage[2003]" value=""></span>
      </p>
      <p><input type="hidden" name="polloptionid[2004]" value="2004">
        <input type="text" name="displayorder[2004]" value="1">
        <input type="text" name="polloption[2004]" value="App 新增選項改">
        <span id="pollUploadProgress_3"><input type="hidden" name="pollimage[2004]" value=""></span>
      </p>
      <span id="polloption_new"></span>
      <p id="polloption_hidden" style="display:none">
        <input type="text" name="displayorder[]"><input type="text" name="polloption[]">
      </p>
    </div><div class="sadd z">
      <p><input type="text" name="maxchoices" id="maxchoices" value="2"></p>
      <p><input type="text" name="expiration" id="polldatas" value="5"></p>
      <p><input type="checkbox" name="visibilitypoll" id="visibilitypoll" value="1"></p>
      <p><input type="checkbox" name="overt" id="overt" value="1"></p>
    </div></div>
    <textarea name="message">Original opening post</textarea>
    <input type="hidden" name="save" value="">
    <button type="submit" name="editsubmit" value="true">Edit</button>
  </form>`,
);

const cases = [];
const get = (path, body) => ({ method: "GET", path, body });
const open = (view = thread, form = editor, paths = [viewPath, editPath]) => [
  get(paths[0], view),
  get(paths[1], form),
];

async function exercise(name, exchange, check) {
  const attempts = [];
  let rejected;
  const client = createSpecialThreadClient({
    origin,
    session: () => session,
    transport: {
      async request(url, request) {
        attempts.push({ method: request.method, url });
        try {
          const expected = exchange[attempts.length - 1];
          assert.ok(expected, `${name}: unexpected additional request`);
          assert.equal(
            url,
            origin + expected.path,
            `${name}: unexpected route or representation`,
          );
          assert.equal(request.method, expected.method);
          assert.equal(request.fresh, true);
          assert.deepEqual(request.session, session);
          assert.equal(Boolean(request.effect), expected.method === "POST");
          assert.ok(
            !Object.keys(request.headers ?? {}).some((key) =>
              /tsdmapp|x-app/i.test(key),
            ),
          );
          if (expected.method === "GET") assert.equal(request.body, undefined);
          else await expected.check(request);
          if (expected.lost) {
            attempts.at(-1).status = "response lost";
            return Promise.reject(
              new Error("Fixture lost response after dispatch"),
            );
          }
          const status = expected.status ?? 200;
          attempts.at(-1).status = status;
          return {
            url,
            status,
            contentType: "text/html",
            body: expected.body ?? "",
            redirect: "none",
            ...(expected.location && { location: expected.location }),
          };
        } catch (error) {
          rejected ??= error;
          throw error;
        }
      },
    },
  });
  let result;
  try {
    result = await check(client, attempts);
  } finally {
    if (rejected) throw rejected;
  }
  assert.equal(attempts.length, exchange.length, name);
  cases.push({
    name,
    nativeTrace: { attemptedTsdmAppRequests: 0, attempts },
    publicOutcome: result,
  });
}

function optionFacts(poll) {
  return poll.options.map(({ id, label, displayOrder }) => ({
    id,
    displayOrder: displayOrder.value,
    labelSha256: digest(label.value),
    labelWritable: label.writable,
  }));
}

await exercise(
  "editable poll opens with tied option order and raw expiry",
  open(),
  async (client, attempts) => {
    const result = await client.openSpecialThreadEdit(target);
    assert.equal(
      result?.kind,
      "post-form",
      `Editable poll should open as a post-form (${attempts.length} native requests attempted)`,
    );
    assert.deepEqual(result.form.target, target);
    const { poll } = result.form;
    const options = optionFacts(poll);
    assert.deepEqual(
      options,
      references[0].options,
      "Keep exact labels and values with their original IDs and preserve served row order, including ties",
    );
    assert.ok(poll.options.every(({ displayOrder }) => displayOrder.writable));
    assert.deepEqual(poll.expiration, { value: "5", writable: false });
    assert.deepEqual(poll.maxChoices, { value: "2", writable: true });
    assert.deepEqual(poll.resultsAfterVoting, { value: false, writable: true });
    assert.deepEqual(poll.publicVoters, { value: false, writable: true });
    const expiryEdit = await client.editSpecialThread(result.form, {
      expiration: "7",
    });
    assert.deepEqual(expiryEdit, { kind: "invalid-input" });
    return { kind: result.kind, ...poll, options, expiryEdit };
  },
);

const pollPanel = `<form id="poll" name="poll" method="post"
  action="forum.php?mod=misc&amp;action=votepoll&amp;fid=7&amp;tid=9600050&amp;pollsubmit=yes&amp;quickforward=yes"
  onsubmit="if($('post_9700050')) {ajaxpost('poll', 'post_9700050', 'post_9700050');return false}">
  <input type="hidden" name="formhash" value="offline-form">
  <div class="pinf">Example multiple choice poll</div>
  <div class="pcht"><table summary="poll panel"><tbody>
    <tr><td class="pslt"><input type="checkbox" name="pollanswers[]" value="2001"></td><td class="pvt">First label</td></tr>
    <tr><td class="pslt"><input type="checkbox" name="pollanswers[]" value="2002"></td><td class="pvt">Second label</td></tr>
    <tr><td class="pslt"><input type="checkbox" name="pollanswers[]" value="2003"></td><td class="pvt">Third label</td></tr>
    <tr><td class="pslt"><input type="checkbox" name="pollanswers[]" value="2004"></td><td class="pvt">Fourth label</td></tr>
    <tr><td><button type="submit" name="pollsubmit" disabled="disabled">Vote</button></td></tr>
  </tbody></table></div>
</form>`;
const noExpiryThread = thread.replace(
  "Original opening post</div></div>",
  `Original opening post</div>${pollPanel}</div>`,
);
const noExpiryEditor = editor
  .replace(
    'name="expiration" id="polldatas" value="5"',
    'name="expiration" id="polldatas" value="0"',
  )
  .replace(
    '<textarea name="message">',
    '<input type="checkbox" name="checkbox" value="0" checked><textarea name="message">',
  );
const editedLabel = `更改 & "保留"`;
const changes = {
  options: [{ id: "2002", label: editedLabel, displayOrder: "-1" }],
  maxChoices: "3",
  resultsAfterVoting: true,
  publicVoters: true,
};
const editedEditor = noExpiryEditor
  .replace(
    'name="polloption[2002]" value="選項二改"',
    `name="polloption[2002]" value="${attr(editedLabel)}"`,
  )
  .replace(
    'name="displayorder[2002]" value="0"',
    'name="displayorder[2002]" value="-1"',
  )
  .replace('id="maxchoices" value="2"', 'id="maxchoices" value="3"')
  .replace(
    'id="visibilitypoll" value="1"',
    'id="visibilitypoll" value="1" checked',
  )
  .replace('id="overt" value="1"', 'id="overt" value="1" checked');
let submitted;
const submit = {
  method: "POST",
  path: submitPath,
  status: 302,
  location: `${viewPath}#pid9700050`,
  async check(request) {
    assert.equal(request.referer, origin + editPath);
    assert.match(request.contentType, /^multipart\/form-data; boundary=/);
    const parts = await new Response(request.body, {
      headers: { "content-type": request.contentType },
    }).formData();
    assert.deepEqual(parts.getAll("fid"), ["7", "7"]);
    const expected = {
      formhash: "offline-form",
      tid: "9600050",
      pid: "9700050",
      special: "1",
      editsubmit: "true",
      subject: "Example poll",
      checkbox: "0",
      message: "Original opening post",
      expiration: "0",
      maxchoices: "3",
      visibilitypoll: "1",
      overt: "1",
      "polloptionid[2001]": "2001",
      "displayorder[2001]": "0",
      "polloption[2001]": '選項甲 & "乙"改',
      "polloptionid[2002]": "2002",
      "displayorder[2002]": "-1",
      "polloption[2002]": editedLabel,
      "polloptionid[2003]": "2003",
      "displayorder[2003]": "0",
      "polloption[2003]": "選項三改",
      "polloptionid[2004]": "2004",
      "displayorder[2004]": "1",
      "polloption[2004]": "App 新增選項改",
    };
    for (const [name, value] of Object.entries(expected))
      assert.deepEqual(parts.getAll(name), [value], name);
    assert.deepEqual(
      [...parts.keys()].filter((name) => /polloptionid\[/.test(name)),
      [
        "polloptionid[2001]",
        "polloptionid[2002]",
        "polloptionid[2003]",
        "polloptionid[2004]",
      ],
    );
    submitted = {
      fieldNames: [...parts.keys()],
      optionIDs: ["2001", "2002", "2003", "2004"],
      expiration: parts.get("expiration"),
      changedLabelSha256: digest(parts.get("polloption[2002]")),
    };
  },
};

await exercise(
  "approved label, order and settings with independent no-expiry evidence",
  [
    ...open(noExpiryThread, noExpiryEditor),
    ...open(noExpiryThread, noExpiryEditor),
    submit,
    ...open(noExpiryThread, editedEditor),
  ],
  async (client) => {
    const prepared = await client.openSpecialThreadEdit(target);
    assert.equal(prepared.kind, "post-form");
    const result = await client.editSpecialThread(prepared.form, changes);
    assert.equal(
      result.kind,
      "edited",
      "A qualified poll edit must be submitted and independently read back",
    );
    assert.deepEqual(result.post, {
      threadId: "9600050",
      postId: "9700050",
      url: `${origin}/forum.php?mod=redirect&goto=findpost&ptid=9600050&pid=9700050`,
    });
    return { ...result, submitted };
  },
);

const readOnlyPaths = [
  "/forum.php?mod=viewthread&tid=9600010",
  "/forum.php?mod=post&action=edit&fid=2&tid=9600010&pid=9700012&page=1",
];
const readOnlyTarget = {
  threadType: "poll",
  boardId: "2",
  threadId: "9600010",
  postId: "9700012",
};
const readOnlyThread = thread
  .replaceAll(attr(viewPath), attr(readOnlyPaths[0]))
  .replaceAll(attr(editPath), attr(readOnlyPaths[1]))
  .replaceAll("9700050", "9700012");
const readOnlyEditor = editor
  .replaceAll('name="fid" id="fid" value="7"', 'name="fid" id="fid" value="2"')
  .replaceAll('name="fid" value="7"', 'name="fid" value="2"')
  .replaceAll("9600050", "9600010")
  .replaceAll("9700050", "9700012")
  .replace(/<p><input type="hidden" name="polloptionid\[2004\]"[^]*?<\/p>/, "")
  .replaceAll("[2001]", "[1001]")
  .replaceAll('value="2001"', 'value="1001"')
  .replaceAll("[2002]", "[1002]")
  .replaceAll('value="2002"', 'value="1002"')
  .replaceAll("[2003]", "[1003]")
  .replaceAll('value="2003"', 'value="1003"')
  .replace(
    'name="polloption[1001]" value="選項甲 &amp; &quot;乙&quot;改"',
    'name="polloption[1001]" value="選項甲 &amp; &quot;乙&quot; 000000" readonly',
  )
  .replace(
    'name="polloption[1002]" value="選項二改"',
    'name="polloption[1002]" value="選項二" readonly',
  )
  .replace(
    'name="polloption[1003]" value="選項三改"',
    'name="polloption[1003]" value="選項三" readonly',
  )
  .replace(
    'name="displayorder[1002]" value="0"',
    'name="displayorder[1002]" value="1"',
  )
  .replace(
    'name="displayorder[1003]" value="0"',
    'name="displayorder[1003]" value="2"',
  )
  .replace('id="polldatas" value="5"', 'id="polldatas" value="3"')
  .replace(
    'id="visibilitypoll" value="1"',
    'id="visibilitypoll" value="1" checked',
  )
  .replace('id="overt" value="1"', 'id="overt" value="1" checked');
await exercise(
  "readonly labels are visible and a relabel never dispatches",
  open(readOnlyThread, readOnlyEditor, readOnlyPaths),
  async (client) => {
    const prepared = await client.openSpecialThreadEdit(readOnlyTarget);
    assert.equal(prepared.kind, "post-form");
    const poll = prepared.form.poll;
    const options = optionFacts(poll);
    assert.deepEqual(options, references[1].options);
    assert.ok(poll.options.every(({ displayOrder }) => displayOrder.writable));
    assert.deepEqual(poll.expiration, { value: "3", writable: false });
    assert.deepEqual(poll.maxChoices, { value: "2", writable: true });
    assert.deepEqual(poll.resultsAfterVoting, { value: true, writable: true });
    assert.deepEqual(poll.publicVoters, { value: true, writable: true });
    const edit = await client.editSpecialThread(prepared.form, {
      options: [{ id: "1001", label: "Disallowed" }],
    });
    assert.deepEqual(edit, { kind: "invalid-input" });
    return { prepared: { ...poll, options }, edit };
  },
);

const disabledAndOmitted = noExpiryEditor
  .replace(
    'name="polloption[2002]" value="選項二改"',
    'name="polloption[2002]" value="選項二改" disabled',
  )
  .replace(/<p><input type="checkbox" name="overt"[^>]*><\/p>/, "");
await exercise(
  "disabled controls are not writable and missing settings stay absent",
  open(noExpiryThread, disabledAndOmitted),
  async (client) => {
    const prepared = await client.openSpecialThreadEdit(target);
    assert.equal(prepared.kind, "post-form");
    assert.deepEqual(prepared.form.poll.options[1].label, {
      value: "選項二改",
      writable: false,
    });
    assert.equal(Object.hasOwn(prepared.form.poll, "publicVoters"), false);
    const forbidden = await client.editSpecialThread(prepared.form, {
      options: [{ id: "2002", label: "Disallowed" }],
    });
    assert.deepEqual(forbidden, { kind: "invalid-input" });
    const unrelated = await client.editSpecialThread(prepared.form, {
      options: [{ id: "2001", label: "Allowed label only" }],
    });
    assert.deepEqual(unrelated, {
      kind: "unsupported",
      reason: "unqualified-poll-fields",
    });
    return {
      labelWritable: false,
      publicVoters: "absent",
      forbidden,
      unrelated,
    };
  },
);

const timedZeroThread = noExpiryThread.replace(
  '<div class="pcht">',
  '<p class="ptmr"><strong>2 hours</strong></p><div class="pcht">',
);
const authoredPanel = thread.replace(
  "Original opening post</div>",
  `Original opening post${pollPanel}</div>`,
);
for (const [name, view, form] of [
  [
    "nonzero offered expiry cannot be carried through an unrelated edit",
    thread,
    editor,
  ],
  [
    "rounded zero with an active countdown is unqualified",
    timedZeroThread,
    noExpiryEditor,
  ],
  [
    "a poll form inside authored markup cannot qualify expiry",
    authoredPanel,
    noExpiryEditor,
  ],
]) {
  await exercise(name, open(view, form), async (client) => {
    const prepared = await client.openSpecialThreadEdit(target);
    assert.equal(prepared.kind, "post-form");
    const result = await client.editSpecialThread(prepared.form, changes);
    assert.deepEqual(result, {
      kind: "unsupported",
      reason: "unqualified-expiration",
    });
    return { offeredExpiration: prepared.form.poll.expiration.value, result };
  });
}

for (const [name, result] of [
  [
    "redirect without an observed option change stays uncertain",
    [submit, ...open(noExpiryThread, noExpiryEditor)],
  ],
  [
    "lost response stays uncertain and gets no retry",
    [{ ...submit, lost: true }],
  ],
]) {
  await exercise(
    name,
    [
      ...open(noExpiryThread, noExpiryEditor),
      ...open(noExpiryThread, noExpiryEditor),
      ...result,
    ],
    async (client) => {
      const prepared = await client.openSpecialThreadEdit(target);
      assert.equal(prepared.kind, "post-form");
      const outcome = await client.editSpecialThread(prepared.form, changes);
      assert.deepEqual(outcome, { kind: "uncertain" });
      assert.deepEqual(await client.editSpecialThread(prepared.form, changes), {
        kind: "invalid-input",
      });
      return outcome;
    },
  );
}

await exercise(
  "conflicting native board identity is refused",
  open(thread, editor.replace('name="fid" value="7"', 'name="fid" value="8"')),
  async (client) => {
    const result = await client.openSpecialThreadEdit(target);
    assert.equal(result.kind, "browser-handoff");
    return result;
  },
);

console.log(
  JSON.stringify(
    {
      archiveSha256: digest(readFileSync(inputArchive)),
      replaySha256: digest(readFileSync(entry)),
      node: process.version,
      nativeFixtures: {
        thread: digest(thread),
        editor: digest(editor),
        noExpiryThread: digest(noExpiryThread),
        noExpiryEditor: digest(noExpiryEditor),
        editedEditor: digest(editedEditor),
        readOnlyThread: digest(readOnlyThread),
        readOnlyEditor: digest(readOnlyEditor),
        timedZeroThread: digest(timedZeroThread),
        authoredPanel: digest(authoredPanel),
        disabledAndOmitted: digest(disabledAndOmitted),
      },
      stock: {
        pin: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
        files: stockFiles,
      },
      cases,
      offlineAppReference: {
        pin: "b071aa4ec93502458f0988ff2a5febff811a62e7",
        fixtures: references,
      },
      replay:
        "node evidence/special-threads/poll-edit/replay.mjs SDK_TARBALL APP_FIXTURE_DIR DISCUZ_UPLOAD_DIR",
    },
    null,
    2,
  ),
);
