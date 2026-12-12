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
  const cwd = mkdtempSync(join(tmpdir(), "sdk-bounty-consumer-"));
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
            "node evidence/special-threads/bounty-edit/replay.mjs dist/tsdm-sdk-0.2.1.tgz",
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
const origin = "https://bounty.example.invalid";
const submit = "/forum.php?mod=post&action=edit&extra=&editsubmit=yes";
const app = (name) => fixture.app[`${name}.json`];
const owner = app("post_v16_edit_reward_open");
const moderator = app("post_v16_edit_reward_readonly");
const resolved = app("post_v16_edit_reward_resolved");
const threadURL = ({ threadId }) => `/forum.php?mod=viewthread&tid=${threadId}`;
const editorURL = ({ boardId, threadId, postId }) =>
  `/forum.php?mod=post&action=edit&fid=${boardId}&tid=${threadId}&pid=${postId}&page=1`;
const html = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const profile = (uid) => `home.php?mod=space&amp;uid=${uid}`;
const header = (uid) =>
  `<div id="um"><strong><a href="${profile(uid)}">Fixture member</a></strong></div>`;
const hidden = (name, value) =>
  `<input type="hidden" name="${name}" value="${value}">`;
const fixed = ({ target }) => ({
  formhash: "fixture-hash",
  posttime: "1700000000",
  delattachop: "0",
  wysiwyg: "1",
  fid: target.boardId,
  tid: target.threadId,
  pid: target.postId,
  page: "1",
  special: "3",
  save: "",
});
const subject = "Fictional bounty";
const message = "Untouched opening text";

function thread(data, { amount = data.reward.price, body = message } = {}) {
  const { target, viewer, author, reward } = data;
  return `<!doctype html><link rel="canonical" href="${html(threadURL(target))}">${header(viewer)}
  <div id="postlist"><div id="post_${target.postId}"><div class="pi"><strong><a id="postnum${target.postId}" href="${html(threadURL(target))}">1</a></strong>
  <div class="authi"><a class="xi2" href="${profile(author)}">Fixture author</a></div></div>
  <div class="rwd cl"><div class="${amount === -1 ? "rsld" : "rusld"} z">Reward<cite>${Math.abs(amount)}</cite>${html(reward.credit.title)}<em>${amount === -1 ? "Solved" : "Unsolved"}</em></div>
  <div class="rwdn"><div id="postmessage_${target.postId}">${body}</div></div></div>
  <div class="pob"><a class="editp" href="${html(editorURL(target))}">Edit</a></div></div></div>`;
}

function editor(data, overrides) {
  const { target, reward, viewer } = data;
  const { price, have, min, max, tax, state, control, token, unit, blankValidator } = {
    price: reward.price,
    have: reward.have,
    min: reward.min,
    max: reward.max,
    tax: reward.tax,
    state: reward.state,
    token: "fixture-hash",
    unit: reward.credit.unit,
    ...overrides,
  };
  const title = html(reward.credit.title);
  const visible =
    state === "open"
      ? `<label for="rewardprice">Reward Price:</label>
  <input type="text" name="rewardprice" id="rewardprice" class="px pxs" onkeyup="getrealprice(this.value)" size="6" value="${price}">
  ${title}, After-tax Addition <strong id="realprice">0</strong> ${html(unit)}${title}
  <p class="mtn xg1">Price cannot be lower than ${min} ${html(unit)}${max ? `, Cannot be higher than ${max} ${html(unit)}` : ""}${have === null ? "" : `, You have ${have} ${html(unit)}${title}`}</p>`
      : state === "readonly"
        ? `Reward Price: ${price} ${html(unit)}${title}`
        : `Resolved Rewards ${hidden("rewardprice", price)}`;
  return `<!doctype html>${header(viewer)}<form method="post" id="postform" action="${html(submit)}" enctype="multipart/form-data" onsubmit="return validate(this)">
  ${Object.entries({ ...fixed(data), formhash: token })
    .map(([name, value]) => hidden(name, value))
    .join("")}
  <input name="subject" value="${subject}"><div class="exfm cl">${control ?? visible}
  <p class="mtn xg1">${reward.expiration_days} days after, if you still have not set the best answer, the moderator has the right to choose for you</p></div>
  <script type="text/javascript" reload="1">
  function getrealprice(price){
    if(!price.search(/^\\d+$/) ) {
      n = Math.ceil(parseInt(price) + price * ${tax});
      if(price > 32767) { $('realprice').innerHTML = '<b>Price cannot be higher than 32767</b>'; }
      else if(price < ${price}) { $('realprice').innerHTML = '<b>Cannot fall</b>'; }
      else if(price < ${min} || (${max} > 0 && price > ${max})) { $('realprice').innerHTML = '<b>Price Out of Range</b>'; }
      else { $('realprice').innerHTML = n; }
    }
  }
  ${blankValidator ?? ""}
  </script>
  ${state === "readonly" ? `<select name="readperm"><option value="">Unlimited</option></select>` : ""}
  <textarea name="message">${message}</textarea><input type="checkbox" name="parseurloff" value="1" checked>
  <button type="submit" id="postsubmit" name="editsubmit" value="true">Save</button></form>`;
}

const read = (data, override = {}, threadOverride) => [
  { path: threadURL(data.target), body: thread(data, threadOverride) },
  { path: editorURL(data.target), body: editor(data, override) },
];
const redirect = (data) =>
  `forum.php?mod=viewthread&tid=${data.target.threadId}&page=1&extra=#pid${data.target.postId}`;
const errorNotice = (message) =>
  `<div class="alert_error" id="messagetext"><p>${message}</p></div>`;
const notice = (reason) => errorNotice(fixture.nativeNotices[reason]);
const post = (price, response) => ({
  method: "POST",
  path: submit,
  price,
  ...response,
});
const cases = [];

async function check(name, data, exchange, publicCheck) {
  if (
    process.env.TSDM_BOUNTY_CASE &&
    !name.includes(process.env.TSDM_BOUNTY_CASE)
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
        const step = exchange[trace.length - 1];
        try {
          assert.ok(
            !/tsdmapp|nodoc/i.test(url.pathname + url.search),
            "Attempted an App request or projection",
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
            assert.equal(req.referer, origin + editorURL(data.target));
            const form = await new Response(req.body, {
              headers: { "Content-Type": req.contentType },
            }).formData();
            assert.deepEqual([...form.keys()], [...new Set(form.keys())]);
            assert.deepEqual(Object.fromEntries(form), {
              ...fixed(data),
              formhash: "fresh-hash",
              subject,
              message,
              parseurloff: "1",
              editsubmit: "true",
              rewardprice: String(step.price),
            });
          }
        } catch (error) {
          blocked ??= error;
          throw error;
        }
        if (step.lost) {
          entry.response = "lost";
          throw new Error("Response lost after dispatch");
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
    parity = await publicCheck(client);
  } finally {
    if (blocked) throw blocked;
  }
  assert.equal(trace.length, exchange.length, `${name} request count`);
  cases.push({
    name,
    nativeTrace: { appAttempts: 0, requests: trace },
    publicParity: parity,
  });
}

async function open(client, data, override = {}) {
  const result = await client.openSpecialThreadEdit(data.target);
  assert.equal(result.kind, "post-form");
  assert.deepEqual(result.form.target, data.target);
  const { reward } = data;
  const {
    state = reward.state,
    price = reward.price,
    have = reward.have,
    min = reward.min,
    max = reward.max,
    tax = reward.tax,
  } = override;
  const expected = {
    state,
    price,
    credit: {
      id: null,
      title: reward.credit.title,
      unit: state === "resolved" ? null : (override.unit ?? reward.credit.unit),
    },
    have,
    min,
    max,
    tax,
    expirationDays: reward.expiration_days,
  };
  if (state !== "readonly")
    expected.rewardprice = {
      type: state === "open" ? "text" : "hidden",
      value: String(price),
    };
  assert.deepEqual(result.form.bounty, expected);
  return result.form;
}
for (const data of [owner, moderator, resolved]) {
  await check(
    `${data.reward.state} bounty opening`,
    data,
    read(data),
    async (client) => {
      const form = await open(client, data);
      assert.ok(Object.isFrozen(form) && Object.isFrozen(form.bounty));
      if (data !== owner)
        assert.deepEqual(
          await client.editSpecialThread(form, { rewardprice: 4 }),
          { kind: "invalid-input" },
        );
      return {
        kind: "post-form",
        terms: form.bounty,
        offeredByViewer: data.viewer,
        author: data.author,
        creditIdParity: "unknown",
      };
    },
  );
}
await check(
  "unknown balance remains unknown",
  owner,
  read(owner, { have: null }),
  async (client) => {
    const form = await open(client, owner, { have: null });
    return { kind: "post-form", have: form.bounty.have };
  },
);
await check(
  "open amount and visible credit terms agree with the native editor",
  owner,
  read(owner, { max: 9, unit: "¢", have: 0 }),
  async (client) => {
    const form = await open(client, owner, { max: 9, have: 0, unit: "¢" });
    return { kind: "post-form", terms: form.bounty };
  },
);

await check(
  "body lookalike cannot compete with the forum bounty badge",
  owner,
  read(owner, {}, {
    body: `${message}<div class="rwd"><div class="rusld">Reward<cite>99</cite>Lookalike<em>Unsolved</em></div></div>`,
  }),
  async (client) => ({ kind: "post-form", terms: (await open(client, owner)).bounty }),
);

const ready = read(owner);
for (const [name, blankValidator, qualified] of [
  ["qualified blank amount is rejected before dispatch", fixture.stockBlankValidator, true],
  ["unqualified blank amount has no specific reason", undefined, false],
]) {
  await check(name, owner, read(owner, { blankValidator }), async (client) => {
    const form = await open(client, owner);
    const result = await client.editSpecialThread(form, { rewardprice: "" });
    const reason = app("result_reward_refused").reason;
    assert.deepEqual(result, {
      kind: "invalid-input",
      ...(qualified && { reason }),
    });
    return {
      ...result,
      ...(qualified && {
        appParity: { expectedReason: reason, source: "native-form-validation" },
      }),
    };
  });
}
const refresh = (override = {}) =>
  read(owner, { token: "fresh-hash", ...override });
const accepted = { status: 301, location: redirect(owner) };
const next = (price, have) => read(owner, { price, have }, { amount: price });
async function submission(name, amount, exchange, outcome, appGap, terms) {
  await check(name, owner, [...(terms ? read(owner, terms) : ready), ...exchange], async (client) => {
    const form = await open(client, owner, terms);
    const edit = { rewardprice: amount };
    assert.deepEqual(await client.editSpecialThread({ ...form }, edit), {
      kind: "invalid-input",
    });
    const pending = client.editSpecialThread(form, edit);
    assert.deepEqual(await client.editSpecialThread(form, edit), {
      kind: "invalid-input",
    });
    const result = await pending;
    const { bounty, ...summary } = result;
    assert.deepEqual(summary, outcome);
    if (result.kind === "edited") {
      assert.deepEqual(bounty, {
        ...form.bounty,
        price: amount,
        have: null,
        rewardprice: { type: "text", value: String(amount) },
      });
      assert.equal(Object.hasOwn(result, "debit"), false);
    }
    if (appGap) assert.notEqual(result.reason, appGap);
    return {
      ...summary,
      ...(bounty && { bounty }),
      ledgerEvidence: "unknown",
      ...(appGap && { appParity: { expectedReason: appGap, outcome: "open" } }),
    };
  });
}
const { threadId, postId } = owner.target;
await submission(
  "approved increase with independent readback and no balance evidence",
  5,
  [...refresh(), post(5, accepted), ...next(5, null)],
  {
    kind: "edited",
    post: {
      threadId,
      postId,
      url: `${origin}/forum.php?mod=redirect&goto=findpost&ptid=${threadId}&pid=${postId}`,
    },
  },
);
await submission(
  "decrease returns the pinned refusal",
  2,
  [...refresh(), post(2, { body: notice("reward_credits_fall") })],
  { kind: "refused", reason: app("result_reward_fall").reason },
);
await submission(
  "stock nonpositive edit is distinct from the pinned empty amount refusal",
  0,
  [...refresh(), post(0, { body: notice("reward_credits_invalid") })],
  { kind: "refused", reason: "reward_credits_invalid" },
  app("result_reward_refused").reason,
);
await submission(
  "ordinary post rejection after the bounty hook leaves debit uncertain",
  5,
  [...refresh(), post(5, {
    body: '<div id="messagetext" class="alert_error"><p>Sorry, you have not entered a title or content</p></div>',
  })],
  { kind: "uncertain" },
);
await submission(
  "lost response prevents another submission",
  5,
  [...refresh(), post(5, { lost: true })],
  { kind: "uncertain" },
);
await submission(
  "credit terms changed before dispatch",
  5,
  refresh({ tax: 0.3 }),
  { kind: "conflict" },
);
await submission(
  "matching acknowledgement alone cannot establish an edit",
  5,
  [...refresh(), post(5, accepted), ...next(3, 835)],
  { kind: "uncertain" },
);
await submission(
  "mismatched redirect cannot establish an edit",
  5,
  [
    ...refresh(),
    post(5, {
      status: 301,
      location: accepted.location.replace(`#pid${postId}`, "#pid9"),
    }),
  ],
  { kind: "uncertain" },
);

const between = (max) => errorNotice(fixture.nativeNotices.reward_credits_between
  .replace("{minrewardprice}", "1").replace("{maxrewardprice}", String(max)));
await submission(
  "exact range refusal agrees with returned bounds",
  10,
  [...refresh({ max: 9 }), post(10, { body: between(9) })],
  { kind: "refused", reason: "reward_credits_between" },
  undefined, { max: 9 },
);
await submission(
  "range refusal with different bounds stays uncertain",
  10,
  [...refresh({ max: 9 }), post(10, { body: between(8) })],
  { kind: "uncertain" },
  undefined, { max: 9 },
);
await submission(
  "range wording for an in-range amount stays uncertain",
  5,
  [...refresh({ max: 9 }), post(5, { body: between(9) })],
  { kind: "uncertain" },
  undefined, { max: 9 },
);
await submission(
  "exact shortage refusal for an in-range increase",
  5,
  [...refresh({ have: 0 }), post(5, { body: notice("reward_credits_shortage") })],
  { kind: "refused", reason: "reward_credits_shortage" },
  undefined, { have: 0 },
);
await submission(
  "shortage wording outside a native error stays uncertain",
  5,
  [...refresh(), post(5, { body: notice("reward_credits_shortage").replace("alert_error", "alert_info") })],
  { kind: "uncertain" },
);
await submission(
  "duplicate post IDs make the redirect ambiguous",
  5,
  [...refresh(), post(5, {
    status: 301,
    location: `thread-${threadId}-1-1.html?pid=${postId}&pid=9#pid${postId}`,
  })],
  { kind: "uncertain" },
);

console.log(JSON.stringify(cases));
