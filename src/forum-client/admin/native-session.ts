import {
  attr, controlDisabled, descendants, documentFrom, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node,
} from "../html.js";
import type { NoticeSession } from "../notice-transport.js";
import { safeURL } from "../routes.js";
import {
  byId, changed, direct, invalid, malformed, named, one, onlyKnownControls, stale, unbound, type NativeAdminPanel,
} from "./native-panel.js";
import type { HostResponse } from "../types.js";
import type { AdminCredentials, AdminFailure, NativeAdminAccess, NativeAdminClosed, NativeAdminLogin } from "./types.js";

interface LoginForm {
  readonly offer: NativeAdminLogin;
  readonly action: URL;
  readonly fields: Readonly<Record<string, string>>;
}

interface PreparedLogin {
  readonly entry: URL;
  readonly owner: NoticeSession;
  readonly form: LoginForm;
  used: boolean;
}

function loginQuery(entry: URL) {
  // X5 removes the outer query when it contains an explicit platform. With
  // the normal forum link (?app=admin), it keeps that query as the inner one.
  return entry.searchParams.has("platform") ? "" : entry.search.slice(1);
}

function actionURL(entry: URL) {
  const expected = new URL(entry.href);
  expected.search = `?app=admin&platform=system?${loginQuery(entry)}`;
  return expected;
}

function input(form: Element, name: string, type: string) {
  const control = named(form, name);
  return control?.tagName === "input" && attr(control, "type") === type && !controlDisabled(control) &&
    !control.attrs.some(({ name }) => name === "readonly") ? control : null;
}

function optionsOf(select: Element | undefined) {
  if (select?.tagName !== "select" || hiddenInMarkup(select) || controlDisabled(select) ||
    select.attrs.some(({ name }) => name === "multiple")) return null;
  const entries = [];
  const seen = new Set<string>();
  for (const option of direct(select)) {
    const value = attr(option, "value");
    const label = visibleLabel(option);
    if (option.tagName !== "option" || controlDisabled(option) || !value || !label || seen.has(value)) return null;
    seen.add(value);
    entries.push({ value, label });
  }
  return entries;
}

function loginPageRefusal(doc: Node): AdminFailure | null {
  const box = one(descendants(doc, (node) => node.tagName === "div" && hasClass(node, "loginbox") && !hiddenInMarkup(node)));
  const notice = visibleLabel(box);
  if (notice === "Admin CP (or this operation) is not available for the current account Please log in again with an account that has permission")
    return { kind: "refused", code: "admin_noperm" };
  if (notice.startsWith("You are not logged in Login When the webmaster requires mandatory login"))
    return { kind: "refused", code: "admin_login" };
  if (notice === "Due to too many failed login attempts, this login request has been rejected. Please try again in 15 minutes.")
    return { kind: "refused", code: "admin_locked" };
  const time = /^Your admin panel has been locked! Please revisit the admin CP after (\d{1,8}) seconds\.$/.exec(notice);
  return time ? { kind: "refused", code: "admin_locked", retryAfter: Number(time[1]) } : null;
}

function loginForm(doc: Node, entry: URL, owner: NoticeSession): LoginForm | AdminFailure {
  const form = byId(doc, "loginform");
  if (!form) return loginPageRefusal(doc) ?? malformed;
  const action = actionURL(entry);
  if (form.tagName !== "form" || !hasClass(form, "loginbox") || hiddenInMarkup(form) ||
    attr(form, "name") !== "login" || attr(form, "method") !== "post" || attr(form, "onsubmit") ||
    attr(form, "target") || attr(form, "enctype") || safeURL(attr(form, "action"), entry.href)?.href !== action.href ||
    descendants(doc, (node) => node.tagName === "base" || attr(node, "form") === "loginform" || attr(node, "id") === "frameuinfo").length) return malformed;

  const fields: Record<string, string> = {};
  const recognized = new Set<Element>();
  for (const name of ["sid", "frames", "formhash", "qrcodeReturnCode"]) {
    const field = input(form, name, "hidden");
    if (!field) return malformed;
    fields[name] = attr(field, "value");
    recognized.add(field);
  }
  if (!/^[\w-]{0,128}$/.test(fields.sid!) || fields.frames !== "yes" || !/^\w{1,128}$/.test(fields.formhash!) || fields.qrcodeReturnCode !== "") return malformed;

  if (!named(form, "admin_password") && byId(doc, "qrcodebox") && onlyKnownControls(form, recognized))
    return { kind: "refused", code: "admin_challenge" };
  const loginName = input(form, "admin_username", "text");
  const password = input(form, "admin_password", "password");
  const answer = input(form, "admin_answer", "text");
  const submit = one(descendants(form, (node) => node.tagName === "button" && attr(node, "type") === "submit"));
  if (!loginName || !hiddenInMarkup(loginName) || attr(loginName, "id") !== "admin_username" || attr(loginName, "value") ||
    !password || attr(password, "value") || hiddenInMarkup(password) || !answer || attr(answer, "value") ||
    !submit || attr(submit, "name") || controlDisabled(submit) || !visibleLabel(submit)) return malformed;
  [loginName, password, answer, submit].forEach((node) => recognized.add(node));
  fields.admin_username = "";

  const accountSelect = named(form, "admin_type");
  let username: string;
  if (accountSelect) {
    const accountOptions = optionsOf(accountSelect);
    if (accountOptions?.length !== 2 || accountOptions[0]?.value !== owner.memberId || accountOptions[1]?.value !== "0" ||
      direct(accountSelect)[1]?.attrs.some(({ name }) => name === "selected")) return malformed;
    username = accountOptions[0].label;
    if (text(direct(accountSelect)[0]) !== username) return malformed;
    fields.admin_type = owner.memberId;
    recognized.add(accountSelect);
  } else {
    const heading = one(direct(form).filter((node) => node.tagName === "h1"));
    username = visibleLabel(heading);
    if (!username || text(heading) !== username) return malformed;
  }

  const select = named(form, "admin_questionid");
  const choices = optionsOf(select);
  if (!select || attr(select, "id") !== "questionid" || !choices || choices.length < 2 || choices[0]?.value !== "0" ||
    choices.slice(1).some(({ value }) => !/^[1-7]$/.test(value))) return malformed;
  recognized.add(select);
  if (!onlyKnownControls(form, recognized)) return malformed;

  const hint = choices[0].label;
  const securityQuestion = hint === "No Security Question" || hint === "无安全提问" ? "optional" : hint === "Required" ? "required" : "unknown";
  const questions = Object.freeze(choices.slice(1).map(({ value, label }) => Object.freeze({ id: Number(value), label })));
  const offer = Object.freeze({ kind: "native-admin-login" as const, memberId: owner.memberId, username, securityQuestion, questions });
  return { offer, action, fields };
}

function matchesTerms(before: LoginForm, after: LoginForm) {
  return before.action.href === after.action.href && before.fields.admin_type === after.fields.admin_type &&
    JSON.stringify(before.offer) === JSON.stringify(after.offer);
}

function redirectReceipt(reply: HostResponse, from: URL, destinations: readonly string[]) {
  if (![301, 302, 303].includes(reply.status) && !(reply.redirect === "opaque" && reply.status === 0)) return false;
  const locations = Object.entries(reply.headers ?? {}).filter(([name]) => name.toLowerCase() === "location");
  if (!locations.length) return true;
  const value = locations.length === 1 ? locations[0]?.[1] : undefined;
  const location = typeof value === "string" ? value : value?.length === 1 ? value[0] : undefined;
  return typeof location === "string" && destinations.some((destination) =>
    safeURL(location, from.href)?.href === new URL(destination, from.href).href);
}

function loginRedirects(entry: URL) {
  const query = loginQuery(entry);
  const returnQuery = query ? `${query}&frames=yes` : "frames=yes";
  return [entry.href, `?app=admin&platform=system?${returnQuery}`,
    ...(entry.pathname === "/admin.php" ? [`?platform=system?${returnQuery}`] : [])];
}

function credentialFields(offer: NativeAdminLogin, credentials: AdminCredentials) {
  const password = credentials?.password;
  const question = credentials?.question;
  if (typeof password !== "string" || !password || /[\0\r\n]/.test(password)) return null;
  if (!question && offer.securityQuestion !== "optional") return null;
  if (question && (!offer.questions.some(({ id }) => id === question.id) ||
    typeof question.answer !== "string" || !question.answer || /[\0\r\n]/.test(question.answer))) return null;
  return {
    admin_password: password,
    admin_questionid: String(question?.id ?? 0),
    admin_answer: question?.answer ?? "",
  };
}

function directRefusal(answer: HostResponse): AdminFailure | null {
  if (answer.redirect !== "none") return null;
  if (answer.status === 401) return { kind: "refused", code: "admin_login" };
  if (answer.status === 403) return { kind: "refused", code: "admin_noperm" };
  if (answer.status === 429) return { kind: "refused", code: "busy" };
  return null;
}

export function createNativeAdminSessions(panel: NativeAdminPanel): {
  readNativeAdminSession(url: string): Promise<NativeAdminAccess | NativeAdminLogin | AdminFailure>;
  openNativeAdminSession(offer: NativeAdminLogin, credentials: AdminCredentials, approved: boolean): Promise<NativeAdminAccess | AdminFailure | { readonly kind: "stale" }>;
  closeNativeAdminSession(access: NativeAdminAccess, approved: boolean): Promise<NativeAdminClosed | AdminFailure | { readonly kind: "stale" }>;
} {
  const offers = new WeakMap<NativeAdminLogin, PreparedLogin>();
  async function readNativeAdminSession(url: string) {
    const entry = panel.entryURL(url);
    if (!entry) return invalid;
    const owner = panel.owner();
    if (!owner) return { kind: "refused", code: "admin_login" } as const;
    const page = await panel.request(entry, owner, undefined, true);
    if ("kind" in page) return page;
    const scope = await panel.scopeFrom(page.doc, entry, owner);
    if (!panel.current(owner)) return changed;
    if (scope) return panel.grant(scope);
    const form = loginForm(page.doc, entry, owner);
    if ("kind" in form) return form;
    const problem = await panel.verifyForumIdentity(entry, owner, form.offer.username);
    if (problem) return problem;
    offers.set(form.offer, { entry, owner, form, used: false });
    return form.offer;
  }

  async function openNativeAdminSession(offer: NativeAdminLogin, credentials: AdminCredentials, approved: boolean) {
    if (approved !== true) return { kind: "not-confirmed" } as const;
    const prepared = offers.get(offer);
    if (!prepared) return invalid;
    if (prepared.used) return stale;
    const { entry, owner, form } = prepared;
    const submission = credentialFields(offer, credentials);
    if (!submission) return invalid;
    if (!panel.current(owner)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" } as const;
    prepared.used = true;
    const uncertain = { kind: "uncertain", operation: "native-admin-login" } as const;
    try {
      const page = await panel.request(entry, owner, undefined, true);
      if ("kind" in page) return page.kind === "session-changed" ? page : stale;
      const fresh = loginForm(page.doc, entry, owner);
      if ("kind" in fresh || !matchesTerms(form, fresh)) return stale;
      const problem = await panel.verifyForumIdentity(entry, owner, offer.username);
      if (problem) return problem.kind === "session-changed" || problem === unbound ? problem : stale;
      if (!panel.separateCookieBound(owner)) return unbound;
      const result = await panel.exchange(fresh.action, owner, {
        method: "POST", effect: true, fresh: true, session: owner,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...fresh.fields, ...submission }).toString(),
      });
      const after = panel.renewAuthorization(owner);
      if (!after || "kind" in result) return uncertain;
      const { answer } = result;
      const refused = directRefusal(answer);
      if (refused) return refused;
      if (answer.redirect === "none" && answer.status === 200 && /^text\/html\b/i.test(answer.contentType)) {
        const doc = documentFrom(answer.body);
        const prompt = loginForm(doc, entry, after);
        if (!("kind" in prompt) && matchesTerms(form, prompt)) return { kind: "refused", code: "admin_login" } as const;
        if ("kind" in prompt && prompt.kind === "refused") return prompt;
        const presented = await panel.scopeFrom(doc, entry, after);
        if (!presented || presented.username !== offer.username || presented.dispatch.style !== "x5") return uncertain;
      } else if (!redirectReceipt(answer, fresh.action, loginRedirects(entry))) {
        return uncertain;
      }
      const checked = await panel.request(entry, after, undefined, true);
      if ("kind" in checked) return uncertain;
      const scope = await panel.scopeFrom(checked.doc, entry, after);
      return scope?.username === offer.username && scope.dispatch.style === "x5" && scope.dispatch.url.pathname === entry.pathname
        ? panel.grant(scope) : uncertain;
    } finally {
      panel.endWrite();
    }
  }

  async function closeNativeAdminSession(access: NativeAdminAccess, approved: boolean) {
    if (approved !== true) return { kind: "not-confirmed" } as const;
    const scope = panel.scopeFor(access);
    if (!scope || scope.dispatch.style !== "x5" || scope.dispatch.url.pathname !== scope.entry.pathname) return invalid;
    const { entry, session, username, dispatch } = scope;
    if (!panel.current(session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" } as const;
    const uncertain = { kind: "uncertain", operation: "native-admin-logout" } as const;
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(session) ? stale : changed;
      const result = await panel.exchange(dispatch.url, session, {
        method: "GET", effect: true, fresh: true, session, headers: {},
      });
      const after = panel.renewAuthorization(session);
      if (!after || "kind" in result || !redirectReceipt(result.answer, dispatch.url, ["./index.php"])) return uncertain;
      const checked = await panel.request(entry, after, undefined, true);
      if ("kind" in checked) return uncertain;
      const prompt = loginForm(checked.doc, entry, after);
      const loginRequired = "kind" in prompt ? prompt.kind === "refused" && prompt.code === "admin_challenge" : prompt.offer.username === username;
      if (!loginRequired || await panel.verifyForumIdentity(entry, after, username)) return uncertain;
      return { kind: "native-admin-closed", memberId: after.memberId } as const;
    } finally {
      panel.endWrite();
    }
  }

  return { readNativeAdminSession, openNativeAdminSession, closeNativeAdminSession };
}
