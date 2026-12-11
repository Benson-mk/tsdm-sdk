import { accountOpening, accountStep, methods, nativeChangeResult, operationURL, scripts, unwrap } from "./account-forms.js";
import { nativeEmptyMailbox, nativeVerifiedMailbox } from "./account-mailbox.js";
import { attr, controlDisabled, descendants, element, fragmentFrom, hasClass, hiddenInMarkup, label, safeURL, visibleLabel, type Element } from "./html.js";
import type {
  AccountChange, AccountChangeForm, AccountEmailCodeForm, AccountEmailCodeOpenResult,
  AccountEmailCodeSendResult, AccountEmailCodeVerifyResult, AccountFailure,
  MailboxBindingForm, MailboxBindingOpenResult, MailboxBindingResult,
} from "./account-client.js";
import type { HostResponse } from "./types.js";

type Reply = AccountFailure | { kind: "response"; response: HostResponse };
type Request = (url: URL, session: string, effect?: boolean, body?: URLSearchParams, referer?: string) => Promise<Reply>;
type SignedEditor = (url: URL, session: string, memberId: string, change: AccountChange) =>
  Promise<AccountChangeForm | { kind: "uncertain" }>;
type MailboxCheck = { suppliedEmail: string } | { verifiedMask: string };
type CodeOffer = AccountEmailCodeForm | MailboxBindingForm;
interface CodeProof {
  session: string;
  email: string;
  formHash: string;
  sent: boolean;
  sending: boolean;
}

const invalid = { kind: "invalid" } as const;
const unavailable = { kind: "unavailable" } as const;
const uncertain = { kind: "uncertain" } as const;
const sessionChanged = { kind: "session-changed" } as const;
const notConfirmed = { kind: "not-confirmed" } as const;
const rateLimited = { kind: "rate-limited" } as const;
const refused = { kind: "refused" } as const;
const formHashPattern = /^[a-f0-9]{8}$/;
const emailPattern = /^[-.\w]+@[-.\w]+(?:\.\w+)+$/;
const sendQuery = { mod: "secemailseccode", action: "send" };
const sendCaption = "Verification code sent successfully, please enter the email verification code on the page.";
const verificationRefusals = new Set([
  "Verification code verification failed, please try again",
  "Sorry, the verification code is entered incorrectly",
]);
const bindingRefusals = new Set([
  "Invalid email address",
  "Sorry, the email contains an unusable email domain",
  "This email address has already been registered",
]);
const sendLimits = new Set([
  "Verification code sending interval is too short, please try again later.",
  "You have sent too many verification codes within a period of time, please try again later.",
  "This site has sent too many verification codes within a period of time, please try again later.",
]);
const sendRefusals = new Set(["Email verification code function has been disabled, please try again later."]);
const stockSendControl = /function\s+memcp_sendseccode\(\)\s*\{\s*memcp_svctype\s*=\s*1;\s*memcp_email\s*=\s*document\.getElementById\("email"\)\.value;\s*return\s+sendemailseccode\(memcp_svctype,\s*memcp_email\);\s*\}/;

const methodQuery = (change: AccountChange) => ({ mod: "spacecp", ac: "account", op: "verify", method: methods[change] });
const inStockWindow = (url: URL) => {
  for (const [key, value] of Object.entries({ inajax: "1", infloat: "yes", handlekey: "security_verify" }))
    url.searchParams.set(key, value);
  return url;
};

function isXml(response: HostResponse) {
  return /^(?:application|text)\/xml(?:\s*;|$)/i.test(response.contentType) && unwrap(response.body) !== response.body;
}

function reading(reply: Reply, type: "html" | "xml") {
  if (reply.kind !== "response") return reply;
  if (reply.response.status === 429) return rateLimited;
  if (reply.response.status !== 200 || (type === "xml" ? !isXml(reply.response) : !/^text\/html(?:\s*;|$)/i.test(reply.response.contentType)))
    return unavailable;
  return { body: reply.response.body };
}

function exactlyOne(nodes: Element[]): Element | undefined {
  return nodes.length === 1 ? nodes[0] : undefined;
}

function emailChoice(body: string, base: URL, change: AccountChange, formHash: string) {
  const doc = fragmentFrom(unwrap(body));
  const chooser = exactlyOne(descendants(doc, node => hasClass(node, "security_verify") && !hiddenInMarkup(node)));
  if (!chooser) return invalid;
  const choices = descendants(chooser, node => node.tagName === "a" && !hiddenInMarkup(node))
    .map(node => operationURL(attr(node, "href"), base, "/home.php", { ...methodQuery(change), verify: "email" }))
    .filter(url => url !== null);
  if (choices.length === 0) return null;
  const choice = choices[0]!;
  if (choices.length !== 1 || choice.searchParams.size !== 6 || choice.searchParams.get("formhash") !== formHash) return invalid;
  return inStockWindow(choice);
}

interface CodeForm {
  action: URL;
  formHash: string;
  email: string;
  maskedEmail: string;
  fields: URLSearchParams;
}

function writableText(node: Element | undefined, id: string) {
  return node?.tagName === "input" && attr(node, "id") === id && attr(node, "type") === "text" &&
    !hiddenInMarkup(node) && !attr(node, "value") && !node.attrs.some(({ name }) => name === "readonly");
}

function codeForm(body: string, base: URL, change: AccountChange, formHash: string, suppliedEmail?: string): CodeForm | null {
  const doc = fragmentFrom(unwrap(body));
  const form = exactlyOne(descendants(doc, node => node.tagName === "form" && attr(node, "name") === "security_verify"));
  if (!form || hiddenInMarkup(form) || attr(form, "method") !== "post" || attr(form, "target") || attr(form, "enctype")) return null;
  const action = operationURL(attr(form, "action"), base, "/home.php", {
    ...methodQuery(change), verify: "email", security_submit: "yes", infloat: "yes", formhash: formHash,
  });
  if (!action || action.searchParams.size !== 9 || !/^L\d{6}$/.test(action.searchParams.get("layerhash") ?? "")) return null;

  const inputs = descendants(form, node => ["input", "select", "textarea", "button"].includes(node.tagName));
  const names = new Map(inputs.map(node => [attr(node, "name"), node]));
  if (inputs.length !== 6 || names.size !== 6 || inputs.some(node => controlDisabled(node) || node.attrs.some(attr => attr.name === "form")))
    return null;
  const hidden = (name: string) => {
    const node = names.get(name);
    return node?.tagName === "input" && attr(node, "type") === "hidden" ? attr(node, "value") : "";
  };
  const emailInput = names.get("email");
  const email = suppliedEmail ?? hidden("email");
  const referer = hidden("referer");
  const forward = safeURL(referer, base.href);
  const send = names.get("seccodesendnew");
  const submit = names.get("security_submit");
  if (hidden("formhash") !== formHash || !emailPattern.test(email) || email.length > 255 ||
      !forward || new URL(forward).origin !== base.origin ||
      !writableText(names.get("seccode"), "seccode") ||
      send?.tagName !== "button" || attr(send, "type") !== "button" || attr(send, "onclick") !== "memcp_sendseccode();" ||
      hiddenInMarkup(send) || !stockSendControl.test(scripts(body)) ||
      submit?.tagName !== "button" || attr(submit, "type") !== "submit" || attr(submit, "value") !== "true" || hiddenInMarkup(submit))
    return null;
  const [name, domain] = email.split("@");
  const maskedEmail = `${name!.slice(0, 3)}****@${domain!}`;
  if (suppliedEmail !== undefined) {
    if (!writableText(emailInput, "email")) return null;
  } else {
    const parent = emailInput?.parentNode;
    if (!parent || !element(parent) || visibleLabel(parent) !== maskedEmail) return null;
  }
  action.searchParams.set("inajax", "1");
  return { action, formHash, email, maskedEmail, fields: new URLSearchParams({ email, referer, formhash: formHash, security_submit: "true" }) };
}

function challengeOffered(body: string, base: URL, email: string) {
  const doc = fragmentFrom(unwrap(body));
  const form = exactlyOne(descendants(doc, node => attr(node, "id") === "confirmform" && !hiddenInMarkup(node)));
  const action = form?.tagName === "form" && attr(form, "method") === "post" &&
    operationURL(attr(form, "action"), base, "/misc.php", { ...sendQuery, svctype: "1", email });
  return action && action.searchParams.size === 4 && /\bupdatesec(?:code|qaa)\(/.test(scripts(body));
}

function sendReceipt(body: string, base: URL) {
  const code = scripts(body);
  const callbacks = [...code.matchAll(/\bsucceedhandle_sendemailseccode\('([^'\r\n]+)',\s*'([^'\r\n]+)',\s*\{\}\);/g)];
  if (callbacks.length === 1 && !/\berrorhandle_sendemailseccode\(/.test(code)) {
    const [, href, caption] = callbacks[0]!;
    const next = operationURL(href!.replaceAll("&amp;", "&"), base, "/misc.php", sendQuery);
    if (next?.searchParams.size === 2 && caption === sendCaption)
      return { kind: "account-email-code-acknowledged" } as const;
  }
  const doc = fragmentFrom(unwrap(body));
  const alerts = descendants(doc, node => ["alert_error", "alert_info"].some(name => hasClass(node, name)) && !hiddenInMarkup(node));
  const message = alerts.length === 1 ? visibleLabel(alerts[0]) : label(doc);
  if (sendLimits.has(message)) return rateLimited;
  if (sendRefusals.has(message)) return refused;
  return uncertain;
}

export function nativeAccountEmailCode(base: URL, session: () => string | null, request: Request, signedEditor: SignedEditor) {
  const center = new URL("/home.php?mod=spacecp&ac=account", base);
  const browser = { kind: "browser", reason: "other-check", destination: center.href } as const;
  const proofs = new WeakMap<CodeOffer, CodeProof>();

  async function discover(memberId: string, change: AccountChange, expected: string, check?: MailboxCheck) {
    const page = reading(await request(center, expected), "html");
    if ("kind" in page) return page;
    const opening = accountOpening(page.body, base, methods[change], memberId);
    const formHash = opening?.searchParams.get("formhash") ?? "";
    if (!opening || opening.searchParams.size !== 8 || !formHashPattern.test(formHash)) return invalid;
    const suppliedEmail = check && "suppliedEmail" in check ? check.suppliedEmail : undefined;
    if (suppliedEmail !== undefined && !nativeEmptyMailbox(page.body, base, memberId)) return invalid;
    if (check && "verifiedMask" in check && nativeVerifiedMailbox(page.body, base, memberId) !== check.verifiedMask) return invalid;
    const methodsPage = reading(await request(opening, expected), "xml");
    if ("kind" in methodsPage) return methodsPage;
    if (suppliedEmail !== undefined) {
      const offered = codeForm(methodsPage.body, base, change, formHash, suppliedEmail);
      if (offered) return offered;
    }
    const target = emailChoice(methodsPage.body, base, change, formHash);
    if (!target) return browser;
    if ("kind" in target) return target;
    const editor = reading(await request(target, expected), "xml");
    if ("kind" in editor) return editor;
    return codeForm(editor.body, base, change, formHash, suppliedEmail) ?? invalid;
  }

  async function freshForm(form: CodeOffer, proof: CodeProof) {
    const fresh = form.kind === "mailbox-binding-form"
      ? await discover(form.memberId, "email", proof.session, { suppliedEmail: proof.email })
      : await discover(form.memberId, form.change, proof.session);
    if ("kind" in fresh) return fresh;
    return fresh.email === proof.email && fresh.formHash === proof.formHash ? fresh : invalid;
  }

  function remember(form: CodeOffer, offered: CodeForm, expected: string) {
    proofs.set(form, { session: expected, email: offered.email, formHash: offered.formHash, sent: false, sending: false });
  }

  function proofFor(form: CodeOffer, kind: CodeOffer["kind"]) {
    const proof = proofs.get(form);
    return proof && form.kind === kind ? proof : undefined;
  }

  async function sendCode(form: CodeOffer, proof: CodeProof | undefined, approved: boolean): Promise<AccountEmailCodeSendResult> {
    if (approved !== true) return notConfirmed;
    if (!proof || proof.sent) return invalid;
    if (session() !== proof.session) return sessionChanged;
    proof.sent = true;
    proof.sending = true;
    try {
      const fresh = await freshForm(form, proof);
      if ("kind" in fresh) return fresh;
      const action = new URL("/misc.php", base);
      action.search = new URLSearchParams({ ...sendQuery, svctype: "1", email: fresh.email,
        inajax: "1", infloat: "yes", handlekey: "sendemailseccode" }).toString();
      const sent = await request(action, proof.session, true, undefined, center.href);
      if (sent.kind !== "response") return uncertain;
      if (sent.response.status === 429) return rateLimited;
      if (sent.response.status !== 200 || !isXml(sent.response)) return uncertain;
      if (challengeOffered(sent.response.body, base, fresh.email)) return browser;
      return sendReceipt(sent.response.body, base);
    } finally {
      proof.sending = false;
    }
  }

  async function submitCode(form: CodeOffer, proof: CodeProof, code: string) {
    proofs.delete(form);
    const fresh = await freshForm(form, proof);
    if ("kind" in fresh) return fresh;
    fresh.fields.set("seccode", code);
    const reply = await request(fresh.action, proof.session, true, fresh.fields, center.href);
    if (reply.kind !== "response" || reply.response.status !== 200 || !isXml(reply.response)) return uncertain;
    const { body } = reply.response;
    const message = label(fragmentFrom(unwrap(body)));
    if (verificationRefusals.has(message)) return refused;
    return { body, message, maskedEmail: fresh.maskedEmail };
  }

  return {
    async openNativeAccountEmailCode(memberId: string, change: AccountChange): Promise<AccountEmailCodeOpenResult> {
      const expected = session();
      if (!expected || typeof memberId !== "string" || !/^[1-9]\d*$/.test(memberId) || !Object.hasOwn(methods, change)) return invalid;
      const offered = await discover(memberId, change, expected);
      if ("kind" in offered) return offered;
      const form: AccountEmailCodeForm = Object.freeze({ kind: "account-email-code-form", memberId, change, maskedEmail: offered.maskedEmail });
      remember(form, offered, expected);
      return form;
    },
    sendNativeAccountEmailCode(form: AccountEmailCodeForm, approved: boolean): Promise<AccountEmailCodeSendResult> {
      return sendCode(form, proofFor(form, "account-email-code-form"), approved);
    },
    async verifyNativeAccountEmailCode(form: AccountEmailCodeForm, code: string, approved: boolean): Promise<AccountEmailCodeVerifyResult> {
      if (approved !== true) return notConfirmed;
      const proof = proofFor(form, "account-email-code-form");
      if (!proof || proof.sending || typeof code !== "string" || !/^\d+$/.test(code)) return invalid;
      if (session() !== proof.session) return sessionChanged;
      const receipt = await submitCode(form, proof, code);
      if ("kind" in receipt) return receipt;
      const step = accountStep(receipt.body, base, methods[form.change]);
      if (step.kind !== "signed") return uncertain;
      const query = step.url.searchParams;
      if (query.size !== 8 || query.get("formhash") !== proof.formHash ||
          !/^[a-z\d]{6}$/i.test(query.get("idstring") ?? "") || !/^[a-f\d]{16}$/.test(query.get("sign") ?? ""))
        return uncertain;
      return signedEditor(step.url, proof.session, form.memberId, form.change);
    },
    async openNativeMailboxBinding(memberId: string, email: string): Promise<MailboxBindingOpenResult> {
      const expected = session();
      if (!expected || typeof memberId !== "string" || !/^[1-9]\d*$/.test(memberId) ||
          typeof email !== "string" || email.length > 255 || !emailPattern.test(email)) return invalid;
      const offered = await discover(memberId, "email", expected, { suppliedEmail: email });
      if ("kind" in offered) return offered;
      const form: MailboxBindingForm = Object.freeze({ kind: "mailbox-binding-form", memberId, email });
      remember(form, offered, expected);
      return form;
    },
    sendNativeMailboxBindingCode(form: MailboxBindingForm, approved: boolean): Promise<AccountEmailCodeSendResult> {
      return sendCode(form, proofFor(form, "mailbox-binding-form"), approved);
    },
    async submitNativeMailboxBinding(form: MailboxBindingForm, code: string, approved: boolean): Promise<MailboxBindingResult> {
      if (approved !== true) return notConfirmed;
      const proof = proofFor(form, "mailbox-binding-form");
      if (!proof || proof.sending || typeof code !== "string" || !/^\d+$/.test(code)) return invalid;
      if (session() !== proof.session) return sessionChanged;
      const receipt = await submitCode(form, proof, code);
      if ("kind" in receipt) return receipt;
      if (bindingRefusals.has(receipt.message)) return refused;
      if (nativeChangeResult(receipt.body) !== "changed" || session() !== proof.session) return uncertain;
      const exact = await discover(form.memberId, "email", proof.session, { verifiedMask: receipt.maskedEmail });
      if ("kind" in exact || exact.email !== proof.email) return uncertain;
      return { kind: "mailbox-bound", memberId: form.memberId, maskedEmail: receipt.maskedEmail };
    },
  };
}
