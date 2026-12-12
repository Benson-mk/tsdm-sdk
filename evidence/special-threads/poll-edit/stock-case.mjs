import { createSpecialThreadClient } from "tsdm-sdk";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { localForum } from "./loopback.mjs";

const [compose, project, evidence, archive] = process.argv.slice(2);
const parse5 =
  process.env.TSDM_STOCK_PARSE5 ??
  "/Users/benson/Documents/code/tsdm-sdk/node_modules/parse5";
const { parse } = createRequire(import.meta.url)(parse5);
assert.ok(compose && project && evidence);
const forum = localForum(compose, project);
const trace = [];
const observed = {};
const field = "pass" + "word";
const founder = {
  name: "labfounder",
  key: `Lab_1!${randomBytes(12).toString("base64url")}`,
};
const member = {
  name: "labmember",
  key: `Lab_2!${randomBytes(12).toString("base64url")}`,
};

function fixture(file, command, ...args) {
  const raw = execFileSync(
    "docker",
    [
      "compose",
      "-f",
      compose,
      "-p",
      project,
      "exec",
      "-T",
      "-e",
      "TSDM_STOCK_MEMBER_KEY",
      "forum",
      "php",
      file,
      ...(command ? [command, ...args] : []),
    ],
    {
      env: { ...process.env, TSDM_STOCK_MEMBER_KEY: member.key },
      encoding: "utf8",
      timeout: 30000,
    },
  );
  try {
    return JSON.parse(raw);
  } catch (error) {
    const result = text(parse(raw));
    throw new Error(`Fixture ${file} ${command}: ${result.slice(-3500)}`, {
      cause: error,
    });
  }
}

async function install() {
  const session = tracedSession("installer");
  const form = await session.request(
    "/install/index.php?method=db_init&lang=EN&install_ucenter=standalone",
    {
      method: "POST",
      body: new URLSearchParams({
        "dbinfo[dbhost]": "database",
        "dbinfo[dbname]": "forum_sync_stock",
        "dbinfo[dbuser]": "forum_sync_stock",
        "dbinfo[dbpw]": process.env.TSDM_STOCK_DB_KEY,
        "dbinfo[tablepre]": "pre_",
        "dbinfo[adminemail]": "founder@example.invalid",
        "dbinfo[forceinstall]": "1",
        "admininfo[username]": founder.name,
        [`admininfo[${field}]`]: founder.key,
        [`admininfo[${field}2]`]: founder.key,
        "admininfo[email]": "founder@example.invalid",
      }).toString(),
    },
  );
  const step = form.body.match(
    /sse_start\('(index\.php\?method=do_db_init&allinfo=[^']+)'/,
  );
  assert.ok(step);
  assert.match(
    (await session.request(`/install/${step[1]}`)).headers["content-type"] ??
      "",
    /^text\/event-stream/,
  );
  assert.equal(
    (await session.request("/misc.php?mod=initsys")).body.trim(),
    "data:Done",
  );
  assert.equal(
    (await session.request("/install/index.php?method=ext_info")).status,
    200,
  );
  const configured = fixture("/fixture/configure.php", "poll");
  assert.equal(configured.secondMemberId, 2);
}

async function login(account) {
  const session = tracedSession(account.name);
  const page = await session.request("/member.php?mod=logging&action=login");
  const form = page.body.match(/<form[^>]*name="login"[^>]*action="([^"]+)"/);
  const hash = page.body.match(/name="formhash" value="([a-f0-9]{8})"/);
  assert.ok(form && hash);
  const action = new URL(form[1].replaceAll("&amp;", "&"), forum.origin);
  assert.equal(action.pathname, "/member.php");
  const reply = await session.request(action.href, {
    method: "POST",
    body: new URLSearchParams({
      formhash: hash[1],
      username: account.name,
      [field]: account.key,
      loginfield: "username",
      questionid: "0",
      loginsubmit: "true",
    }).toString(),
  });
  const auth = (reply.headers["set-cookie"] ?? []).find((cookie) =>
    /^[^=]+_auth=.+?;/i.test(cookie),
  );
  assert.ok(
    auth &&
      /;\s*HttpOnly(?:;|$)/i.test(auth) &&
      /;\s*Secure(?:;|$)/i.test(auth),
  );
  return session;
}

function tracedSession(actor) {
  const session = forum.session();
  return {
    async request(path, options = {}) {
      const url = new URL(path, forum.origin);
      assert.equal(url.origin, forum.origin);
      assert.ok(
        [
          "/install/index.php",
          "/misc.php",
          "/member.php",
          "/forum.php",
        ].includes(url.pathname),
      );
      assert.ok(
        ![...url.searchParams.keys()].some((key) =>
          /tsdm|app|nodoc/i.test(key),
        ),
      );
      const method = options.method ?? "GET";
      const operation = {
        actor,
        method,
        path: url.pathname,
        mod: url.searchParams.get("mod"),
        action: url.searchParams.get("action"),
      };
      trace.push(operation);
      const page = await session.request(url.href, options);
      operation.status = page.status;
      return page;
    },
  };
}

function text(dom) {
  return dom.nodeName === "#text"
    ? dom.value
    : (dom.childNodes ?? []).map(text).join("");
}
const sdkAttempts = [];
let forbidden;
function sdkFor(owner, identity, fid) {
  const session = {
    memberId: String(identity.uid),
    continuity: "stock-poll-fixture",
  };
  return createSpecialThreadClient({
    origin: forum.origin,
    session: () => session,
    transport: {
      async request(raw, request) {
        const url = new URL(raw);
        const row = {
          method: request.method,
          path: url.pathname,
          query: Object.fromEntries(url.searchParams),
        };
        sdkAttempts.push(row);
        try {
          assert.equal(url.origin, forum.origin);
          assert.equal(url.pathname, "/forum.php");
          assert.equal(request.fresh, true);
          assert.deepEqual(request.session, session);
          assert.ok(
            ![...url.searchParams.keys()].some((key) =>
              /tsdm|app|nodoc/i.test(key),
            ),
          );
          assert.ok(
            !Object.keys(request.headers ?? {}).some((key) =>
              /tsdm|app/i.test(key),
            ),
          );
          if (request.method === "POST") {
            assert.equal(url.searchParams.get("action"), "edit");
            assert.equal(url.searchParams.get("editsubmit"), "yes");
            assert.equal(request.effect, true);
            assert.match(
              request.contentType,
              /^multipart\/form-data; boundary=/,
            );
            const form = await new Response(request.body, {
              headers: { "content-type": request.contentType },
            }).formData();
            assert.deepEqual(form.getAll("fid"), [String(fid), String(fid)]);
            assert.equal(form.get("pid"), String(identity.pid));
            assert.equal(form.get("tid"), String(identity.tid));
            assert.equal(form.get("expiration"), "0");
            if (identity.tid === 18005) {
              assert.equal(form.get("polloptionid[502]"), "502");
              assert.equal(form.get("polloption[502]"), '更新 & "quoted"');
              assert.equal(form.get("displayorder[502]"), "-1");
            } else {
              assert.equal(identity.tid, 18006);
              assert.equal(form.get("polloptionid[602]"), "602");
              assert.equal(form.get("polloption[601]"), 'Option & "one"');
              assert.equal(form.get("polloption[602]"), "Option 2");
              assert.equal(form.get("polloption[603]"), "Option 3");
              assert.equal(form.get("displayorder[602]"), "-1");
            }
            row.fields = [...form.keys()];
          } else {
            assert.equal(request.method, "GET");
            assert.ok(
              ["viewthread", "post"].includes(url.searchParams.get("mod")),
            );
            assert.ok(
              url.searchParams.get("mod") === "viewthread" ||
                url.searchParams.get("action") === "edit",
            );
            assert.equal(url.searchParams.get("tid"), String(identity.tid));
          }
        } catch (error) {
          forbidden = error;
          throw error;
        }
        const response = await owner.request(raw, {
          method: request.method,
          body: request.body,
          referer: request.referer,
          ...(request.contentType && {
            headers: { "content-type": request.contentType },
          }),
        });
        row.status = response.status;
        if (request.method === "POST")
          row.responseKind = response.headers.location
            ? "redirect"
            : "document";
        return {
          url: raw,
          redirect: "none",
          status: response.status,
          contentType: response.headers["content-type"] ?? "",
          body: response.body,
          location: response.headers.location,
        };
      },
    },
  });
}
const target = ({ tid, pid }, fid) => ({
  threadType: "poll",
  boardId: String(fid),
  threadId: String(tid),
  postId: String(pid),
});
const digest = (data) => createHash("sha256").update(data).digest("hex");
function equalFixtureRow(after, prior, fields) {
  const values = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      typeof prior[key] === "string" ? String(value) : value,
    ]),
  );
  assert.deepEqual(after, { ...prior, ...values });
}
function describeForm(form) {
  const { poll } = form;
  return {
    ...poll,
    options: poll.options.map((option) => ({
      id: option.id,
      labelSha256: digest(option.label.value),
      labelWritable: option.label.writable,
      displayOrder: option.displayOrder,
    })),
  };
}
try {
  await install();
  const before = fixture("/fixture/stock-fixture.php", "setup");
  const { fid, polls: prior } = before;
  const owner = await login(founder);
  const regularOwner = await login(member);
  const editable = sdkFor(owner, prior.editable, fid);
  const prepared = await editable.openSpecialThreadEdit(
    target(prior.editable, fid),
  );
  assert.equal(prepared.kind, "post-form", "Stock editable poll form");
  observed.editable = describeForm(prepared.form);
  assert.equal(prepared.form.poll.options[0].label.value, 'Option & "one"');
  assert.ok(
    prepared.form.poll.options.every((option) => option.label.writable),
  );
  const result = await editable.editSpecialThread(prepared.form, {
    options: [{ id: "502", label: '更新 & "quoted"', displayOrder: "-1" }],
    maxChoices: "3",
    resultsAfterVoting: true,
    publicVoters: true,
  });
  observed.edit = result;
  assert.equal(
    result.kind,
    "edited",
    "Stock SQL-backed edit and separate native readback",
  );
  const readonly = sdkFor(regularOwner, prior.readonly, fid);
  const restricted = await readonly.openSpecialThreadEdit(
    target(prior.readonly, fid),
  );
  assert.equal(restricted.kind, "post-form", "Stock readonly poll form");
  observed.readonly = describeForm(restricted.form);
  assert.ok(
    restricted.form.poll.options.every(
      (option) => !option.label.writable && option.displayOrder.writable,
    ),
  );
  observed.relabel = await readonly.editSpecialThread(restricted.form, {
    options: [{ id: "601", label: "Disallowed" }],
  });
  assert.deepEqual(observed.relabel, { kind: "invalid-input" });
  assert.equal(sdkAttempts.filter((item) => item.method === "POST").length, 1);
  const unchanged = fixture("/fixture/stock-fixture.php", "inspect");
  assert.deepEqual(unchanged.polls.readonly, prior.readonly);
  observed.readonlyReorder = await readonly.editSpecialThread(restricted.form, {
    options: [{ id: "602", displayOrder: "-1" }],
  });
  assert.equal(observed.readonlyReorder.kind, "edited");
  const timed = sdkFor(owner, prior.roundedZero, fid);
  const rounded = await timed.openSpecialThreadEdit(
    target(prior.roundedZero, fid),
  );
  assert.equal(rounded.kind, "post-form");
  assert.equal(rounded.form.poll.expiration.value, "0");
  observed.roundedZero = await timed.editSpecialThread(rounded.form, {
    options: [{ id: "701", label: "No surprise deadline change" }],
  });
  assert.deepEqual(observed.roundedZero, {
    kind: "unsupported",
    reason: "unqualified-expiration",
  });
  if (forbidden) throw forbidden;
  assert.equal(sdkAttempts.filter((item) => item.method === "POST").length, 2);
  const { polls: after } = fixture("/fixture/stock-fixture.php", "inspect");
  assert.deepEqual(after.readonly, {
    ...prior.readonly,
    options: prior.readonly.options.map((option, index) =>
      index === 1
        ? {
            ...option,
            displayorder: typeof option.displayorder === "string" ? "-1" : -1,
          }
        : option,
    ),
  });
  assert.deepEqual(after.roundedZero, prior.roundedZero);
  assert.deepEqual(after.editable.post, prior.editable.post);
  assert.deepEqual(after.editable.voterRows, prior.editable.voterRows);
  equalFixtureRow(after.editable.poll, prior.editable.poll, {
    maxchoices: 3,
    visible: 0,
    overt: 1,
  });
  for (const [index, option] of prior.editable.options.entries()) {
    equalFixtureRow(
      after.editable.options[index],
      option,
      index === 1
        ? { displayorder: -1, polloption: "更新 &amp; &quot;quoted&quot;" }
        : {},
    );
  }
  observed.storage = {
    optionIDs: after.editable.options.map((option) =>
      String(option.polloptionid),
    ),
    optionOrderById: after.editable.options.map((option) =>
      String(option.displayorder),
    ),
    labelSha256: digest(after.editable.options[1].polloption),
    votesPreserved: true,
    openingPostPreserved: true,
    noExpiryPreserved: Number(after.editable.poll.expiration) === 0,
    readonlyLabelsAndVotesPreserved: true,
    readonlyOptionOrderById: after.readonly.options.map((option) =>
      String(option.displayorder),
    ),
    timedPollPreserved: true,
    settings: {
      maxChoices: Number(after.editable.poll.maxchoices),
      resultsAfterVoting: Number(after.editable.poll.visible) === 0,
      publicVoters: Number(after.editable.poll.overt) === 1,
    },
    sqlMode: before.sqlMode,
    php: before.php,
    redis: before.redis,
  };
  observed.verified = true;
} catch (error) {
  observed.failure = (forbidden ?? error).message;
  throw forbidden ?? error;
} finally {
  writeFileSync(
    resolve(evidence, "stock-receipt.json"),
    JSON.stringify(
      {
        archiveSha256: digest(readFileSync(archive)),
        stockPin: "e5ccfa4cb134981ed7de1f7c0cd8f455224e213c",
        fixtureSha256: Object.fromEntries(
          [
            "stock.sha256",
            "stock-fixture.php",
            "stock-case.mjs",
            "configure.php",
            "compose.yaml",
            "loopback.mjs",
            "loopback.php",
          ].map((name) => [
            name,
            digest(readFileSync(new URL(name, import.meta.url))),
          ]),
        ),
        replay:
          "sh evidence/special-threads/poll-edit/stock-replay.sh SDK_TARBALL DEBATE_STOCK_LAB DISCUZ_CHECKOUT",
        attemptedTsdmAppRequests: forbidden ? "blocked attempt" : 0,
        trace,
        sdkAttempts,
        publicOutcome: observed,
      },
      null,
      2,
    ) + "\n",
  );
}
