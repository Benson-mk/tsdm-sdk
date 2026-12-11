import { nativeIdentity, operationURL, token, unwrap } from "./account-forms.js";
import {
  attr, children, controlDisabled, descendants, documentFrom, fragmentFrom, hasClass, hiddenInMarkup, label, text, visibleLabel,
  type Element,
} from "./html.js";
import { classifyReadFailure } from "./read-failure.js";
import { safeURL } from "./routes.js";
import type {
  AccountFailure, RegistrationContinuationForm, RegistrationContinuationResult, RegistrationCredentials,
  RegistrationEmailForm, RegistrationEmailOpenResult, RegistrationEmailResult, RegistrationSubmitResult,
} from "./account-client.js";
import type { HostResponse } from "./types.js";

const hiddenFields = ["regsubmit", "formhash", "referer", "activationauth", "hash", "handlekey"];
const emailLabels = new Set(["Email:", "电子邮件:", "電子郵件:", "邮箱:", "郵箱:", "邮箱：", "郵箱："]);
const controls = new Set(["input", "select", "textarea", "button", "object"]);
const attrPresent = (node: Element, key: string) => node.attrs.some(({ name }) => name === key);
const emailAddress = /^[^\s@\x00-\x1f\x7f<>]+@[^\s@\x00-\x1f\x7f<>]+\.[^\s@\x00-\x1f\x7f<>]+$/u;
const usernameLabels = new Set(["Username", "用户名", "用戶名"]);
const passwordLabels = new Set(["Password", "密码", "密碼"]);
const confirmLabels = new Set(["Confirm Password", "Confirm password", "确认密码", "確認密碼"]);
const reservedRegistrationInputs = new Set([
  ...hiddenFields, "registerformsubmit", "seccodehash", "seccodemodid", "seccodeverify", "secqaahash", "secanswer",
]);
const uncertain = { kind: "uncertain" } as const;

function registrationMarkup(body: string, page: URL) {
  if (nativeIdentity(body, page) !== "0") return null;
  const doc = documentFrom(body);
  const [form, ...duplicates] = descendants(doc, (node) => attr(node, "id") === "registerform");
  if (!form || duplicates.length || form.tagName !== "form" || hiddenInMarkup(form) ||
      attr(form, "name") !== "register" || attr(form, "method").toLowerCase() !== "post" ||
      attr(form, "enctype").toLowerCase() !== "multipart/form-data" ||
      descendants(doc, (node) => attr(node, "form") === "registerform").length) return null;
  const action = operationURL(attr(form, "action"), page, "/member.php", { mod: "register" });
  if (!action || action.searchParams.size !== 1) return null;

  const fields = new Map<string, string>();
  const visible = [];
  let submitCount = 0;
  for (const control of descendants(form, (node) => controls.has(node.tagName))) {
    if (controlDisabled(control) || attrPresent(control, "form")) return null;
    const name = attr(control, "name");
    const type = attr(control, "type");
    const value = attr(control, "value");
    if (control.tagName === "button" && name === "regsubmit" && type === "submit" && value === "true" &&
        attr(control, "id") === "registerformsubmit" && !hiddenInMarkup(control)) {
      submitCount++;
    } else if (control.tagName === "input" && type === "hidden") {
      if (!hiddenFields.includes(name) || fields.has(name)) return null;
      fields.set(name, value);
    } else {
      if (control.tagName !== "input" || hiddenInMarkup(control) || attrPresent(control, "readonly")) return null;
      visible.push(control);
    }
  }
  const rawReferer = fields.get("referer");
  const referer = rawReferer && safeURL(rawReferer, page.href);
  if (submitCount !== 1 || fields.get("regsubmit") !== "yes" || fields.get("activationauth") !== "" ||
      !token(fields.get("formhash")) || !referer || referer.origin !== page.origin) return null;
  action.searchParams.set("inajax", "1");
  return { doc, form, action, fields, visible };
}

function offeredLabel(form: Element, name: string) {
  const labels = descendants(form, (node) => node.tagName === "label" && attr(node, "for") === name);
  return labels.length === 1 ? visibleLabel(labels[0]) : "";
}

function registrationForm(body: string, page: URL) {
  const offer = registrationMarkup(body, page);
  if (!offer || offer.fields.get("handlekey") !== "sendregister" || offer.fields.get("hash") !== "") return null;
  const [email] = offer.visible;
  if (offer.visible.length !== 1 || !email || !["text", "email"].includes(attr(email, "type")) ||
      !attrPresent(email, "required") || attr(email, "value")) return null;
  const emailName = token(attr(email, "name"));
  if (!emailName || hiddenFields.includes(emailName) || attr(email, "id") !== emailName) return null;
  const caption = offeredLabel(offer.form, emailName);
  if (!emailLabels.has(caption)) return null;
  return { action: offer.action, fields: offer.fields, emailName, label: caption };
}

function registrationLink(raw: string, base: URL) {
  if (typeof raw !== "string" || !/^https:\/\//i.test(raw) || /[\u0000-\u0020\u007f]/.test(raw)) return null;
  const page = operationURL(raw, base, "/member.php", { mod: "register" });
  if (!page || page.searchParams.size !== (page.searchParams.has("mobile") ? 4 : 3) ||
      (page.searchParams.has("mobile") && page.searchParams.get("mobile") !== "no")) return null;
  const hash = page.searchParams.get("hash");
  if (!hash || !/^[a-zA-Z0-9+/_=-]{8,512}$/.test(hash)) return null;
  // Stock links interpolate the address, so a literal plus belongs to the address.
  const rawEmail = page.search.slice(1).split("&").find((part) => part.startsWith("email="))?.slice(6);
  try {
    const email = rawEmail && decodeURIComponent(rawEmail);
    return email && email.length <= 254 && emailAddress.test(email) ? { page, hash, email } : null;
  } catch {
    return null;
  }
}

function registrationImage(form: Element): { hash: string } | null {
  const scripts = descendants(form, (node) => node.tagName === "script").map((node) => children(node).map(text).join(""));
  const placeholders = descendants(form, (node) => /^(?:seccode_|secqaa_)/.test(attr(node, "id")));
  if (scripts.some((script) => /\bupdatesecqaa\b/.test(script))) return null;
  const relevant = scripts.filter((script) => /\bupdateseccode\b/.test(script));
  if (!relevant.length && !placeholders.length) return { hash: "" };
  const match = relevant.length === 1 &&
    /^\s*updateseccode\('(c\w+)',\s*'(?:\\['\\]|[^\\'\r\n])*',\s*'member::register'\);\s*$/.exec(relevant[0]!);
  if (!match || placeholders.length !== 1 || placeholders[0]!.tagName !== "span" ||
      attr(placeholders[0]!, "id") !== `seccode_${match[1]}` || hiddenInMarkup(placeholders[0]!)) return null;
  return { hash: match[1]! };
}

function continuationForm(body: string, link: NonNullable<ReturnType<typeof registrationLink>>) {
  const offer = registrationMarkup(body, link.page);
  if (!offer || offer.fields.has("handlekey") || offer.fields.get("hash") !== link.hash) return null;
  const activeInputs = new Set<string>();
  const credentials = new Map<string, { name: string; caption: string; value: string }>();
  let ruleHash = "";
  let rules = "";
  for (const node of offer.visible) {
    const name = token(attr(node, "id"));
    const caption = offeredLabel(offer.form, name);
    const declared = attr(node, "name");
    const kind = attr(node, "type") || "text";
    const value = attr(node, "value");
    if (!name || !caption || (declared && declared !== name) || reservedRegistrationInputs.has(name) || activeInputs.has(name))
      return null;
    activeInputs.add(name);
    if (name === "agreebbrule" && declared === name && kind === "checkbox" && token(value)) {
      const layer = descendants(offer.doc, (child) => attr(child, "id") === "layer_bbrule");
      const rule = layer.length === 1 ? descendants(layer[0]!, (child) => hasClass(child, "c")) : [];
      if (rule.length !== 1 || descendants(rule[0]!, (child) => ["a", "img", "iframe", "video"].includes(child.tagName)).length)
        return null;
      rules = label(rule[0]);
      if (!rules) return null;
      ruleHash = value;
      continue;
    }

    const word = caption.replace(/\s*[:：]$/, "");
    const field = name === "regmessage" && declared === name && kind === "text" ? "review" :
      usernameLabels.has(word) && kind === "text" ? "username" :
      passwordLabels.has(word) && kind === "password" ? "password" :
      confirmLabels.has(word) && kind === "password" ? "confirm" :
      emailLabels.has(caption) && ["text", "email"].includes(kind) ? "email" : null;
    const required = attrPresent(node, "required");
    if (!field || credentials.has(field) || name === "agreebbrule" ||
        (name === "regmessage" && field !== "review") || (field !== "email" && !required) ||
        (field === "email" ? value !== link.email : Boolean(value))) return null;
    credentials.set(field, { name, caption, value });
  }
  const username = credentials.get("username");
  const password = credentials.get("password");
  const confirm = credentials.get("confirm");
  const email = credentials.get("email");
  const review = credentials.get("review");
  const image = registrationImage(offer.form);
  if (!username || !password || !confirm || !image) return null;
  offer.action.searchParams.set("handlekey", "register");
  return { action: offer.action, fields: offer.fields, username, password, confirm, email, review, ruleHash, rules, image: image.hash };
}

const callbackArguments =
  /succeedhandle_sendregister\('((?:\\['\\]|[^\\'\r\n])*)',\s*'((?:\\['\\]|[^\\'\r\n])*)',\s*\{'bbname':'((?:\\['\\]|[^\\'\r\n])+)'\}\);/;

function registrationCallback(response: HostResponse, handler: "sendregister" | "register") {
  if (response.status !== 200 || !/^(?:text|application)\/xml(?:\s*;|$)/i.test(response.contentType)) return null;
  const fragment = unwrap(response.body);
  if (fragment === response.body) return null;
  const doc = fragmentFrom(fragment);
  const callbacks = descendants(doc, (node) => node.tagName === "script" && attr(node, "reload") === "1");
  if (callbacks.length !== 1) return null;
  const code = children(callbacks[0]!).map(text).join("");
  const successes = [...code.matchAll(/\bsucceedhandle_\w+\(/g)];
  const errors = [...code.matchAll(/\berrorhandle_\w+\(/g)];
  if (!successes.length && errors.length === 1 && errors[0]![0] === `errorhandle_${handler}(` &&
      new RegExp(`errorhandle_${handler}\\('\\S`).test(code)) return { kind: "refused" } as const;
  return !errors.length && successes.length === 1 && successes[0]![0] === `succeedhandle_${handler}(`
    ? { kind: "callback", code } as const
    : null;
}

function registrationReceipt(response: HostResponse, page: URL): RegistrationEmailResult {
  const decoded = registrationCallback(response, "sendregister");
  if (!decoded || decoded.kind === "refused") return decoded ?? uncertain;
  const match = callbackArguments.exec(decoded.code);
  if (!match) return uncertain;
  const [, destination, message, site] = match;
  const forward = destination && safeURL(destination, page.href);
  if (!forward || forward.origin !== page.origin) return uncertain;
  const captions = [
    `Thank you for registering ${site},the system has sent you an email with a registration address, hurry to log in to your email to get the registration link for the next step of registration`,
    `感谢您注册 ${site}，系统给您发送了一封带有注册地址的邮件，快去登录邮箱获取注册链接进行下一步注册吧`,
    `感謝您註冊 ${site}，系統給您發送了一封帶有註冊地址的郵件，快去登錄郵箱獲取註冊鏈接進行下一步註冊吧`,
  ];
  const normalize = (value: string) => value.replace(/\s+/g, " ").replace(/([,，]) +/g, "$1").trim();
  return captions.some((caption) => normalize(caption) === normalize(message!))
    ? { kind: "registration-email-acknowledged" }
    : uncertain;
}

function creationReceipt(response: HostResponse, page: URL, expectedName: string) {
  const decoded = registrationCallback(response, "register");
  if (!decoded || decoded.kind === "refused") return decoded ?? uncertain;
  const match = /succeedhandle_register\('((?:\\['\\]|[^\\'\r\n])*)',\s*'(?:\\['\\]|[^\\'\r\n])+',\s*\{'bbname':'(?:\\['\\]|[^\\'\r\n])+','username':'((?:\\['\\]|[^\\'\r\n])+)',\s*'usergroup':'(?:\\['\\]|[^\\'\r\n])+','uid':'([1-9]\d*)'\}\);/.exec(decoded.code);
  if (!match) return uncertain;
  const [, destination, name, id] = match;
  const forward = destination && safeURL(destination, page.href);
  if (!forward || forward.origin !== page.origin || name !== expectedName) return uncertain;
  return { kind: "receipt", identity: { kind: "member", id: id!, name: expectedName } } as const;
}

type Pending =
  | { kind: "email"; form: RegistrationEmailForm; expected: string; offer: NonNullable<ReturnType<typeof registrationForm>> }
  | { kind: "continuation"; form: RegistrationContinuationForm; expected: string; offer: NonNullable<ReturnType<typeof continuationForm>> };

type RegistrationRequest = (
  url: URL, expected: string, body?: URLSearchParams, referer?: string,
) => Promise<AccountFailure | { kind: "response"; response: HostResponse }>;

export function nativeRegistration(base: URL, session: () => string | null, request: RegistrationRequest) {
  const page = new URL("/member.php?mod=register", base);
  const settings = new URL("/home.php?mod=spacecp", base);
  const browser = (destination: URL) => ({ kind: "browser", reason: "other-check", destination: destination.href } as const);
  let active: Pending | undefined;
  let generation = 0;
  let sending = false;
  async function load(destination: URL) {
    if (sending) return { kind: "unavailable" } as const;
    active = undefined;
    const current = ++generation;
    const expected = session();
    if (!expected) return { kind: "session-changed" } as const;
    const loaded = await request(destination, expected);
    if (loaded.kind !== "response") return loaded;
    if (current !== generation || session() !== expected) return { kind: "session-changed" } as const;
    if (loaded.response.status === 429) return { kind: "rate-limited" } as const;
    if (classifyReadFailure(loaded.response)?.kind === "site-challenge") return browser(destination);
    if (loaded.response.status !== 200) return { kind: "unavailable" } as const;
    return { kind: "page", expected, current, body: loaded.response.body } as const;
  }
  return {
    async openNativeRegistration(): Promise<RegistrationEmailOpenResult> {
      const loaded = await load(page);
      if (loaded.kind !== "page") return loaded;
      if (loaded.current !== generation || session() !== loaded.expected) return { kind: "session-changed" };
      const offer = registrationForm(loaded.body, page);
      if (!offer) return browser(page);
      const form = Object.freeze({ kind: "registration-email-form" as const, label: offer.label });
      active = { kind: "email", form, expected: loaded.expected, offer };
      return form;
    },
    async requestNativeRegistrationEmail(form: RegistrationEmailForm, email: string, confirmed: boolean): Promise<RegistrationEmailResult> {
      if (confirmed !== true) return { kind: "not-confirmed" };
      if (active?.kind !== "email" || active.form !== form || typeof email !== "string" || email.length > 254 || !emailAddress.test(email))
        return { kind: "invalid" };
      const { expected, offer } = active;
      active = undefined;
      if (session() !== expected) return { kind: "session-changed" };
      const body = new URLSearchParams([...offer.fields, [offer.emailName, email]]);
      sending = true;
      try {
        const submitted = await request(offer.action, expected, body, page.href);
        return submitted.kind === "response" ? registrationReceipt(submitted.response, page) : { kind: "uncertain" };
      } finally {
        sending = false;
      }
    },
    async openNativeRegistrationContinuation(destination: string): Promise<RegistrationContinuationResult> {
      const link = registrationLink(destination, base);
      if (!link) return { kind: "invalid" };
      const loaded = await load(link.page);
      if (loaded.kind !== "page") return loaded;
      if (loaded.current !== generation || session() !== loaded.expected) return { kind: "session-changed" };
      const offer = continuationForm(loaded.body, link);
      if (!offer) return browser(link.page);
      const form = Object.freeze({
        kind: "registration-continuation-form" as const, usernameLabel: offer.username.caption,
        needsVerificationImage: Boolean(offer.image),
        ...(offer.rules && { rules: offer.rules }),
        ...(offer.review && { reviewMessageLabel: offer.review.caption }),
      });
      active = { kind: "continuation", form, expected: loaded.expected, offer };
      return form;
    },
    registrationVerificationImage(form: RegistrationContinuationForm):
      AccountFailure | { kind: "no-image" } | { kind: "verification-image"; destination: string; session: string } {
      if (active?.kind !== "continuation" || active.form !== form) return { kind: "invalid" };
      if (session() !== active.expected) return { kind: "session-changed" };
      if (!active.offer.image) return { kind: "no-image" };
      const image = new URL("/misc.php?mod=seccode", base);
      image.searchParams.set("update", String(Date.now()));
      image.searchParams.set("idhash", active.offer.image);
      return { kind: "verification-image", destination: image.href, session: active.expected };
    },
    async submitNativeRegistration(form: RegistrationContinuationForm, credentials: RegistrationCredentials, confirmed: boolean): Promise<RegistrationSubmitResult> {
      if (confirmed !== true) return { kind: "not-confirmed" };
      if (active?.kind !== "continuation" || active.form !== form || !credentials) return { kind: "invalid" };
      const { expected, offer } = active;
      const { username, password, agreeToRules, verificationCode, reviewMessage } = credentials;
      if (typeof username !== "string" || !username || username.trim() !== username || /[\x00-\x1f\x7f]/.test(username) ||
          typeof password !== "string" || !password || /[\x00\r\n]/.test(password) ||
          (offer.ruleHash && agreeToRules !== true) ||
          (offer.image && !token(verificationCode)) ||
          (offer.review && (typeof reviewMessage !== "string" || !reviewMessage.trim() || reviewMessage.includes("\0"))))
        return { kind: "invalid" };
      active = undefined;
      if (session() !== expected) return { kind: "session-changed" };
      const body = new URLSearchParams([...offer.fields]);
      body.set(offer.username.name, username);
      body.set(offer.password.name, password);
      body.set(offer.confirm.name, password);
      if (offer.email) body.set(offer.email.name, offer.email.value);
      if (offer.review) body.set(offer.review.name, reviewMessage!);
      if (offer.ruleHash) body.set("agreebbrule", offer.ruleHash);
      if (offer.image) {
        body.set("seccodehash", offer.image);
        body.set("seccodemodid", "member::register");
        body.set("seccodeverify", verificationCode!);
      }
      sending = true;
      try {
        const submitted = await request(offer.action, expected, body, page.href);
        if (submitted.kind !== "response") return uncertain;
        const receipt = creationReceipt(submitted.response, page, username);
        if (receipt.kind !== "receipt") return receipt;
        const loaded = await request(settings, expected);
        const viewer = loaded.kind === "response" && loaded.response.status === 200
          ? nativeIdentity(loaded.response.body, base)
          : null;
        if (viewer && viewer !== "0" && viewer !== receipt.identity.id) return uncertain;
        return {
          kind: viewer === receipt.identity.id ? "registration-created" : "registration-account-reported",
          identity: receipt.identity,
        };
      } finally {
        sending = false;
      }
    },
  };
}
