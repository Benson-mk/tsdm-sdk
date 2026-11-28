import assert from "node:assert/strict";
import { createMediaClient } from "tsdm-sdk";

const origin = "https://forum.example";
const target = { threadId: "1266151", attachmentId: "511427" };
const neighbor = { ...target, attachmentId: "511426" };
const filename = "test2.txt";
const buyer = "9711";
const otherMember = "9712";
const token = "fixtureToken";
const results = [];

globalThis.fetch = async () => assert.fail("the replay only allows the controlled transport");

const threadPath = `/forum.php?mod=viewthread&tid=${target.threadId}&tsdmapp=json&nodoc=1`;
const postPath = `/forum.php?mod=misc&action=attachpay&tid=${target.threadId}`;
const quotePath = (subject = target) =>
  `/forum.php?mod=misc&action=attachpay&aid=${subject.attachmentId}&tid=${subject.threadId}`;
const signed = (subject = target, member = buyer) =>
  `/forum.php?mod=attachment&aid=${encodeURIComponent(btoa(
    `${subject.attachmentId}|fixture-key|1700000000|${member}|${subject.threadId}`,
  ))}`;
const htmlURL = (url) => url.replaceAll("&", "&amp;");
const terms = { amount: 2, creditType: "天使币" };
const approve = (review, overrides = {}) => ({
  approved: true, review, attachment: target, ...terms, ...overrides,
});

function row(subject, name, href, id = "") {
  return `<dl class="tattl"><dd><p class="attnm"><a${id ? ` id="${id}"` : ""} href="${htmlURL(href)}">${name}</a></p></dd></dl>`;
}
const lockedRow = row(target, filename, quotePath());
const unlockedRow = row(target, filename, signed(), "aid511427");
const neighborRow = row(neighbor, "test1.txt", signed(neighbor), "aid511426");
const structuredAccess = {
  attachments: [{ aid: 511427, locked: 0, filename, price: 2, download: signed() }],
};
function thread(targetHtml, { viewer = buyer, threadId = target.threadId, extra = {} } = {}) {
  return {
    ok: 1, type: "thread", schema: 23, uid: Number(viewer),
    thread: { tid: Number(threadId) },
    posts: [{ body_html: neighborRow + targetHtml, ...extra }],
  };
}
function quote({
  amount = "2", currency = "天使币", viewer = buyer, subject = target, formhash = token,
} = {}) {
  return `<!doctype html><html><head><script>var discuz_uid = '${viewer}';</script></head><body>
<div id="um"></div>
<form id="attachpayform" method="post" action="${htmlURL(`/forum.php?mod=misc&action=attachpay&tid=${subject.threadId}`)}">
  <h3><em>购买附件</em></h3>
  <input type="hidden" name="aid" value="${subject.attachmentId}">
  <input type="hidden" name="formhash" value="${formhash}">
  <input type="hidden" name="referer" value="${htmlURL(`/forum.php?mod=viewthread&tid=${target.threadId}`)}">
  <table><tr><td>售价(${currency})</td><td>${amount}</td></tr></table>
  <input name="buyall" type="checkbox">
  <button name="paysubmit" value="true" type="submit">购买附件</button>
</form></body></html>`;
}
function acknowledgement(subject = target, name = filename, member = buyer) {
  const destination = signed(subject, member);
  return `<div id="messagetext"><p class="alert_info">附件购买成功，开始下载“${name}”</p>
<p class="alert_btnleft"><a href="${htmlURL(destination)}">继续</a></p></div>
<script>location.href="${destination}";</script>`;
}

function refusal(subject = target, viewer = buyer) {
  return `<!doctype html><html><head><script>var discuz_uid = '${viewer}';</script></head><body>
<div id="messagetext"><p class="alert_error">抱歉，您没有权限下载本附件</p>
<a href="${htmlURL(quotePath(subject))}">返回</a></div></body></html>`;
}

function replay(name, steps, site = origin) {
  let session = { memberId: buyer, continuity: "original" };
  const requests = [];
  const transportFailures = [];
  let recorded = 0;
  const client = createMediaClient({
    origin: site,
    session: () => session,
    transport: {
      async request(url, request) {
        const step = steps[requests.length];
        const method = request.method;
        const effect = request.effect;
        const destination = new URL(url);
        const route = destination.searchParams.get("action") ?? destination.searchParams.get("mod");
        requests.push({
          method, route, effect, fresh: request.fresh,
          threadId: step?.subject?.threadId,
          attachmentId: step?.subject?.attachmentId,
          exactDestination: url === site + step?.path,
          sameSession: request.session.memberId === (step?.member ?? buyer) &&
            request.session.continuity === (step?.continuity ?? "original"),
        });
        try {
          assert.ok(step, "unexpected transport request");
          assert.equal(url === site + step.path, true, "exact destination");
          assert.equal(method, step.method ?? "GET");
          assert.equal(effect, method === "POST");
          assert.equal(request.fresh, true);
          assert.equal(requests.at(-1).sameSession, true);
          if (method === "POST") {
            const form = new URLSearchParams(request.form);
            assert.deepEqual([...form.keys()].sort(), ["aid", "formhash", "paysubmit", "referer"]);
            assert.equal(form.get("aid") === step.subject.attachmentId, true);
            assert.equal(form.get("formhash") === step.formhash, true);
            assert.equal(form.get("paysubmit") === "true", true);
            assert.equal(form.get("referer") === `/forum.php?mod=viewthread&tid=${target.threadId}`, true);
          }
        } catch (error) {
          transportFailures.push(error);
          throw error;
        }
        await step.start?.();
        if (step.lost) throw new Error("controlled lost response");
        const body = step.body;
        return {
          url, redirect: step.redirect ?? "none", status: step.status ?? 200,
          headers: step.headers ?? {},
          contentType: step.contentType ?? (typeof body === "string" ? "text/html" : "application/json"),
          bytes: new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body)),
        };
      },
    },
  });
  return {
    client,
    setSession: (next) => { session = next; },
    done(observed, count = 0, scenario = name) {
      if (transportFailures.length) throw transportFailures[0];
      assert.equal(requests.length, steps.length, scenario);
      const phase = requests.slice(recorded);
      const paymentRequests = phase.filter(({ effect }) => effect).length;
      assert.equal(paymentRequests, count, scenario);
      const trace = { name: scenario, target, observed, paymentRequests, requests: phase };
      assert.doesNotMatch(JSON.stringify(trace), /fixtureToken|fixture-key|9711|9712/);
      results.push(trace);
      recorded = requests.length;
    },
  };
}

const read = (body, options) => ({ path: threadPath, subject: target, body, ...options });
const quoteRead = (body = quote(), options) => ({ path: quotePath(), subject: target, body, ...options });
const locked = () => read(thread(lockedRow));
const accessible = (options) => read(thread(unlockedRow), options);
const post = (body = acknowledgement(), options) =>
  ({ path: postPath, method: "POST", subject: target, formhash: "freshToken", body, ...options });
const prepareSteps = () => [locked(), quoteRead()];
const recheckSteps = () => [locked(), quoteRead(quote({ formhash: "freshToken" }))];
const view = ({ kind, attachment, acknowledgement, access, debit }) =>
  ({ kind, attachment, acknowledgement, access, debit });

async function prepare(client, expectedTerms = terms) {
  const result = await client.preparePaidAttachmentPurchase(target);
  assert.equal(result.kind, "purchase-ready");
  assert.deepEqual(result.review, { attachment: target, ...expectedTerms });
  assert.doesNotMatch(JSON.stringify(result), /fixtureToken|fixture-key|9711|9712/);
  return result.review;
}

for (const [name, member, continuity, separateClient] of [
  ["another client's fresh review cannot use unchanged approval", buyer, "original", true],
  ["same member's fresh review after re-login cannot use unchanged approval", buyer, "new-login", false],
  ["different member's fresh review cannot use unchanged approval", otherMember, "other-login", false],
]) {
  const freshSession = { memberId: member, continuity };
  const freshPreparation = [
    read(thread(lockedRow, { viewer: member }), { member, continuity }),
    quoteRead(quote({ viewer: member }), { member, continuity }),
  ];
  const original = replay(name, separateClient ? prepareSteps() : [...prepareSteps(), ...freshPreparation]);
  const first = await prepare(original.client);
  const originalApproval = Object.freeze(approve(first));
  const next = separateClient ? replay("separate client receiving unchanged approval", freshPreparation) : original;
  next.setSession(freshSession);
  const fresh = await prepare(next.client);
  assert.notEqual(fresh, first);
  const result = await next.client.purchasePaidAttachment(fresh, originalApproval);
  assert.equal(result.kind, "invalid", name);
  original.done({ kind: result.kind });
  if (separateClient) next.done({ kind: result.kind });
}

{
  const { client, done } = replay("native acknowledgement and exact schema-23 access", [
    ...prepareSteps(), ...recheckSteps(), post(), accessible(),
  ]);
  const review = await prepare(client);
  const approval = approve(review);
  const result = await client.purchasePaidAttachment(review, approval);
  assert.deepEqual(view(result), {
    kind: "purchase-attempted", attachment: target, acknowledgement: "acknowledged",
    access: "verified", debit: "unverified",
  });
  assert.doesNotMatch(JSON.stringify(result), /freshToken|fixture-key|9711|9712/);
  assert.equal((await client.purchasePaidAttachment(review, approval)).kind, "invalid");
  done(view(result), 1);
}

{
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { client, done, setSession } = replay("lost POST and read-only recovery; separate download credit stops", [
    ...prepareSteps(), ...prepareSteps(), ...recheckSteps(),
    post(acknowledgement(), { lost: true, start: () => {
      entered.resolve();
      return release.promise;
    } }),
    locked(),
    accessible({ continuity: "new-login" }),
    {
      path: signed(), subject: target, continuity: "new-login", status: 302,
      body: "", headers: {
        location: `/forum.php?mod=misc&action=attachcredit&aid=${target.attachmentId}&formhash=${token}`,
      },
    },
  ]);
  const stale = await prepare(client);
  const review = await prepare(client);
  const approval = approve(review);
  const pending = client.purchasePaidAttachment(review, approval);
  await Promise.race([entered.promise, pending.then(() => assert.fail("purchase ended before dispatch"))]);
  try {
    assert.equal((await client.purchasePaidAttachment(review, approval)).kind, "invalid");
    assert.equal((await client.purchasePaidAttachment(stale, approve(stale))).kind, "invalid");
    assert.equal((await client.preparePaidAttachmentPurchase(target)).kind, "invalid");
  } finally {
    release.resolve();
  }
  const result = await pending;
  assert.deepEqual(view(result), {
    kind: "purchase-attempted", attachment: target, acknowledgement: "ambiguous",
    access: "not-verified", debit: "unverified",
  });
  assert.equal((await client.preparePaidAttachmentPurchase(target)).kind, "invalid");
  setSession({ memberId: otherMember, continuity: "other-login" });
  assert.equal((await client.checkPaidAttachmentPurchase(result.attempt)).kind, "session-changed");
  setSession({ memberId: buyer, continuity: "new-login" });
  assert.equal((await client.checkPaidAttachmentPurchase({ ...result.attempt })).kind, "invalid");
  const checked = await client.checkPaidAttachmentPurchase(result.attempt);
  assert.deepEqual(checked, {
    kind: "purchase-checked", attachment: target, access: "verified", debit: "unverified",
  });
  const download = await client.downloadAttachment(origin + signed());
  assert.equal(download.kind, "credit-required");
  assert.equal(download.offer.attachmentId, target.attachmentId);
  assert.equal((await client.preparePaidAttachmentPurchase(target)).kind, "invalid");
  done({ ...view(result), recovery: checked, download: download.kind, replacementsBlocked: true }, 1);
}

{
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { client, done } = replay("review recovers access while the payment transport is still pending", [
    ...prepareSteps(), ...recheckSteps(),
    post(acknowledgement(), { lost: true, start: () => {
      entered.resolve();
      return release.promise;
    } }),
    accessible(), accessible(),
  ]);
  const review = await prepare(client);
  assert.equal((await client.checkPaidAttachmentPurchase(review)).kind, "invalid");
  const pending = client.purchasePaidAttachment(review, approve(review));
  await Promise.race([entered.promise, pending.then(() => assert.fail("purchase ended before dispatch"))]);
  let recovery;
  try {
    assert.equal((await client.checkPaidAttachmentPurchase({ ...review })).kind, "invalid");
    recovery = await client.checkPaidAttachmentPurchase(review);
    assert.deepEqual(recovery, {
      kind: "purchase-checked", attachment: target, access: "verified", debit: "unverified",
    });
  } finally {
    release.resolve();
    await pending;
  }
  const result = await pending;
  assert.equal(result.acknowledgement, "ambiguous");
  done({ ...view(result), pendingRecovery: recovery }, 1);
}

{
  const steps = [...prepareSteps(), ...recheckSteps(), post(acknowledgement(), { lost: true }), locked()];
  const { client, done, setSession } = replay("first buyer's unresolved attempt survives re-login", steps);
  const review = await prepare(client);
  const firstResult = await client.purchasePaidAttachment(review, approve(review));
  assert.equal(firstResult.acknowledgement, "ambiguous");
  assert.equal(firstResult.access, "not-verified");
  setSession({ memberId: buyer, continuity: "new-login" });
  assert.equal((await client.preparePaidAttachmentPurchase(target)).kind, "invalid");
  done({ ...view(firstResult), sameMemberReloginBlocked: true }, 1);

  const otherSession = { memberId: otherMember, continuity: "other-login" };
  const owner = { member: otherMember, continuity: "other-login" };
  const otherLocked = () => read(thread(lockedRow, { viewer: otherMember }), owner);
  steps.push(
    otherLocked(), quoteRead(quote({ viewer: otherMember }), owner),
    otherLocked(), quoteRead(quote({ viewer: otherMember, formhash: "freshToken" }), owner),
    post(acknowledgement(target, filename, otherMember), owner),
    read(thread(row(target, filename, signed(target, otherMember), "aid511427"), { viewer: otherMember }), owner),
  );
  setSession(otherSession);
  assert.equal((await client.checkPaidAttachmentPurchase(review)).kind, "session-changed");
  const otherReview = await prepare(client);
  const otherResult = await client.purchasePaidAttachment(otherReview, approve(otherReview));
  assert.deepEqual(view(otherResult), {
    kind: "purchase-attempted", attachment: target, acknowledgement: "acknowledged",
    access: "verified", debit: "unverified",
  });
  setSession({ memberId: buyer, continuity: "new-login" });
  assert.equal((await client.preparePaidAttachmentPurchase(target)).kind, "invalid");
  done(view(otherResult), 1, "second buyer buys independently while first buyer remains unresolved");
}

{
  const { client, done } = replay("seller changes quote from 2 to 12 without a usable submit control", [
    ...prepareSteps(), locked(), quoteRead(quote({ amount: "12" }).replace('type="submit"', 'disabled type="submit"')),
  ]);
  const review = await prepare(client);
  const approval = approve(review);
  const result = await client.purchasePaidAttachment(review, approval);
  assert.deepEqual(result, {
    kind: "terms-changed", attachment: target, terms: { amount: 12, creditType: "天使币" },
  });
  assert.equal((await client.purchasePaidAttachment(review, { ...approval, amount: 12 })).kind, "invalid");
  done(result);
}

for (const [name, payment, after, expected, access = "not-verified"] of [
  ["context-bound refusal (synthetic)", post(refusal(), { status: 403 }), locked(), "refused"],
  ["refusal points to a different attachment", post(refusal(neighbor)), locked(), "unrelated"],
  ["generic notice despite exact independent access", post('<div id="messagetext"><p class="alert_info">操作成功</p></div>'),
    accessible(), "unrelated", "verified"],
  ["success marker names the wrong file", post(acknowledgement(target, `${filename}.backup`)), locked(), "unrelated"],
  ["success marker names a longer file with a space", post(acknowledgement(target, `${filename} backup`)),
    accessible(), "unrelated", "verified"],
  ["filename in the continuation label cannot rescue a mismatched notice",
    post(acknowledgement(target, "another.txt").replace(">继续<", `>${filename}<`)), locked(), "unrelated"],
  ["hidden filename in a success notice cannot acknowledge purchase",
    post(acknowledgement(target, `<span hidden>${filename}</span>`)), locked(), "unrelated"],
  ["native alert scope on messagetext accepts the exact visible message and separate link",
    post(acknowledgement(target, `<strong>${filename}</strong>`)
      .replace('id="messagetext"><p class="alert_info">', 'id="messagetext" class="alert_info"><p>')),
    accessible(), "acknowledged", "verified"],
  ["success marker links to a different attachment", post(acknowledgement(neighbor)), locked(), "unrelated"],
  ["acknowledgement and exact ID both use a different member's signed token",
    post(acknowledgement(target, filename, otherMember)),
    read(thread(row(target, filename, signed(target, otherMember), "aid511427"))), "unrelated"],
  ["acknowledgement is not evidence if only the neighbor is accessible", post(), read(thread("")), "acknowledged"],
  ["unsigned native ID cannot supply access", post(),
    read(thread(row(target, filename, "/forum.php?mod=attachment&aid=511427", "aid511427"))), "acknowledged"],
  ["signed anchor under a hidden ancestor above the attachment row is not access",
    post(), read(thread(`<div hidden>${unlockedRow}</div>`)), "acknowledged"],
  ["hidden purchase action in a visible attachment row is not a contradiction", post(),
    read(thread(unlockedRow.replace("</dd>", `<div hidden><a href="${htmlURL(quotePath())}">购买</a></div></dd>`))),
    "acknowledged", "verified"],
  ["an exact signed link with an explicit permission restriction is not clear access", post(),
    read(thread(unlockedRow.replace("</dd>", "<p>阅读权限: <strong>200</strong></p></dd>"))), "acknowledged"],
  ["duplicate exact ID with a conflicting destination does not verify access", post(),
    read(thread(unlockedRow + row(target, filename, signed(neighbor), "aid511427"))), "acknowledged"],
  ["contradictory native and structured attachment state", post(),
    read(thread(unlockedRow, { extra: { attachments: [
      { aid: 511427, locked: 1, filename, price: 2 },
    ] } })), "acknowledged"],
  ["message field is not native body_html", post(), read(thread("", { extra: { message: unlockedRow } })), "acknowledged"],
  ["redirect with apparent success is not followed", post(acknowledgement(), { status: 302, headers: { location: signed() } }),
    locked(), "ambiguous"],
  ["host-filtered redirect cannot acknowledge even if it supplies matching HTML",
    post(acknowledgement(), { redirect: "opaque" }), locked(), "ambiguous"],
  ["HTTP failure without refusal evidence is ambiguous", post("", { status: 403 }), locked(), "ambiguous"],
  ["postflight viewer mismatch cannot verify access", post(), read(thread(unlockedRow, { viewer: otherMember })),
    "acknowledged", "session-changed"],
]) {
  const { client, done } = replay(name, [...prepareSteps(), ...recheckSteps(), payment, after]);
  const review = await prepare(client);
  const result = await client.purchasePaidAttachment(review, approve(review));
  assert.deepEqual(view(result), {
    kind: "purchase-attempted", attachment: target, acknowledgement: expected, access, debit: "unverified",
  }, name);
  done(view(result), 1);
}

{
  const { client, done } = replay("prior exact native access avoids even the quote form", [accessible()]);
  const result = await client.preparePaidAttachmentPurchase(target);
  assert.deepEqual(result, { kind: "already-accessible", attachment: target });
  done(result);
}

for (const [name, nativeHtml, extra, kind] of [
  ["hidden purchase anchor cannot establish an offered attachment", `<section hidden>${lockedRow}</section>`, {}, "unknown"],
  ["hidden access anchor cannot establish prior access", `<section aria-hidden="true">${unlockedRow}</section>`, {}, "unknown"],
  ["hidden conflicting anchor does not veto exact structured access", `<div hidden>${lockedRow}</div>`,
    structuredAccess, "already-accessible"],
  ["hidden mismatched link does not veto exact structured access",
    row(target, filename, signed(neighbor), "aid511427").replace("<a ", "<a hidden "),
    structuredAccess, "already-accessible"],
  ["visible purchase anchor vetoes a contradictory structured access row", lockedRow, structuredAccess, "unknown"],
]) {
  const { client, done } = replay(name, [read(thread(nativeHtml, { extra }))]);
  const result = await client.preparePaidAttachmentPurchase(target);
  assert.equal(result.kind, kind, name);
  done({ kind: result.kind });
}

{
  const { client, done } = replay("access gained after review stops the purchase", [
    ...prepareSteps(), accessible(),
  ]);
  const review = await prepare(client);
  const result = await client.purchasePaidAttachment(review, approve(review));
  assert.deepEqual(result, { kind: "already-accessible", attachment: target });
  done(result);
}

{
  const { client, done } = replay("informational quote, missing or mismatched approval, and cloned review", [
    ...prepareSteps(), ...prepareSteps(),
  ]);
  const informational = await client.inspectPaidAttachment(target);
  assert.equal(informational.kind, "offer");
  const review = await prepare(client);
  const approval = approve(review);
  const checks = [
    await client.purchasePaidAttachment(informational, approval),
    await client.purchasePaidAttachment(review),
    await client.purchasePaidAttachment(review, { ...approval, approved: false }),
    await client.purchasePaidAttachment(review, { ...approval, amount: 3 }),
    await client.purchasePaidAttachment(review, { ...approval, creditType: "unknown" }),
    await client.purchasePaidAttachment(review, { ...approval, attachment: neighbor }),
    await client.purchasePaidAttachment(review, {
      ...approval, attachment: { ...target, threadId: "1266152" },
    }),
    await client.purchasePaidAttachment({ ...review }, approval),
  ].map(({ kind }) => kind);
  assert.deepEqual(checks, Array(8).fill("invalid"));
  done({ informational: informational.kind, rejectedApprovals: checks.length });
  for (const site of [origin, "https://different.example"]) {
    const other = replay(site === origin ? "review from a different client" : "review from a different origin", [], site);
    const result = await other.client.purchasePaidAttachment(review, approval);
    assert.equal(result.kind, "invalid");
    other.done({ kind: result.kind });
  }
}

for (const [name, session] of [
  ["different member tries the original review", { memberId: otherMember, continuity: "other-login" }],
  ["same-member re-login cannot use earlier approval", { memberId: buyer, continuity: "new-login" }],
]) {
  const { client, done, setSession } = replay(name, prepareSteps());
  const review = await prepare(client);
  const approval = approve(review);
  setSession(session);
  const result = await client.purchasePaidAttachment(review, approval);
  assert.equal(result.kind, "session-changed");
  assert.equal((await client.purchasePaidAttachment(review, approval)).kind, "invalid");
  done({ kind: result.kind });
}

{
  const steps = [...prepareSteps(), locked(), quoteRead()];
  const { client, done, setSession } = replay("same-member re-login while rechecking the fresh quote", steps);
  steps[3].start = () => setSession({ memberId: buyer, continuity: "new-login" });
  const review = await prepare(client);
  const result = await client.purchasePaidAttachment(review, approve(review));
  assert.equal(result.kind, "session-changed");
  done({ kind: result.kind });
}

for (const [name, fresh, expected] of [
  ["unknown amount at recheck", [locked(), quoteRead(quote({ amount: "" }))], "unknown"],
  ["quote terms hidden by the price row", [
    locked(), quoteRead(quote().replace("<tr>", '<tr hidden>')),
  ], "unknown"],
  ["quote amount hidden inside a visible cell", [
    locked(), quoteRead(quote().replace("<td>2</td>", '<td><span hidden>2</span></td>')),
  ], "unknown"],
  ["quote currency label cell is hidden", [
    locked(), quoteRead(quote().replace("<td>售价", '<td aria-hidden="true">售价')),
  ], "unknown"],
  ["quote terms hidden by a containing element above the form", [
    locked(), quoteRead(quote().replace("<form ", '<div style="display: none"><form ').replace("</form>", "</form></div>")),
  ], "unknown"],
  ["separate lines in the price cell do not join into one amount", [
    locked(), quoteRead(quote().replace("<td>2</td>", "<td>2<br>0</td>")),
  ], "unknown"],
  ["unknown currency at recheck", [locked(), quoteRead(quote({ currency: "不明点数" }))], "unknown"],
  ["different thread returned at recheck", [read(thread(lockedRow, { threadId: "1266152" }))], "unknown"],
  ["different attachment form at recheck", [locked(), quoteRead(quote({ subject: neighbor }))], "browser-handoff"],
  ["checked buyall rejects effect at recheck", [locked(), quoteRead(quote().replace('name="buyall"', 'checked name="buyall"'))], "unknown"],
  ["visible terms are not enough when the submit control is hidden by its container", [
    locked(), quoteRead(quote().replace("<button ", "<div hidden><button ").replace("</button>", "</button></div>")),
  ], "unknown"],
  ["filename changed for the selected ID", [
    read(thread(row(target, "replacement.txt", quotePath()))),
    quoteRead(quote({ formhash: "freshToken" })),
  ], "unknown"],
]) {
  const { client, done } = replay(name, [...prepareSteps(), ...fresh]);
  const review = await prepare(client);
  const result = await client.purchasePaidAttachment(review, approve(review));
  assert.equal(result.kind, expected, name);
  done({ kind: result.kind });
}

{
  const steps = [...prepareSteps(), ...recheckSteps(), post()];
  const { client, done, setSession } = replay("account changes after dispatch; original-account recovery is read only", steps);
  steps[4].start = () => setSession({ memberId: otherMember, continuity: "other-login" });
  const review = await prepare(client);
  const result = await client.purchasePaidAttachment(review, approve(review));
  assert.deepEqual(view(result), {
    kind: "purchase-attempted", attachment: target, acknowledgement: "ambiguous",
    access: "session-changed", debit: "unverified",
  });
  assert.equal((await client.checkPaidAttachmentPurchase(result.attempt)).kind, "session-changed");
  setSession({ memberId: buyer, continuity: "new-login" });
  steps.push(accessible({ continuity: "new-login" }));
  const recovery = await client.checkPaidAttachmentPurchase(result.attempt);
  assert.deepEqual(recovery, {
    kind: "purchase-checked", attachment: target, access: "verified", debit: "unverified",
  });
  done({ ...view(result), recovery }, 1);
}

{
  const individuallyApproved = { amount: 120000, creditType: "天使币" };
  const { client, done } = replay("higher exact approval is governed by the caller, not an SDK spending cap", [
    locked(), quoteRead(quote({ amount: "120000" })),
    locked(), quoteRead(quote({ amount: "120000", formhash: "freshToken" })),
    post(), accessible(),
  ]);
  const review = await prepare(client, individuallyApproved);
  const result = await client.purchasePaidAttachment(review, approve(review, individuallyApproved));
  assert.equal(result.acknowledgement, "acknowledged");
  assert.equal(result.access, "verified");
  done({ ...view(result), approvedTerms: individuallyApproved }, 1);
}

console.log(JSON.stringify(results));
