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

const input = new URL("fixture.json", import.meta.url);
const fixture = JSON.parse(readFileSync(input));
const sha = (data) => createHash("sha256").update(data).digest("hex");
if (process.argv[2] !== "--installed") {
  const archive = resolve(process.argv[2] ?? "dist/tsdm-sdk-0.2.1.tgz");
  const cwd = mkdtempSync(join(tmpdir(), "sdk-activity-editor-consumer-"));
  try {
    writeFileSync(
      join(cwd, "package.json"),
      '{"type":"module","private":true}',
    );
    copyFileSync(fileURLToPath(import.meta.url), join(cwd, "replay.mjs"));
    copyFileSync(input, join(cwd, "fixture.json"));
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
      { cwd },
    );
    const proc = execFileSync(process.execPath, ["replay.mjs", "--installed"], {
      cwd,
      encoding: "utf8",
    });
    console.log(
      JSON.stringify(
        {
          candidateSHA256: sha(readFileSync(archive)),
          fixtureSHA256: sha(readFileSync(input)),
          replaySHA256: sha(readFileSync(new URL(import.meta.url))),
          appCommit: fixture.appCommit,
          stockCommit: fixture.stockCommit,
          appPins: Object.fromEntries(
            Object.entries(fixture.app).map(([name, { sha256 }]) => [
              name,
              sha256,
            ]),
          ),
          stockPins: fixture.stock,
          replay:
            "node evidence/special-threads/activity-edit/replay.mjs dist/tsdm-sdk-0.2.1.tgz",
          cases: JSON.parse(proc),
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
const origin = "https://activity.example.invalid";
const app = (name) => fixture.app[`${name}.json`];
const single = app("post_v16_edit_activity_image");
const ranged = app("post_v16_edit_activity_ranged");
const submit = "/forum.php?mod=post&action=edit&extra=&editsubmit=yes";
const threadURL = (t) => `/forum.php?mod=viewthread&tid=${t.threadId}`;
const editURL = (t) =>
  `/forum.php?mod=post&action=edit&fid=${t.boardId}&tid=${t.threadId}&pid=${t.postId}&page=1`;
const asset = "/data/attachment/forum/fixture/activity.png";
const html = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const profile = (uid) => `home.php?mod=space&amp;uid=${uid}`;
const header = (uid) =>
  `<div id="um"><strong><a href="${profile(uid)}">Fixture member</a></strong></div>`;
const hidden = (n, v) => `<input type="hidden" name="${n}" value="${html(v)}">`;
const fixed = (t) => ({
  formhash: "fixture-hash",
  posttime: "1700000000",
  delattachop: "0",
  wysiwyg: "1",
  fid: t.boardId,
  tid: t.threadId,
  pid: t.postId,
  page: "1",
  special: "4",
  save: "",
});
const stockMode =
  "if(this.checked){$('certainstarttime').style.display='none';$('uncertainstarttime').style.display='';}else{$('certainstarttime').style.display='';$('uncertainstarttime').style.display='none';}";
function thread({ target, viewer }, opts = {}) {
  const { photo = asset, author = viewer, photoInMessage = false } = opts;
  const image = photo
    ? `<a href="javascript:;"><img src="${html(photo)}.thumb.jpg" onclick="zoom(this, '${html(photo)}')"></a>`
    : `<div class="nophoto"></div>`;
  const activityBox = `<div class="act pbm cl"><div class="spvimg">${image}</div><div class="spi"><strong>Fixture activity</strong></div></div>`;
  return `<!doctype html><link rel="canonical" href="${html(threadURL(target))}">${header(viewer)}
    <div id="postlist"><div id="post_${target.postId}"><div class="pi"><strong><a id="postnum${target.postId}" href="${html(threadURL(target))}">1</a></strong>
    <div class="authi"><a class="xi2" href="${profile(author)}">Fixture author</a></div></div>
    ${photoInMessage ? "" : activityBox}
    <div id="postmessage_${target.postId}">Untouched opener${photoInMessage ? activityBox : ""}</div><div class="pob"><a class="editp" href="${html(editURL(target))}">Edit</a></div></div></div>`;
}
function editor(
  { target, viewer, activity },
  {
    aid = "9",
    photo = asset,
    values = {},
    selected = [],
    disabled = [],
    disableFemale = false,
    omit = [],
    duplicate = "",
    ranged: forcedMode,
  } = {},
) {
  const source = Object.fromEntries(
    activity.inputs.map(({ name, value }) => [name, value]),
  );
  const range =
    forcedMode ??
    activity.inputs.find(({ name }) => name === "activitytime").checked;
  const input = (n, id = n) =>
    omit.includes(n)
      ? ""
      : `<input type="text" id="${id}" name="${n}" value="${html(values[n] ?? source[n])}" ${disabled.includes(n) ? "disabled" : ""}>`;
  const profiles = activity.inputs
    .filter(({ name }) => name === "userfield[]")
    .map(
      ({ value, label }) =>
        `<label for="userfield_${value}"><input type="checkbox" name="userfield[]" id="userfield_${value}" value="${value}" ${selected.includes(value) ? "checked" : ""} ${disabled.includes(value) ? "disabled" : ""}>${label}</label>`,
    )
    .join("");
  const image =
    aid === null
      ? ""
      : `<input type="hidden" name="activityaid" id="activityaid" value="${aid}"><input type="hidden" name="activityaid_url" id="activityaid_url">
    <div id="activityattach_image">${aid && photo ? `<a href="${html(photo)}"><img class="spimg" src="${html(photo)}.thumb.jpg"></a>` : ""}</div>`;
  return `<!doctype html>${header(viewer)}<form id="postform" method="post" action="${html(submit)}" enctype="multipart/form-data" onsubmit="return validate(this)">
    ${Object.entries(fixed(target))
      .map(([n, v]) => hidden(n, v))
      .join("")}
    <input name="subject" value="Fixture activity">
    <div id="certainstarttime" ${range ? 'style="display:none"' : ""}>${input("starttimefrom[0]", "starttimefrom_0")}</div>
    <div id="uncertainstarttime" ${range ? "" : 'style="display:none"'}>${input("starttimefrom[1]", "starttimefrom_1")}${input("starttimeto")}</div>
    <label><input name="activitytime" id="activitytime" type="checkbox" value="1" onclick="${html(stockMode)}" ${range ? "checked" : ""}>Range</label>
    <dl><dd>${input("activityplace")}</dd><dd><ul id="activitytypelist" style="display:none">${activity.types.map((x) => `<li>${x}</li>`).join("")}</ul>${input("activityclass")}</dd>
    <dd>${input("activitynumber")}${omit.includes("gender") ? "" : `<select name="gender" id="gender" ${disabled.includes("gender") ? "disabled" : ""}><option value="0">Any</option><option value="1">Male</option><option value="2" ${disableFemale ? "disabled" : ""}>Female</option></select>`}</dd>
    <dd>${profiles}</dd><dd>${input("activitycredit")}${omit.includes("activitycredit") ? "" : activity.credit.title}<p>Participant credit</p></dd>
    <dd>${input("cost")}${input("activityexpiration")}</dd><dd>${image}</dd></dl>
    ${duplicate}<textarea name="message">Untouched opener</textarea>
    <button type="submit" name="editsubmit" value="true">Save</button></form>`;
}
const read = (data, opts = {}, threadOpts = {}) => [
  { path: threadURL(data.target), body: thread(data, threadOpts) },
  { path: editURL(data.target), body: editor(data, opts) },
];
const cases = [];
async function exercise(name, data, expected, main) {
  if (
    process.env.TSDM_ACTIVITY_EDIT_CASE &&
    !name.includes(process.env.TSDM_ACTIVITY_EDIT_CASE)
  )
    return;
  const trace = [];
  let blocked;
  const session = { memberId: data.viewer, continuity: "fixture-continuity" };
  const client = createSpecialThreadClient({
    origin,
    session: () => session,
    transport: {
      async request(raw, req) {
        const url = new URL(raw);
        const entry = {
          method: req.method,
          path: url.pathname,
          mod: url.searchParams.get("mod"),
          action: url.searchParams.get("action"),
        };
        trace.push(entry);
        const step = expected[trace.length - 1];
        try {
          assert.ok(
            !/tsdmapp|nodoc/i.test(url.pathname + url.search),
            "Attempted App route or projection",
          );
          assert.deepEqual(
            [req.method, raw],
            [step?.method ?? "GET", origin + step?.path],
            `${name} unexpected wire request`,
          );
          assert.equal(req.fresh, true);
          assert.equal(req.effect, req.method === "POST");
          assert.deepEqual(req.session, session);
          if (req.method === "POST") {
            assert.match(req.contentType, /^multipart\/form-data; boundary=/);
            assert.equal(req.referer, origin + editURL(data.target));
            const fields = await new Response(req.body, {
              headers: { "Content-Type": req.contentType },
            }).formData();
            assert.deepEqual(
              [...fields],
              step.fields,
              "exact fields and preserved repetitions",
            );
          }
        } catch (error) {
          blocked ??= error;
          throw error;
        }
        if (step.lost) {
          entry.response = "lost";
          throw Error("Response lost");
        }
        entry.response = step.status ?? 200;
        return {
          url: raw,
          redirect: "none",
          contentType: "text/html",
          body: step.body ?? "",
          status: entry.response,
          ...(step.location && { location: step.location }),
        };
      },
    },
  });
  let parity;
  try {
    parity = await main(client);
  } finally {
    if (blocked) throw blocked;
  }
  assert.equal(trace.length, expected.length, `${name} request count`);
  cases.push({
    name,
    nativeTrace: { appAttempts: 0, requests: trace },
    publicParity: parity,
  });
}
async function open(client, data) {
  const result = await client.openSpecialThreadEdit(data.target);
  assert.equal(result.kind, "post-form");
  assert.deepEqual(result.form.target, data.target);
  assert.ok(
    Object.isFrozen(result.form) && Object.isFrozen(result.form.activity),
  );
  return result.form;
}
for (const [name, data] of [
  ["single", single],
  ["ranged", ranged],
]) {
  const contract = Object.fromEntries(
    data.activity.inputs.map((x) => [x.name, x.value]),
  );
  await exercise(
    `${name} activity opening`,
    data,
    read(data, { aid: "" }, { photo: "" }),
    async (client) => {
      const { activity } = await open(client, data);
      assert.deepEqual(activity.time, {
        mode: name === "single" ? "single" : "range",
        modeDisabled: false,
        singleStart: { value: contract["starttimefrom[0]"], disabled: false },
        rangeStart: { value: contract["starttimefrom[1]"], disabled: false },
        rangeEnd: { value: contract.starttimeto, disabled: false },
      });
      assert.deepEqual(activity.categories, data.activity.types);
      assert.deepEqual(activity.place, {
        value: contract.activityplace,
        disabled: false,
      });
      assert.deepEqual(activity.category, {
        value: contract.activityclass,
        disabled: false,
      });
      assert.deepEqual(
        activity.profileFields.map((x) => [x.value, x.checked, x.disabled]),
        data.activity.inputs
          .filter((x) => x.name === "userfield[]")
          .map((x) => [x.value, Boolean(x.checked), Boolean(x.disabled)]),
      );
      assert.deepEqual(activity.credit, {
        amount: { value: "0", disabled: false },
        title: data.activity.credit.title,
        id: null,
        unit: null,
        min: null,
        max: null,
      });
      assert.deepEqual(activity.image, {
        state: "blank",
        activityaid: contract.activityaid,
      });
      assert.equal(activity.canSubmit, false);
      return {
        mode: activity.time.mode,
        image: activity.image,
        credit: activity.credit,
        missingNumericCreditId: true,
      };
    },
  );
}
for (const [name, opts, threadOpts, state] of [
  ["omitted image aid", { aid: null }, {}, "omitted"],
  ["blank aid despite displayed image", { aid: "" }, {}, "blank"],
  ["image markup inside opening message", {}, { photoInMessage: true }, "unverified"],
  [
    "unmatched image identity",
    {},
    { photo: asset.replace("activity", "different") },
    "unverified",
  ],
  [
    "disabled checked participant control",
    { selected: ["mobile"], disabled: ["mobile"] },
    {},
    "verified",
  ],
  [
    "disabled active endpoint",
    { disabled: ["starttimefrom[1]"] },
    {},
    "verified",
  ],
  ["omitted credit amount", { omit: ["activitycredit"] }, {}, "verified"],
]) {
  await exercise(
    name,
    ranged,
    read(ranged, opts, threadOpts),
    async (client) => {
      const form = await open(client, ranged);
      assert.equal(form.activity.image.state, state);
      assert.equal(form.activity.canSubmit, false);
      if (name.startsWith("disabled checked"))
        assert.deepEqual(form.activity.profileFields[0], {
          value: "mobile",
          label: "手机",
          checked: true,
          disabled: true,
        });
      if (name.startsWith("disabled active"))
        assert.equal(form.activity.time.rangeStart.disabled, true);
      if (name.startsWith("omitted credit"))
        assert.equal(form.activity.credit, null);
      assert.deepEqual(
        await client.editSpecialThread(form, { place: "Changed" }),
        { kind: "unsupported", reason: "unqualified-activity-fields" },
      );
      return { state, canSubmit: false, edit: "unsupported" };
    },
  );
}
await exercise(
  "stock doubled slash under the attachment root",
  ranged,
  read(ranged, { photo: asset.replace("/attachment/forum/", "/attachment//forum/") }),
  async (client) => {
    const { activity } = await open(client, ranged);
    assert.deepEqual(activity.image, { state: "verified", activityaid: "9", url: new URL(asset, origin).href });
    assert.equal(activity.canSubmit, true);
    return { image: activity.image, canSubmit: true };
  },
);
const opts = { selected: ["mobile", "realname"] };
const ready = read(ranged, opts);
const newTime = "2026-12-02 19:00";
const acceptedLocation = `forum.php?mod=viewthread&tid=${ranged.target.threadId}&page=1&extra=#pid${ranged.target.postId}`;
function post(place, category, end, response) {
  const base = Object.fromEntries(
    ranged.activity.inputs.map((x) => [x.name, x.value]),
  );
  const fields = [
    ...Object.entries(fixed(ranged.target)),
    ["subject", "Fixture activity"],
    ["starttimefrom[0]", base["starttimefrom[0]"]],
    ["starttimefrom[1]", base["starttimefrom[1]"]],
    ["starttimeto", end],
    ["activitytime", "1"],
    ["activityplace", place],
    ["activityclass", category],
    ["activitynumber", "0"],
    ["gender", "0"],
    ["userfield[]", "mobile"],
    ["userfield[]", "realname"],
    ["activitycredit", "0"],
    ["cost", "0"],
    ["activityexpiration", ""],
    ["activityaid", "9"],
    ["activityaid_url", ""],
    ["message", "Untouched opener"],
    ["editsubmit", "true"],
  ];
  return { path: submit, method: "POST", fields, ...response };
}
const original = Object.fromEntries(
  ranged.activity.inputs.map((x) => [x.name, x.value]),
);
const changed = {
  place: "New place & room",
  time: {
    mode: "range",
    startsAt: original["starttimefrom[1]"],
    endsAt: newTime,
  },
};
const success = { status: 301, location: acceptedLocation };
const stored = read(ranged, {
  ...opts,
  values: { activityplace: changed.place, starttimeto: newTime },
});
for (const [name, changes, exchange, expected] of [
  [
    "approved activity edit preserves positive aid and repeated fields",
    changed,
    [
      ...ready,
      post(changed.place, original.activityclass, newTime, success),
      ...stored,
    ],
    "edited",
  ],
  [
    "empty category refused",
    { category: "" },
    [
      ...ready,
      post(original.activityplace, "", original.starttimeto, {
        body: `<div id="messagetext" class="alert_error"><p>${fixture.nativeCategoryRefusal}</p></div>`,
      }),
    ],
    "refused",
  ],
  [
    "lost response consumes the form",
    changed,
    [
      ...ready,
      post(changed.place, original.activityclass, newTime, { lost: true }),
    ],
    "uncertain",
  ],
  [
    "the approved gender becomes unavailable while the selected option stays the same",
    { gender: "2" },
    read(ranged, { ...opts, disableFemale: true }),
    "conflict",
  ],
  [
    "image changed before dispatch",
    changed,
    read(
      ranged,
      { ...opts, aid: "10", photo: asset.replace("activity", "other") },
      { photo: asset.replace("activity", "other") },
    ),
    "conflict",
  ],
  [
    "different aid at readback prevents confirmation",
    changed,
    [
      ...ready,
      post(changed.place, original.activityclass, newTime, success),
      ...read(ranged, {
        ...opts,
        aid: "10",
        values: { activityplace: changed.place, starttimeto: newTime },
      }),
    ],
    "uncertain",
  ],
  [
    "image changes cannot be selected",
    { activityaid: "10" },
    [],
    "invalid-input",
  ],
]) {
  await exercise(name, ranged, [...ready, ...exchange], async (client) => {
    const form = await open(client, ranged);
    assert.deepEqual(form.activity.image, {
      state: "verified",
      activityaid: "9",
      url: origin + asset,
    });
    const result = await client.editSpecialThread(form, changes);
    assert.equal(result.kind, expected);
    if (expected === "edited")
      assert.equal(result.post.postId, ranged.target.postId);
    if (expected === "refused")
      assert.equal(result.reason, app("result_activity_refused").reason);
    if (expected !== "invalid-input")
      assert.deepEqual(await client.editSpecialThread(form, changes), {
        kind: "invalid-input",
      });
    return result;
  });
}
console.log(JSON.stringify(cases));
