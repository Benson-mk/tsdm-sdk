import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createAccountClient } from "tsdm-sdk";
import { changeSetting, inspect, signIn, signOut } from "./account-example.js";

const pins = JSON.parse(
  readFileSync(new URL("account-pins.json", import.meta.url)),
);
function fixture(path) {
  const bytes = readFileSync(join(process.argv[2], path));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    pins.sha256[path],
    path,
  );
  return bytes.toString("utf8");
}
const origin = "https://forum.test";
const statusPath = "/plugin.php?id=tsdmapp%3Aapi&action=status";
const registrationPath = "/member.php?mod=register";
const statusFixture = fixture("tsdmapp/v4/status_v400.json");
const observations = [];
const requestCounts = { readGET: 0, logoutGET: 0, POST: 0 };
const registrationRequests = [];
const continuationRequests = [];
function record(operation, expected, observed) {
  assert.deepEqual(observed, expected, operation);
  observations.push({ operation, expected, observed });
}
function scenario(steps) {
  let epoch = 0;
  let continuity = "fixture-session";
  const rotate = () => {
    continuity = `replacement-session-${++epoch}`;
  };
  let sent = 0;
  const client = createAccountClient({
    origin,
    session: () => continuity,
    transport: {
      async request(url, options) {
        if (steps[0]?.path === registrationPath)
          registrationRequests.push({ url, method: options.method });
        if (steps.some((step) => step.registrationContinuation))
          continuationRequests.push({ url, method: options.method });
        const step = steps[sent++];
        if (!step) throw new Error("Unexpected request");
        // Keep assertion failures out of the transport error channel.
        try {
          assert.equal(url, origin + step.path);
          assert.equal(options.session, continuity);
          assert.equal(options.fresh, true);
          assert.equal(options.method, step.method ?? "GET");
          assert.equal(options.effect, step.effect ?? false);
          assert.deepEqual(options.headers, step.headers);
          assert.deepEqual(
            options.body === undefined
              ? undefined
              : Object.fromEntries(new URLSearchParams(options.body)),
            step.fields,
          );
        } catch (error) {
          failures.push(error);
        }
        if (step.rotate) rotate();
        if (step.lost) throw new Error("Synthetic lost response");
        return {
          url,
          status: step.status ?? 200,
          body: step.body,
          contentType: step.contentType ?? "",
          redirect: step.redirect ?? "none",
          headers: step.responseHeaders,
        };
      },
    },
  });
  const failures = [];
  return {
    client,
    rotate,
    done() {
      assert.equal(failures.length, 0, "transport contract assertion failed");
      assert.equal(sent, steps.length, "request count");
      for (const step of steps)
        requestCounts[
          step.method === "POST"
            ? "POST"
            : step.effect
              ? "logoutGET"
              : "readGET"
        ]++;
    },
  };
}
{
  const { client, done } = scenario([
    { path: statusPath, body: statusFixture },
    {
      path: statusPath,
      body: JSON.stringify({ ok: 1, uid: 0, api: 1, version: "3.9.0", v4: 0 }),
    },
    { path: statusPath, body: '{"ok":0,"error":"busy"}' },
  ]);
  const status = await client.readStatus();
  assert.equal(status.kind, "status");
  record(
    "member status and feature switches",
    {
      identity: { kind: "member", id: "31" },
      version: "4.0.0",
      v4: true,
      admin: false,
      paging: true,
      statusAction: true,
      magicForm: true,
    },
    {
      identity: status.identity,
      version: status.version,
      v4: status.switches.v4,
      admin: status.switches.admin,
      paging: status.switches.notify_paging,
      statusAction: status.lists.actions.includes("status"),
      magicForm: status.lists.forms.includes("magicuse"),
    },
  );
  const guest = await client.readStatus();
  record(
    "guest status with disabled v4",
    [{ kind: "guest" }, false],
    [guest.identity, guest.switches.v4],
  );
  record("busy status", "rate-limited", (await client.readStatus()).kind);
  done();
}
const loginPath =
  "/member.php?mod=logging&action=login&infloat=yes&handlekey=login&inajax=1&ajaxtarget=fwin_content_login";
// Keep captured form tokens and the deployment out of the controlled host.
const loginForm = fixture("login_form.xml")
  .replaceAll("LOr87", "FixtureLogin")
  .replaceAll(
    /name="formhash" value="[^"]+"/g,
    'name="formhash" value="fictionalHash"',
  )
  .replaceAll(/https:\/\/www\.tsdm39\.com/g, origin);
const challenged = loginForm.replace(
  'name="formhash"',
  'name="seccodehash" value="FixtureImage"><input type="hidden" name="formhash"',
);
const loginSubmit =
  "/member.php?mod=logging&action=login&loginsubmit=yes&handlekey=login&inajax=1&loginhash=FixtureLogin";
const credentials = {
  loginField: "username",
  identifier: "fictional-member",
  password: "fake-password",
  verificationCode: "fake-code",
  question: { id: "2", answer: "fake-answer" },
};
const fields = {
  formhash: "fictionalHash",
  referer: origin + "/",
  loginfield: "username",
  username: "fictional-member",
  password: "fake-password",
  questionid: "2",
  answer: "fake-answer",
  cookietime: "0",
  loginsubmit: "true",
  seccodehash: "FixtureImage",
  seccodemodid: "member::logging",
  seccodeverify: "fake-code",
};
const ajax = (body) => `<?xml version="1.0"?><root><![CDATA[${body}]]></root>`;
{
  const { client, done } = scenario([
    { path: loginPath, body: challenged },
    {
      path: loginSubmit,
      method: "POST",
      effect: true,
      fields,
      body: ajax(
        "<script>succeedhandle_login('/', 'Welcome', {'username':'fictional-member','usergroup':'member','uid':'31'});</script>",
      ),
    },
  ]);
  const form = await client.openLoginForm();
  assert.equal(form.kind, "login-form");
  record(
    "registration and lost-password browser destinations",
    [
      origin + "/member.php?mod=register",
      origin + "/member.php?mod=lostpasswd",
    ],
    [form.registration, form.lostPassword],
  );
  const image = client.loginVerificationImage(form);
  assert.equal(image.kind, "verification-image");
  const destination = new URL(image.destination);
  assert.match(destination.searchParams.get("update"), /^\d+$/);
  destination.searchParams.delete("update");
  assert.equal(destination.searchParams.get("idhash"), "FixtureImage");
  assert.equal(image.session, "fixture-session");
  record(
    "verification image handed to host using the form jar",
    [origin + "/misc.php", "seccode", true],
    [
      destination.origin + destination.pathname,
      destination.searchParams.get("mod"),
      form.needsVerificationImage,
    ],
  );
  record(
    "missing challenge answer prevents dispatch",
    "invalid",
    (
      await client.submitLogin(form, {
        ...credentials,
        verificationCode: undefined,
      })
    ).kind,
  );
  record(
    "deliberate login returns the served account",
    {
      kind: "signed-in",
      identity: { kind: "member", id: "31", name: "fictional-member" },
    },
    await client.submitLogin(form, credentials),
  );
  record(
    "login form consumed",
    "invalid",
    (await client.submitLogin(form, credentials)).kind,
  );
  done();
}
{
  const { client, done } = scenario([
    { path: loginPath, body: loginForm },
    { path: loginPath, body: loginForm },
    {
      path: loginSubmit,
      method: "POST",
      effect: true,
      fields: {
        ...Object.fromEntries(
          Object.entries(fields).filter(([key]) => !key.startsWith("seccode")),
        ),
        questionid: "0",
        answer: "",
      },
      body: ajax(
        "<script>errorhandle_login('抱歉，您输入的密码有误', {});</script>",
      ),
    },
  ]);
  const old = await client.openLoginForm();
  const fresh = await client.openLoginForm();
  record(
    "superseded login form",
    "invalid",
    (await client.submitLogin(old, credentials)).kind,
  );
  record(
    "login without an image",
    "no-image",
    client.loginVerificationImage(fresh).kind,
  );
  record(
    "explicit login refusal",
    "refused",
    (
      await client.submitLogin(fresh, {
        loginField: "username",
        identifier: "fictional-member",
        password: "fake-password",
      })
    ).kind,
  );
  done();
}
const settingsPath = "/home.php?mod=spacecp";
const guestStatus = '{"ok":1,"uid":"0","api":1,"version":"4.0.0"}';
const sessionHash = JSON.parse(statusFixture).formhash;
const logoutPath = `/member.php?mod=logging&action=logout&formhash=${sessionHash}`;
{
  const native = { representation: "native" };
  const link = logoutPath.replaceAll("&", "&amp;");
  const settings = (href) => `<head><script>var discuz_uid = '31';</script></head><body><div id="um"><strong><a href="/home.php?mod=space&amp;uid=31">Fixture viewer</a></strong><a href="${href}">Logout</a></div></body>`;
  const { client, done } = scenario([
    { path: settingsPath, body: settings(link) },
    { path: logoutPath, effect: true, body: "<p>You have logged out</p>" },
    { path: settingsPath, body: '<form id="lsform"></form>' },
    { path: settingsPath, body: settings(`https://other.example${link}`) },
    { path: settingsPath, body: settings(`${link}&amp;extra=1`) },
  ]);
  record("native logout uses the served action and confirms guest identity", "signed-out", (await client.logout("31", native)).kind);
  record("native logout rejects an off-origin action", "invalid", (await client.logout("31", native)).kind);
  record("native logout rejects an altered action", "invalid", (await client.logout("31", native)).kind);
  done();
}
{
  const { client, done } = scenario([
    { path: statusPath, body: statusFixture },
    { path: statusPath, body: statusFixture },
    { path: logoutPath, effect: true, body: "<p>已退出</p>" },
    { path: statusPath, body: guestStatus },
    { path: statusPath, body: guestStatus },
  ]);
  record(
    "fresh session identity",
    { kind: "member", id: "31" },
    await client.readIdentity(),
  );
  record(
    "logout verified by returned guest identity",
    "signed-out",
    (await client.logout("31")).kind,
  );
  record(
    "already signed out, zero logout dispatches",
    "already-guest",
    (await client.logout("31")).kind,
  );
  done();
}
{
  const { client, done } = scenario([
    { path: statusPath, body: statusFixture },
    { path: statusPath, body: statusFixture },
    { path: logoutPath, effect: true, body: "<p>已退出</p>" },
    { path: statusPath, body: statusFixture },
    { path: statusPath, body: statusFixture },
    { path: logoutPath, effect: true, lost: true },
  ]);
  record(
    "wrong account cannot be logged out",
    "session-changed",
    (await client.logout("42")).kind,
  );
  record(
    "logout message with unchanged identity",
    "unverified",
    (await client.logout("31")).kind,
  );
  record("lost logout response", "uncertain", (await client.logout("31")).kind);
  done();
}
{
  const { client, done } = scenario([
    { path: statusPath, body: '{"ok":0,"error":"off"}' },
    {
      path: settingsPath,
      body: '<form id="lsform" action="member.php?mod=logging&action=login"></form>',
    },
  ]);
  record(
    "native identity fallback when status unavailable",
    { kind: "guest" },
    await client.readIdentity(),
  );
  done();
}
const accountFixture = (name, method = "chgpassword") =>
  fixture(`account/${name}`).replaceAll("chgpassword", method);
const centerPath = "/home.php?mod=spacecp&ac=account";
const methodPath = (method) => `${centerPath}&op=verify&method=${method}`;
const openPath = (method) =>
  `${methodPath(method)}&formhash=f1f2f3f4&inajax=1&infloat=yes&handlekey=security_verify`;
const formFixture = {
  chgpassword: "password",
  chgemail: "email",
  chgquestion: "question",
};
const fixtureAction = (name, method) =>
  "/" +
  /<form[^>]*action="([^"]+)"/
    .exec(accountFixture(name, method))[1]
    .replaceAll("&amp;", "&") +
  "&inajax=1";
const signedPath = (method) =>
  `${methodPath(method)}&formhash=f1f2f3f4&idstring=AbCd12&sign=0123456789abcdef&inajax=1`;
const openChange = (
  method,
  body = accountFixture("verify_password_x5.xml", method),
) => [
  { path: centerPath, body: accountFixture("account_center_x5.html") },
  { path: openPath(method), body },
];
const hidden = { formhash: "f1f2f3f4", referer: origin + "/./" };
function verifyStep(method, response) {
  return {
    path: fixtureAction("verify_password_x5.xml", method),
    method: "POST",
    effect: true,
    fields: { ...hidden, security_submit: "true", password: "fake-current" },
    ...response,
  };
}
function signedStep(method) {
  return {
    path: signedPath(method),
    body: accountFixture(`form_${formFixture[method]}_x5.xml`, method),
  };
}
function changeStep(method, values, response) {
  return {
    path:
      fixtureAction(`form_${formFixture[method]}_x5.xml`, method) +
      "&tsdmapp=json",
    method: "POST",
    effect: true,
    fields: { ...hidden, submit: "true", ...values },
    ...response,
  };
}
const passwordValues = { newpassword: "fake-next", renewpassword: "fake-next" };
const nativeAccountChange = { representation: "native" };
for (const [change, method, values, receipt, outcome] of [
  ["password", "chgpassword", passwordValues, ajax("修改成功<script>location.reload()</script>"), "changed"],
  ["email", "chgemail", { email: "fictional-invalid-address" }, accountFixture("result_email_invalid_x5.xml"), "refused"],
  ["security-question", "chgquestion", { questionidnew: "2", answernew: "fixture-answer" }, accountFixture("result_question_done_x5.xml"), "changed"],
  ["security-question", "chgquestion", { questionidnew: "2", answernew: "fixture-answer" }, accountFixture("result_password_done_v13.json"), "unverified"],
]) {
  const { client, done } = scenario([
    ...openChange(method),
    verifyStep(method, { body: accountFixture("verify_ok_x5.xml", method) }),
    { ...signedStep(method), effect: true },
    {
      ...changeStep(method, values, { body: receipt }),
      path: fixtureAction(`form_${formFixture[method]}_x5.xml`, method),
    },
  ]);
  const verification = await client.openAccountChange("31", change, nativeAccountChange);
  assert.equal(verification.kind, "verify-password");
  const form = await client.verifyAccountChange(verification, "fake-current");
  assert.equal(form.kind, "account-change-form");
  record(`native ${change} exact verification and submission: ${outcome}`,
    outcome, (await client.submitAccountChange(form, values)).kind);
  assert.equal((await client.submitAccountChange(form, values)).kind, "invalid");
  done();
}
{
  const method = "chgpassword";
  const { client, done } = scenario([
    ...openChange(method),
    verifyStep(method, {
      body: accountFixture("verify_ok_x5.xml", method).replace(
        "idstring=AbCd12",
        "tsdmapp=json&idstring=AbCd12",
      ),
    }),
  ]);
  const verification = await client.openAccountChange("31", "password", nativeAccountChange);
  record("native account verification stops at an App projection continuation", "uncertain",
    (await client.verifyAccountChange(verification, "fake-current")).kind);
  done();
}
{
  const method = "chgpassword";
  const { client, done } = scenario([
    ...openChange(method, accountFixture("choose_password_x5.xml")),
    {
      path: `${methodPath(method)}&verify=password&formhash=f1f2f3f4&inajax=1`,
      body: accountFixture("verify_password_x5.xml"),
    },
    verifyStep(method, { body: accountFixture("verify_ok_x5.xml") }),
    signedStep(method),
    changeStep(method, passwordValues, {
      body: accountFixture("result_password_done_v13.json"),
    }),
  ]);
  const check = await client.openAccountChange("31", "password");
  record(
    "open password verification form via choice GETs",
    "verify-password",
    check.kind,
  );
  const form = await client.verifyAccountChange(check, "fake-current");
  record(
    "verify current password and load its signed form",
    ["account-change-form", ["newpassword", "renewpassword"], true],
    [
      form.kind,
      form.fields.map(({ name }) => name),
      form.fields.every(({ obscure }) => obscure),
    ],
  );
  record(
    "password result key signals forum-reported effect despite ok=0",
    "changed",
    (await client.submitAccountChange(form, passwordValues)).kind,
  );
  record(
    "signed password form consumed",
    "invalid",
    (await client.submitAccountChange(form, passwordValues)).kind,
  );
  done();
}
{
  const method = "chgpassword";
  const { client, done } = scenario([
    ...openChange(method),
    verifyStep(method, { body: accountFixture("verify_wrong_x5.xml") }),
    ...openChange(method),
    verifyStep(method, { lost: true }),
    ...openChange(
      method,
      accountFixture("choose_password_x5.xml").replace(
        "verify=password",
        "verify=email",
      ),
    ),
    ...openChange(method, accountFixture("open_signed_x5.xml")),
    signedStep(method),
    changeStep(method, passwordValues, { lost: true }),
    ...openChange(method, accountFixture("open_signed_x5.xml")),
    signedStep(method),
    changeStep(method, passwordValues, {
      body: '{"type":"result","schema":13,"uid":31,"ok":1,"kind":"redirect"}',
    }),
  ]);
  const wrong = await client.openAccountChange("31", "password");
  record(
    "wrong current password is refused",
    "refused",
    (await client.verifyAccountChange(wrong, "fake-current")).kind,
  );
  const lost = await client.openAccountChange("31", "password");
  record(
    "lost password verification",
    "uncertain",
    (await client.verifyAccountChange(lost, "fake-current")).kind,
  );
  record(
    "lost verification consumes original form",
    "invalid",
    (await client.verifyAccountChange(lost, "fake-current")).kind,
  );
  record(
    "other verification is handed to account center",
    {
      kind: "browser",
      reason: "other-check",
      destination: origin + centerPath,
    },
    await client.openAccountChange("31", "password"),
  );
  const form = await client.openAccountChange("31", "password");
  record(
    "already signed password form from the server",
    "account-change-form",
    form.kind,
  );
  record(
    "lost password change is uncertain",
    "uncertain",
    (await client.submitAccountChange(form, passwordValues)).kind,
  );
  record(
    "lost password change is not replayed",
    "invalid",
    (await client.submitAccountChange(form, passwordValues)).kind,
  );
  const ambiguous = await client.openAccountChange("31", "password");
  record(
    "password effect unverified on bare redirect result",
    "unverified",
    (await client.submitAccountChange(ambiguous, passwordValues)).kind,
  );
  done();
}
for (const [change, method, values, refused, succeeded] of [
  [
    "email",
    "chgemail",
    { email: "fictional@example.invalid" },
    accountFixture("result_email_invalid_v13.json"),
    '{"ok":0,"uid":31,"type":"result","schema":13,"kind":"handle","message_key":"account_change_success","login":0}',
  ],
  [
    "security-question",
    "chgquestion",
    { questionidnew: "2", answernew: "fake-new-answer" },
    ajax("<div class='alert_error'>安全提问答案错误</div>"),
    accountFixture("result_question_done_x5.xml"),
  ],
]) {
  const refusedValues =
    change === "email"
      ? { email: "fictional-invalid-address" }
      : { ...values, answernew: "fake-refused-answer" };
  const steps = [];
  for (const [input, response] of [
    [refusedValues, { body: refused }],
    [values, { body: succeeded }],
    [values, { lost: true }],
    [values, { body: "<script>location.reload()</script>" }],
  ]) {
    steps.push(
      ...openChange(method),
      verifyStep(method, { body: accountFixture("verify_ok_x5.xml", method) }),
      signedStep(method),
      changeStep(method, input, response),
    );
  }
  steps.push(
    ...openChange(
      method,
      accountFixture("choose_password_x5.xml", method).replace(
        "verify=password",
        "verify=email",
      ),
    ),
  );
  const { client, done } = scenario(steps);
  for (const expected of ["refused", "changed", "uncertain", "unverified"]) {
    const check = await client.openAccountChange("31", change);
    assert.equal(check.kind, "verify-password");
    const form = await client.verifyAccountChange(check, "fake-current");
    assert.equal(form.kind, "account-change-form");
    if (expected === "refused") {
      record(
        `${change} verified form fields`,
        Object.keys(values),
        form.fields.map(({ name }) => name),
      );
      if (change === "security-question") {
        const [choice, answer] = form.fields;
        record(
          "question choices, default and hidden answer display",
          [9, "", "0", true],
          [
            choice.choices.length,
            choice.initial,
            choice.choices[1].value,
            answer.obscure,
          ],
        );
        record(
          "unoffered security question cannot dispatch",
          "invalid",
          (
            await client.submitAccountChange(form, {
              ...values,
              questionidnew: "99",
            })
          ).kind,
        );
      }
    }
    record(
      `${change} final submission ${expected}`,
      expected,
      (
        await client.submitAccountChange(
          form,
          expected === "refused" ? refusedValues : values,
        )
      ).kind,
    );
    record(
      `${change} ${expected} consumes the signed form`,
      "invalid",
      (await client.submitAccountChange(form, values)).kind,
    );
  }
  record(
    `${change} other check handoff`,
    {
      kind: "browser",
      reason: "other-check",
      destination: origin + centerPath,
    },
    await client.openAccountChange("31", change),
  );
  done();
}
{
  const method = "chgpassword";
  const { client, done, rotate } = scenario([
    ...openChange(
      method,
      accountFixture("open_signed_x5.xml").replace(
        "home.php?",
        "https://foreign.test/home.php?",
      ),
    ),
    ...openChange(method, accountFixture("open_signed_x5.xml")),
    {
      path: signedPath(method),
      body: accountFixture("form_password_x5.xml").replace(
        'type="password" name="newpassword"',
        'type="text" name="newpassword"',
      ),
    },
    { path: centerPath, body: accountFixture("account_center_x5.html") },
    ...openChange(method, accountFixture("open_signed_x5.xml")),
    signedStep(method),
    ...openChange(method, accountFixture("open_signed_x5.xml")),
    signedStep(method),
    changeStep(method, passwordValues, {
      body: accountFixture("result_password_done_v13.json"),
      rotate: true,
    }),
  ]);
  record(
    "external signed links are rejected before GET",
    "invalid",
    (await client.openAccountChange("31", "password")).kind,
  );
  record(
    "password field must be obscured in the returned form",
    "invalid",
    (await client.openAccountChange("31", "password")).kind,
  );
  record(
    "account center for another member never opens a form",
    "invalid",
    (await client.openAccountChange("42", "password")).kind,
  );
  const stale = await client.openAccountChange("31", "password");
  rotate();
  record(
    "same-UID session replacement invalidates a signed form",
    "session-changed",
    (await client.submitAccountChange(stale, passwordValues)).kind,
  );
  const form = await client.openAccountChange("31", "password");
  record(
    "session replacement during dispatch leaves effect uncertain",
    "uncertain",
    (await client.submitAccountChange(form, passwordValues)).kind,
  );
  done();
}
{
  const mismatchValues = { ...passwordValues, renewpassword: "fake-different" };
  const { client, done } = scenario([
    ...openChange("chgpassword", accountFixture("open_signed_x5.xml")),
    signedStep("chgpassword"),
    changeStep("chgpassword", mismatchValues, {
      body: accountFixture("result_password_mismatch_v13.json"),
    }),
    ...openChange("chgpassword", accountFixture("open_signed_x5.xml")),
    signedStep("chgpassword"),
    changeStep("chgpassword", passwordValues, {
      body: '{"type":"result","schema":13,"uid":31,"ok":0,"kind":"handle","alert":"error"}',
    }),
  ]);
  const mismatch = await client.openAccountChange("31", "password");
  record(
    "server refuses mismatched password",
    "refused",
    (await client.submitAccountChange(mismatch, mismatchValues)).kind,
  );
  const unknown = await client.openAccountChange("31", "password");
  record(
    "empty generic error envelope leaves effect unverified",
    "unverified",
    (await client.submitAccountChange(unknown, passwordValues)).kind,
  );
  done();
}
{
  const { client, done } = scenario([
    {
      path: loginPath,
      body: "<p>Use the browser to complete this verification.</p>",
    },
    { path: loginPath, body: loginForm },
    {
      path: loginSubmit,
      method: "POST",
      effect: true,
      fields: {
        ...Object.fromEntries(
          Object.entries(fields).filter(([key]) => !key.startsWith("seccode")),
        ),
        questionid: "0",
        answer: "",
      },
      lost: true,
    },
  ]);
  record(
    "unrecognized login challenge hands off to login page",
    {
      kind: "browser",
      reason: "login",
      destination: origin + "/member.php?mod=logging&action=login",
    },
    await client.openLoginForm(),
  );
  const form = await client.openLoginForm();
  const input = {
    loginField: "username",
    identifier: "fictional-member",
    password: "fake-password",
  };
  record(
    "lost login may have created a session",
    "uncertain",
    (await client.submitLogin(form, input)).kind,
  );
  record(
    "lost login consumes its original form",
    "invalid",
    (await client.submitLogin(form, input)).kind,
  );
  done();
}
{
  const { client, done } = scenario([
    { path: statusPath, body: '{"ok":0,"error":"off"}' },
    {
      path: settingsPath,
      body: "<head><script>var STYLEID = '2', discuz_uid = '31';</script></head>",
    },
  ]);
  record(
    "native layout without a member header still exposes returned UID",
    { kind: "member", id: "31" },
    await client.readIdentity(),
  );
  done();
}
{
  const settings = `<head><script>var discuz_uid = '31';</script></head><body><div id="um"><strong><a href="/home.php?mod=space&amp;uid=31">Fixture viewer</a></strong><a href="${logoutPath.replaceAll("&", "&amp;")}">Logout</a></div></body>`;
  const { client, done } = scenario([
    { path: statusPath, body: guestStatus },
    { path: loginPath, body: challenged },
    {
      path: loginSubmit,
      method: "POST",
      effect: true,
      fields,
      body: ajax(
        "<script>succeedhandle_login('/', 'Welcome', {'username':'fictional-member','uid':'31'});</script>",
      ),
    },
    { path: settingsPath, body: settings },
    ...openChange("chgpassword"),
    verifyStep("chgpassword", { body: accountFixture("verify_ok_x5.xml") }),
    { ...signedStep("chgpassword"), effect: true },
    {
      ...changeStep("chgpassword", passwordValues, { body: ajax("Modification successful<script>location.reload()</script>") }),
      path: fixtureAction("form_password_x5.xml", "chgpassword"),
    },
    { path: settingsPath, body: settings },
    { path: logoutPath, effect: true, body: "<p>已退出</p>" },
    { path: settingsPath, body: '<form id="lsform"></form>' },
  ]);
  const status = await inspect(client);
  const login = await signIn(client, "31", async (image) => {
    assert.equal(image?.kind, "verification-image");
    return credentials;
  });
  const setting = await changeSetting(
    client,
    "31",
    "password",
    async () => "fake-current",
    async (form) => {
      assert.equal(form.change, "password");
      return passwordValues;
    },
  );
  const logout = await signOut(client, "31");
  record(
    "packaged TypeScript guide from guest through change and logout",
    ["guest", "signed-in", "changed", "signed-out"],
    [status.identity.kind, login.kind, setting.kind, logout.kind],
  );
  done();
}
for (const { operation, loginId, nativeId, challenge, expected } of [
  {
    operation: "guide confirms the member UID using the native settings page",
    loginId: "31",
    nativeId: "31",
    expected: {
      kind: "signed-in",
      identity: { kind: "member", id: "31", name: "fictional-member" },
    },
  },
  {
    operation: "guide preserves a challenge from native identity readback",
    loginId: "31",
    challenge: true,
    expected: {
      kind: "unavailable",
      challenge: {
        stage: "final-identity",
        loginDispatch: "possible",
        diagnostics: {
          requestId: "fictional-ray",
          retryAfter: { kind: "delay", seconds: 7 },
        },
      },
    },
  },
  {
    operation: "guide refuses a different UID from native confirmation",
    loginId: "31",
    nativeId: "32",
    expected: { kind: "unverified" },
  },
  {
    operation: "guide refuses a different UID from the login callback",
    loginId: "32",
    expected: { kind: "wrong-account" },
  },
]) {
  const { client, done } = scenario([
    { path: loginPath, body: challenged },
    {
      path: loginSubmit,
      method: "POST",
      effect: true,
      fields,
      body: ajax(
        `<script>succeedhandle_login('/', 'Welcome', {'username':'fictional-member','uid':'${loginId}'});</script>`,
      ),
    },
    ...(challenge ? [
      {
        path: settingsPath,
        status: 403,
        responseHeaders: {
          "CF-Mitigated": "challenge",
          "CF-Ray": "fictional-ray",
          "Retry-After": "7",
        },
        body: "<title>Just a moment</title>",
      },
    ] : (nativeId === undefined ? [] : [{
      path: settingsPath,
      body: `<head><script>var STYLEID = '2', discuz_uid = '${nativeId}';</script></head>`,
    }])),
  ]);
  record(operation, expected, await signIn(client, "31", async () => credentials));
  done();
}
{
  const { client, done } = scenario([
    {
      path: loginPath,
      body: loginForm.replace("mod=register", "mod=joinforum"),
    },
    {
      path: loginPath,
      body: loginForm.replace(
        'href="member.php?mod=register"',
        'href="https://foreign.test/member.php?mod=register"',
      ),
    },
  ]);
  record(
    "configured registration destination from login form",
    origin + "/member.php?mod=joinforum",
    (await client.openLoginForm()).registration,
  );
  record(
    "foreign registration link uses canonical forum handoff",
    origin + "/member.php?mod=register",
    (await client.openLoginForm()).registration,
  );
  done();
}
{
  const deviceId = "01234567-89ab-4def-8123-456789abcdef";
  const input = { memberId: "31", deviceId };
  const headers = { "X-Tsdmapp-Device": deviceId };
  const revoked = { ok: 0, error: "device_revoked", uid: 31, device: deviceId };
  const answer = (body, extra = {}) => ({
    path: statusPath,
    headers,
    body: JSON.stringify(body),
    ...extra,
  });
  const { client, done } = scenario([
    { path: statusPath, headers, body: statusFixture },
    answer(revoked),
    answer(revoked, { status: 403 }),
    answer({ ...revoked, uid: 32 }),
    answer({ ...revoked, device: "11234567-89ab-4def-8123-456789abcdef" }),
    answer({ ok: 1, uid: 32, api: 1, version: "4.0.0" }),
    answer({ ok: 1, uid: 0, api: 1, version: "4.0.0" }),
    answer({ ok: 0, error: "busy" }, { status: 429 }),
    answer({}, { status: 503 }),
    answer(revoked, { redirect: "followed" }),
    answer(revoked, { rotate: true }),
  ]);
  record(
    "stored-device status verifies the served member",
    { kind: "status", id: "31" },
    await client
      .readStoredDeviceStatus(input)
      .then((result) => ({ kind: result.kind, id: result.identity?.id })),
  );
  for (const code of [200, 403])
    record(
      `stored-device revocation binds the member and device on HTTP ${code}`,
      { kind: "device-revoked", ...input },
      await client.readStoredDeviceStatus(input),
    );
  for (const [label, kind] of [
    ["wrong revoked member", "invalid"],
    ["wrong revoked device", "invalid"],
    ["wrong status member", "invalid"],
    ["guest status", "invalid"],
    ["busy", "rate-limited"],
    ["unavailable", "unavailable"],
    ["redirect", "invalid"],
    ["changed session", "session-changed"],
  ])
    record(
      `stored-device status: ${label}`,
      kind,
      (await client.readStoredDeviceStatus(input)).kind,
    );
  record(
    "invalid stored-device input sends no request",
    { kind: "invalid" },
    await client.readStoredDeviceStatus({ ...input, deviceId: "invalid\r\n" }),
  );
  done();
}
const registrationStart = observations.length;
const registrationEmail = "guest+registration@example.test";
const emailRegistration = `<!doctype html><html><head><script>var discuz_uid = '0';</script></head><body>
<form method="post" name="register" id="registerform" enctype="multipart/form-data" action="member.php?mod=register">
<input type="hidden" name="regsubmit" value="yes">
<input type="hidden" name="formhash" value="GuestForm">
<input type="hidden" name="referer" value="${origin}/./">
<input type="hidden" name="activationauth" value="">
<input type="hidden" name="hash" value="">
<div class="rfm"><label for="GuestEmailField">Email:</label>
<input type="text" id="GuestEmailField" name="GuestEmailField" required>
<input type="hidden" name="handlekey" value="sendregister"></div>
<button id="registerformsubmit" type="submit" name="regsubmit" value="true">Submit</button>
</form></body></html>`;
const registrationAck = (message) => `<?xml version="1.0" encoding="UTF-8"?>
<root><![CDATA[<script type="text/javascript" reload="1">if(typeof succeedhandle_sendregister=='function') {succeedhandle_sendregister('${origin}/./', '${message}', {'bbname':'Fixture Forum'});}setTimeout("hideWindow('sendregister')", 10000);</script>]]></root>`;
const nativeAcceptance = registrationAck("Thank you for registering Fixture Forum,the system has sent you an email with a registration address, hurry to log in to your email to get the registration link for the next step of registration");
const nativeRefusal = `<root><![CDATA[Invalid email address<script type="text/javascript" reload="1">if(typeof errorhandle_sendregister=='function') {errorhandle_sendregister('Invalid email address', {});}</script>]]></root>`;
const registrationOpen = { path: registrationPath, body: emailRegistration };
const registrationPost = {
  path: `${registrationPath}&inajax=1`,
  method: "POST",
  effect: true,
  headers: { Referer: origin + registrationPath },
  fields: {
    regsubmit: "yes",
    formhash: "GuestForm",
    referer: origin + "/./",
    activationauth: "",
    hash: "",
    handlekey: "sendregister",
    GuestEmailField: registrationEmail,
  },
  contentType: "text/xml; charset=UTF-8",
  body: nativeAcceptance,
};
{
  const { client, done } = scenario([registrationOpen, registrationPost]);
  const form = await client.openNativeRegistration();
  record("guest can open the native registration email form", {
    kind: "registration-email-form", label: "Email:",
  }, form);
  record("declined registration email sends no POST", { kind: "not-confirmed" },
    await client.requestNativeRegistrationEmail(form, registrationEmail, false));
  record("malformed registration email sends no POST", { kind: "invalid" },
    await client.requestNativeRegistrationEmail(form, "mail@example.test\r\n", true));
  record("forged registration form sends no POST", { kind: "invalid" },
    await client.requestNativeRegistrationEmail({ ...form }, registrationEmail, true));
  record("approved native email step receives a registration-link acknowledgement", { kind: "registration-email-acknowledged" },
    await client.requestNativeRegistrationEmail(form, registrationEmail, true));
  record("processed registration form cannot be reused", { kind: "invalid" },
    await client.requestNativeRegistrationEmail(form, registrationEmail, true));
  done();
}
for (const [name, body] of [
  ["wrong viewer", emailRegistration.replace("discuz_uid = '0'", "discuz_uid = '31'")],
  ["foreign action", emailRegistration.replace('action="member.php', 'action="https://elsewhere.test/member.php')],
  ["foreign form control", emailRegistration.replace("</body>", '<input name="foreign" form="registerform"></body>')],
  ["unreviewed extra field", emailRegistration.replace("</form>", '<input name="anotherField" required></form>')],
  ["activation continuation", emailRegistration.replace('name="hash" value=""', 'name="hash" value="example-token"')],
  ["disabled email", emailRegistration.replace('name="GuestEmailField" required', 'name="GuestEmailField" required disabled')],
]) {
  const { client, done } = scenario([{ ...registrationOpen, body }]);
  record(`unqualified native registration: ${name}`, "browser", (await client.openNativeRegistration()).kind);
  done();
}
for (const [name, response, outcome] of [
  ["forum refusal", { body: nativeRefusal }, "refused"],
  ["ordinary success from other operation", { body: registrationAck("Profile changed successfully") }, "uncertain"],
  ["wrong callback", { body: nativeAcceptance.replaceAll("succeedhandle_sendregister", "succeedhandle_register") }, "uncertain"],
  ["mail receipt with a foreign destination", { body: nativeAcceptance.replace(origin, "https://elsewhere.test") }, "uncertain"],
  ["lost response", { lost: true }, "uncertain"],
  ["redirected response", { redirect: "followed" }, "uncertain"],
  ["session changed during POST", { rotate: true }, "uncertain"],
  ["Simplified Chinese receipt", { body: registrationAck("感谢您注册 Fixture Forum，系统给您发送了一封带有注册地址的邮件，快去登录邮箱获取注册链接进行下一步注册吧") }, "registration-email-acknowledged"],
]) {
  const { client, done } = scenario([registrationOpen, { ...registrationPost, ...response }]);
  const form = await client.openNativeRegistration();
  record(`native registration email: ${name}`, outcome,
    (await client.requestNativeRegistrationEmail(form, registrationEmail, true)).kind);
  record(`registration handle is consumed after ${name}`, "invalid",
    (await client.requestNativeRegistrationEmail(form, registrationEmail, true)).kind);
  done();
}
{
  const { client, done, rotate } = scenario([registrationOpen]);
  const form = await client.openNativeRegistration();
  rotate();
  record("changed registration continuity prevents sending", "session-changed",
    (await client.requestNativeRegistrationEmail(form, registrationEmail, true)).kind);
  done();
}
const nativeRegistration = {
  cases: observations.length - registrationStart,
  reads: registrationRequests.filter(({ method }) => method === "GET").length,
  submissions: registrationRequests.filter(({ method }) => method === "POST").length,
  appRequests: registrationRequests.filter(({ url }) =>
    ![origin + registrationPath, origin + registrationPost.path].includes(url)).length,
};
assert.equal(nativeRegistration.appRequests, 0);
const continuationStart = observations.length;
const registrationHash = "FxFixture+Email_Link1=";
const continuationPath = `${registrationPath}&hash=FxFixture%2BEmail_Link1%3D&email=${registrationEmail}&mobile=no`;
const continuationHtml = emailRegistration
  .replace('name="hash" value=""', `name="hash" value="${registrationHash}"`)
  .replace(/<div class="rfm">[\s\S]+?<\/div>/, `
<div class="rfm"><label for="OpaqueName">Username:</label>
<input type="text" id="OpaqueName" name="" maxlength="15" required></div>
<div class="rfm"><label for="OpaquePass">Password:</label>
<input type="password" id="OpaquePass" name="" required></div>
<div class="rfm"><label for="OpaqueConfirm">Confirm Password:</label>
<input type="password" id="OpaqueConfirm" name="" required></div>
<div class="rfm"><label for="OpaqueEmail">Email:</label>
<input type="text" id="OpaqueEmail" name="" value="${registrationEmail}" required></div>
<span id="seccode_cGuestImage"></span>
<script type="text/javascript" reload="1">updateseccode('cGuestImage', '<div><sec></div>', 'member::register');</script>
<input type="checkbox" name="agreebbrule" id="agreebbrule" value="GuestRuleHash" checked>
<label for="agreebbrule">Agree <a href="javascript:;" onclick="showBBRule()">Site rules</a></label>`)
  .replace("</body>", '<div id="layer_bbrule" style="display:none"><div class="c">One account per person.</div></div></body>');
const continuationOpen = { path: continuationPath, body: continuationHtml, registrationContinuation: true };
const registrationDetails = { username: "NativeExample", password: "Example-Pass-768!", verificationCode: "Sample6", agreeToRules: true };
const createdIdentity = { kind: "member", id: "734", name: registrationDetails.username };
const creationCallback = (name = registrationDetails.username, uid = "734") =>
  `<root><![CDATA[<script type="text/javascript" reload="1">if($('succeedmessage')) {$('succeedmessage').innerHTML = 'Thank you for registering Fixture Forum, now logging into the site as New Member';}if(typeof succeedhandle_register=='function') {succeedhandle_register('index.php', 'Thank you for registering Fixture Forum, now logging into the site as New Member', {'bbname':'Fixture Forum','username':'${name}','usergroup':'New Member','uid':'${uid}'});}</script><script type="text/javascript">setTimeout("window.location.href ='index.php';", 3000);</script>]]></root>`;
const creationPost = {
  path: `${registrationPath}&inajax=1&handlekey=register`,
  method: "POST",
  effect: true,
  headers: { Referer: origin + registrationPath },
  fields: {
    regsubmit: "yes",
    formhash: "GuestForm",
    referer: origin + "/./",
    activationauth: "",
    hash: registrationHash,
    OpaqueName: registrationDetails.username,
    OpaquePass: registrationDetails.password,
    OpaqueConfirm: registrationDetails.password,
    OpaqueEmail: registrationEmail,
    agreebbrule: "GuestRuleHash",
    seccodehash: "cGuestImage",
    seccodemodid: "member::register",
    seccodeverify: registrationDetails.verificationCode,
  },
  contentType: "text/xml; charset=UTF-8",
  body: creationCallback(),
};
const memberSettings = { path: "/home.php?mod=spacecp", body: "<html><head><script>var discuz_uid = '734';</script></head><body></body></html>" };
{
  const { client, done } = scenario([registrationOpen, registrationPost, continuationOpen, creationPost, memberSettings]);
  const first = await client.openNativeRegistration();
  assert.equal((await client.requestNativeRegistrationEmail(first, registrationEmail, true)).kind, "registration-email-acknowledged");
  const form = await client.openNativeRegistrationContinuation(origin + continuationPath);
  record("emailed native link prepares the exact member form", {
    kind: "registration-continuation-form", usernameLabel: "Username:", needsVerificationImage: true, rules: "One account per person.",
  }, form);
  const image = client.registrationVerificationImage(form);
  assert.equal(image.kind, "verification-image");
  const destination = new URL(image.destination);
  const update = destination.searchParams.get("update");
  assert.match(update, /^\d+$/);
  destination.searchParams.delete("update");
  record("registration verification image is scoped to the original guest jar",
    ["fixture-session", origin + "/misc.php?mod=seccode&idhash=cGuestImage"], [image.session, destination.href]);
  record("no account creation without confirmation", "not-confirmed",
    (await client.submitNativeRegistration(form, registrationDetails, false)).kind);
  for (const [label, details] of [
    ["required terms", { ...registrationDetails, agreeToRules: false }],
    ["required image answer", { ...registrationDetails, verificationCode: undefined }],
  ]) {
    record(`no continuation POST without ${label}`, "invalid", (await client.submitNativeRegistration(form, details, true)).kind);
  }
  record("forged continuation cannot create an account", "invalid",
    (await client.submitNativeRegistration({ ...form }, registrationDetails, true)).kind);
  record("native registration verifies the returned account in settings", {
    kind: "registration-created", identity: createdIdentity,
  }, await client.submitNativeRegistration(form, registrationDetails, true));
  record("account creation handle is consumed", "invalid",
    (await client.submitNativeRegistration(form, registrationDetails, true)).kind);
  done();
}
{
  const { client, done } = scenario([]);
  for (const [name, url] of [
    ["other origin", "https://elsewhere.test" + continuationPath],
    ["extra action", origin + continuationPath + "&action=activation"],
    ["duplicate token", origin + continuationPath + "&hash=Duplicates"],
    ["first step only", origin + registrationPath],
  ]) {
    record(`native continuation refuses a link with ${name}`, "invalid",
      (await client.openNativeRegistrationContinuation(url)).kind);
  }
  done();
}
for (const [name, body] of [
  ["wrong server hash", continuationHtml.replace(registrationHash, "UnrelatedToken")],
  ["wrong server email", continuationHtml.replace(registrationEmail, "other@example.test")],
  ["unreviewed required field", continuationHtml.replace("</form>", '<input name="foreign" required></form>')],
  ["verification parameter reused as a field name", continuationHtml.replaceAll("OpaqueName", "seccodehash")],
  ["duplicate hidden token", continuationHtml.replace("</form>", '<input type="hidden" name="hash" value="Duplicate"></form>')],
  ["unknown verification module", continuationHtml.replace("member::register", "member::other")],
  ["guest email reissued", emailRegistration],
]) {
  const { client, done } = scenario([{ ...continuationOpen, body }]);
  record(`unqualified native continuation: ${name}`, "browser",
    (await client.openNativeRegistrationContinuation(origin + continuationPath)).kind);
  done();
}
{
  const manualForm = continuationHtml
    .replace(/<span id="seccode_cGuestImage"><\/span>[\s\S]+?<\/script>/, `
<div class="rfm"><label for="regmessage">Reason:</label>
<input id="regmessage" name="regmessage" required></div>`);
  const { seccodehash, seccodemodid, seccodeverify, ...otherFields } = creationPost.fields;
  const { client, done } = scenario([
    { ...continuationOpen, body: manualForm },
    { ...creationPost, fields: { ...otherFields, regmessage: "Example reason for joining." } },
    memberSettings,
  ]);
  const form = await client.openNativeRegistrationContinuation(origin + continuationPath);
  record("native form identifies the mandatory review message", "Reason:", form.reviewMessageLabel);
  record("registration form with no image does not offer a challenge request", "no-image", client.registrationVerificationImage(form).kind);
  record("native registration requires the offered review message", "invalid",
    (await client.submitNativeRegistration(form, registrationDetails, true)).kind);
  record("approved native registration includes the offered review message", "registration-created",
    (await client.submitNativeRegistration(form, { ...registrationDetails, reviewMessage: "Example reason for joining." }, true)).kind);
  done();
}
for (const [name, response, settings, outcome] of [
  ["lost creation response", { lost: true }, null, "uncertain"],
  ["creation account name mismatch", { body: creationCallback("OtherMember") }, null, "uncertain"],
  ["creation unrelated callback", { body: creationCallback().replaceAll("succeedhandle_register", "succeedhandle_sendregister") }, null, "uncertain"],
  ["creation forum refusal", { body: nativeRefusal.replaceAll("errorhandle_sendregister", "errorhandle_register") }, null, "refused"],
  ["creation conflicted current viewer", {}, { ...memberSettings, body: memberSettings.body.replace("734", "735") }, "uncertain"],
  ["creation reported with settings unavailable", {}, { ...memberSettings, status: 403 }, "registration-account-reported"],
]) {
  const { client, done } = scenario([continuationOpen, { ...creationPost, ...response }, ...(settings ? [settings] : [])]);
  const form = await client.openNativeRegistrationContinuation(origin + continuationPath);
  record(`native continuation: ${name}`, outcome, (await client.submitNativeRegistration(form, registrationDetails, true)).kind);
  record(`native continuation remains single-use after ${name}`, "invalid",
    (await client.submitNativeRegistration(form, registrationDetails, true)).kind);
  done();
}
{
  const { client, done, rotate } = scenario([continuationOpen]);
  const form = await client.openNativeRegistrationContinuation(origin + continuationPath);
  rotate();
  record("guest jar replacement invalidates the continuation image", "session-changed", client.registrationVerificationImage(form).kind);
  record("guest jar replacement prevents native continuation POST", "session-changed",
    (await client.submitNativeRegistration(form, registrationDetails, true)).kind);
  done();
}
{
  const { client, done } = scenario([continuationOpen, continuationOpen]);
  const [superseded, latest] = await Promise.all([
    client.openNativeRegistrationContinuation(origin + continuationPath),
    client.openNativeRegistrationContinuation(origin + continuationPath),
  ]);
  record("parallel continuation reads keep only the latest offer", ["session-changed", "registration-continuation-form"],
    [superseded.kind, latest.kind]);
  done();
}
const continuationRoutes = new Set([
  origin + registrationPath, origin + registrationPost.path, origin + continuationPath,
  origin + creationPost.path, origin + memberSettings.path,
]);
const nativeRegistrationContinuation = {
  cases: observations.length - continuationStart,
  reads: continuationRequests.filter(({ method }) => method === "GET").length,
  submissions: continuationRequests.filter(({ method }) => method === "POST").length,
  appRequests: continuationRequests.filter(({ url }) => !continuationRoutes.has(url)).length,
};
assert.equal(nativeRegistrationContinuation.appRequests, 0);
console.log(JSON.stringify({ upstream: pins, requestCounts, nativeRegistration, nativeRegistrationContinuation, observations }));
