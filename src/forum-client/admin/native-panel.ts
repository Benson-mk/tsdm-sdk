import { nativeIdentity } from "../account-forms.js";
import { documentFrom, attr, children, controlDisabled, descendants, element, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import type { NoticeSession } from "../notice-transport.js";
import { targetQuery } from "./groups.js";
import type { AdminFailure, AdminMemberLookup, NativeAdminAccess, NativeAdminClientOptions, NativeAdminRequest } from "./types.js";

export const invalid = { kind: "invalid-input" } as const;
export const malformed = { kind: "invalid-response" } as const;
export const changed = { kind: "session-changed" } as const;
export const unbound = { kind: "refused", code: "admin_identity_unverified" } as const;
export const stale = { kind: "stale" } as const;
export const memberIdPattern = /^[1-9]\d{0,17}$/;
const adminPaths = ["/", "/index.php", "/admin.php"];
const controls = ["input", "textarea", "button", "select", "object"];
const refusals = new Map([
  ["Sorry, you do not have permission to use this feature", "admin_noperm"],
  ["抱歉，您无权使用此功能", "admin_noperm"],
  ["Specified user does not exist", "member"],
  ["指定用户不存在", "member"],
  ["Users with split tables cannot edit credits", "archived"],
  ["已优化的用户将不能编辑积分", "archived"],
  ["This user is the site founder. You cannot change the user group of this user", "founder"],
  ["该用户是站点创始人，您不能更改该用户的所属用户组", "founder"],
  ["Expired user group is the same as the user's current user group", "expgroup_same"],
  ["过期用户组和用户当前所属用户组相同", "expgroup_same"],
  ["You have set too many extended user groups, exceeding the system allowed storage capacity", "extgroups_toomany"],
  ["您设置了过多的扩展用户组，已超出系统允许的存储容量", "extgroups_toomany"],
]);
export const one = (nodes: Element[]): Element | undefined => nodes.length === 1 ? nodes[0]! : undefined;
export const direct = (node: Node): Element[] => children(node).filter(element);
export const byId = (node: Node, id: string): Element | undefined => one(descendants(node, (child) => attr(child, "id") === id));
export const named = (node: Node, name: string): Element | undefined => one(descendants(node, (child) => controls.includes(child.tagName) && attr(child, "name") === name));

interface PanelRoute {
  url: URL;
  style: "x5" | "legacy";
  params: URLSearchParams;
}

export interface Scope {
  entry: URL;
  dispatch: PanelRoute;
  session: NoticeSession;
  username: string;
}

function panelRoute(raw: string, base: URL): PanelRoute | null {
  const url = raw && safeURL(raw, base.href);
  if (!url || url.origin !== base.origin || url.hash || !adminPaths.includes(url.pathname)) return null;
  const params = new URLSearchParams(url.search);
  if (new Set(params.keys()).size !== params.size) return null;
  if (url.pathname === "/admin.php" && !params.has("app") && !params.has("platform")) return { url, style: "legacy", params };
  if ((params.get("app") !== "admin" && !(url.pathname === "/admin.php" && !params.has("app"))) || params.has("action")) return null;
  const rawPlatform = params.get("platform");
  const platform = rawPlatform === null ? null : /^system(?:\?(?:action=([a-z]+))?)?$/.exec(rawPlatform);
  if (rawPlatform !== null && !platform) return null;
  params.delete("app");
  params.delete("platform");
  if (platform?.[1]) params.set("action", platform[1]);
  return { url, style: "x5", params };
}

function panelViewer(doc: Node, entry: URL, session: NoticeSession): (Omit<Scope, "entry" | "session"> & { needsForumIdentity: boolean }) | null {
  const info = byId(doc, "frameuinfo");
  const menu = byId(doc, "frameuinfo_menu");
  const frame = byId(doc, "main");
  const navigation = byId(doc, "leftmenu");
  if (!info || !menu || !frame || !navigation || navigation.tagName !== "ul" || frame.tagName !== "iframe" ||
    attr(frame, "name") !== "main" || !hasClass(frame, "mainframe") || hiddenInMarkup(info)) return null;
  const greeting = one(direct(info).filter((node) => node.tagName === "p" && hasClass(node, "greet")));
  const name = greeting && one(direct(greeting).filter((node) => node.tagName === "em"));
  const username = visibleLabel(name);
  const avatar = one(direct(info).filter((node) => node.tagName === "img" && hasClass(node, "avt") && hasClass(node, "user_avatar")));
  if (!username || !avatar || hiddenInMarkup(avatar)) return null;
  const ids = new Set([attr(avatar, "data-uid")].filter(Boolean));
  const sources = [attr(avatar, "src"), attr(avatar, "data-src")].filter(Boolean).map(raw => safeURL(raw, entry.href));
  const urls = sources.map(source => source ? new URL(source) : null);
  let staticIdentity = false;
  for (const url of urls) {
    if (url?.origin !== entry.origin) continue;
    const staticPath = /^\/data\/avatar\/(\d{3})\/(\d{2})\/(\d{2})\/(\d{2})_avatar_middle\.jpg$/.exec(url.pathname);
    if (staticPath) {
      if (url.search || url.hash || urls.length !== 1 || ids.size || !hasClass(avatar, "_avt") ||
        !attr(avatar, "data-src") || text(name) !== username) return null;
      const uid = staticPath.slice(1).join("").replace(/^0+/, "");
      if (!memberIdPattern.test(uid)) return null;
      ids.add(uid);
      staticIdentity = true;
    } else if (/\/(?:avatar\.php|avatar\/?)$/.test(url.pathname)) {
      const uid = url.searchParams.getAll("uid");
      if (uid.length !== 1 || !uid[0] || !memberIdPattern.test(uid[0])) return null;
      ids.add(uid[0]);
    }
  }
  if (ids.size && (ids.size !== 1 || !ids.has(session.memberId))) return null;
  const needsForumIdentity = ids.size === 0 || staticIdentity;
  if (!ids.size && (text(name) !== username || !urls.length || urls.some(url =>
    !url || url.origin !== entry.origin || url.search || url.hash || !/\/data\/avatar\/noavatar\.svg$/.test(url.pathname)))) return null;
  const logout = one(descendants(menu, (node) => node.tagName === "a" && hasClass(node, "dzlogout") && attr(node, "target") === "_top"));
  const dispatch = logout && panelRoute(attr(logout, "href"), entry);
  if (!dispatch || dispatch.params.size !== 1 || dispatch.params.get("action") !== "logout" ||
    (needsForumIdentity && dispatch.style !== "x5")) return null;
  return { username, dispatch, needsForumIdentity };
}

function panelRefusal(doc: Node, allowLogin: boolean): AdminFailure | null {
  const login = byId(doc, "loginform");
  if (!allowLogin && login?.tagName === "form") return { kind: "refused", code: "admin_login" };
  const root = byId(doc, "cpcontainer");
  const box = root && one(descendants(root, (node) => hasClass(node, "infobox") && !hiddenInMarkup(node)));
  const title = box && one(direct(box).filter((node) => node.tagName === "h4" && hasClass(node, "infotitle3")));
  const code = refusals.get(visibleLabel(title));
  return code ? { kind: "refused", code } : null;
}

export function samePanelAction(raw: string, scope: Scope) {
  const route = panelRoute(raw, scope.dispatch.url);
  return route?.style === scope.dispatch.style && route.url.pathname === scope.dispatch.url.pathname ? route : null;
}

export function exactAction(raw: string, scope: Scope, query: Record<string, string>) {
  const route = samePanelAction(raw, scope);
  return route && route.params.size === Object.keys(query).length &&
    Object.entries(query).every(([key, value]) => route.params.get(key) === value) ? route.url : null;
}

export function panelActionRoute(dispatch: Scope["dispatch"], params: Record<string, string>) {
  const url = new URL(dispatch.url.href);
  const query = new URLSearchParams(params).toString();
  url.search = dispatch.style === "x5" ? `?app=admin&platform=system?${query}` : `?${query}`;
  return url;
}

export function memberEditorRoute(dispatch: Scope["dispatch"], operation: "credit" | "group" | "ban", memberId: string) {
  return panelActionRoute(dispatch, { action: "members", operation, uid: memberId });
}

export function memberEditorIdentity(doc: Node, scope: Scope) {
  const root = byId(doc, "cpcontainer");
  if (!root || hiddenInMarkup(root)) return null;
  const headings = descendants(root, (node) => node.tagName === "h3" && !hiddenInMarkup(node));
  const identities = headings.flatMap((heading) => direct(heading).flatMap((node) => {
    if (node.tagName !== "a" || !hasClass(node, "parent") || hiddenInMarkup(node)) return [];
    const route = samePanelAction(attr(node, "href"), scope);
    if (route?.params.get("action") !== "members" || route.params.get("operation") !== "edit") return [];
    const memberId = route.params.get("uid");
    const username = visibleLabel(node);
    return [route.params.size === 3 && memberId && memberIdPattern.test(memberId) && username
      ? { memberId, username } : null];
  }));
  return identities.length === 1 ? identities[0] ?? null : null;
}

function memberEditorForm(doc: Node, scope: Scope, query: Record<string, string>) {
  const form = byId(doc, "cpform");
  const formParent = form?.parentNode;
  if (!form || !formParent || !hasClass(formParent, "cpcontainer") ||
    form.tagName !== "form" || attr(form, "method").toLowerCase() !== "post" || hiddenInMarkup(form) ||
    attr(form, "onsubmit") || attr(form, "target") || attr(form, "enctype") || descendants(doc, (node) => attr(node, "form") === "cpform").length) return null;
  const action = exactAction(attr(form, "action"), scope, query);
  return action ? { form, action } : null;
}

export function editorTarget(doc: Node, scope: Scope, memberId: string, operation: "credit" | "group" | "ban"):
  { username: string; form: Element; action: URL } | null {
  const identity = memberEditorIdentity(doc, scope);
  if (identity?.memberId !== memberId) return null;
  const target = memberEditorForm(doc, scope, { action: "members", operation, ...(operation !== "ban" && { uid: memberId }) });
  return target ? { username: identity.username, ...target } : null;
}

export async function resolveMemberEditor(panel: NativeAdminPanel, scope: Scope, operation: "credit" | "group" | "ban",
  target: string | AdminMemberLookup): Promise<{ memberId: string; username?: string } | AdminFailure> {
  if (typeof target === "string")
    return memberIdPattern.test(target) ? { memberId: target } : invalid;
  const query = target && typeof target === "object" && !Array.isArray(target) ? targetQuery(target) : null;
  if (!query) return invalid;
  if (query.uid !== undefined)
    return memberIdPattern.test(query.uid) ? { memberId: query.uid } : invalid;
  const username = query.username;
  if (username === undefined) return invalid;
  const view = await panel.request(panelActionRoute(scope.dispatch, { action: "members", operation, username }), scope.session);
  if ("kind" in view) return view;
  const identity = memberEditorIdentity(view.doc, scope);
  if (!identity || identity.username.toLowerCase() !== username.toLowerCase()) return malformed;
  // The stock credit lookup renders the request's empty uid in its form.
  const uid = operation === "credit" ? "" : identity.memberId;
  return memberEditorForm(view.doc, scope, { action: "members", operation, ...(operation !== "ban" && { uid }) }) ? identity : malformed;
}

export function hiddenPanelFields(form: Element): { fields: Record<string, string>; known: Set<Element> } | null {
  const known = new Set<Element>();
  const fields: Record<string, string> = {};
  for (const name of ["formhash", "scrolltop", "anchor"]) {
    const field = named(form, name);
    if (!field || field.tagName !== "input" || attr(field, "type") !== "hidden" || controlDisabled(field)) return null;
    known.add(field);
    fields[name] = attr(field, "value");
  }
  if (!/^\w{1,128}$/.test(fields.formhash!) || fields.anchor || fields.scrolltop) return null;
  return { fields, known };
}

export function editorFields(form: Element, submitName: string): { fields: Record<string, string>; known: Set<Element> } | null {
  const hidden = hiddenPanelFields(form);
  if (!hidden) return null;
  const { fields, known } = hidden;
  const reason = named(form, "reason");
  const submit = named(form, submitName);
  const notify = descendants(form, (node) => node.tagName === "input" && attr(node, "type") === "radio" && attr(node, "name") === "reasonnotify");
  if (!reason || reason.tagName !== "textarea" || !submit || submit.tagName !== "input" || attr(submit, "type") !== "submit" || !attr(submit, "value") ||
    notify.length !== 2 || !notify.some((node) => attr(node, "value") === "0") || !notify.some((node) => attr(node, "value") === "1") ||
    [reason, submit, ...notify].some((node) => controlDisabled(node) || hiddenInMarkup(node) || node.attrs.some(({ name }) => name === "readonly"))) return null;
  [reason, submit, ...notify].forEach((node) => known.add(node));
  fields[submitName] = attr(submit, "value");
  return { fields, known };
}

export function onlyKnownControls(form: Element, known: Set<Element>) {
  return descendants(form, (node) => controls.includes(node.tagName)).every((node) =>
    known.has(node) && node.attrs.every(({ name }) => !name.startsWith("form")));
}

export function successReceipt(doc: Node, scope: Scope, memberId: string, operation: "credit" | "group", receipts: readonly string[]) {
  return panelSuccessReceipt(doc, scope, { action: "members", operation, uid: memberId }, receipts);
}

export function panelSuccessReceipt(doc: Node, scope: Scope, query: Record<string, string>, receipts: readonly string[]) {
  const root = byId(doc, "cpcontainer");
  const box = root && one(descendants(root, (node) => hasClass(node, "infobox") && !hiddenInMarkup(node)));
  if (!box || byId(doc, "cpform")) return false;
  const title = one(direct(box).filter((node) => node.tagName === "h4" && hasClass(node, "infotitle2")));
  const link = one(descendants(box, (node) => node.tagName === "a" && hasClass(node, "lightlink") && !!visibleLabel(node)));
  return receipts.includes(visibleLabel(title)) && !!link &&
    !!exactAction(attr(link, "href"), scope, query);
}

export function createNativeAdminPanel(options: NativeAdminClientOptions) {
  const origin = safeURL(options.origin);
  if (!origin || origin.origin !== options.origin || origin.port) throw new TypeError("A canonical HTTPS forum origin on port 443 is required.");
  const access = new WeakMap<NativeAdminAccess, Scope>();
  const sessionEpochs = new WeakMap<NoticeSession, number>();
  let epoch = 0;
  let writing = false;

  function bind(session: NoticeSession) {
    const binding = Object.freeze({ memberId: session.memberId, continuity: session.continuity });
    sessionEpochs.set(binding, epoch);
    return binding;
  }

  function owner() {
    const session = options.session();
    return session && memberIdPattern.test(session.memberId) && session.continuity ? bind(session) : null;
  }

  function current(session: NoticeSession) {
    const active = options.session();
    return sessionEpochs.get(session) === epoch && active?.memberId === session.memberId && active.continuity === session.continuity;
  }

  function separateCookieBound(session: NoticeSession) {
    return options.separateAdminCookieBound?.(session) === true;
  }

  function renewAuthorization(session: NoticeSession) {
    const continuing = current(session);
    epoch++;
    return continuing ? bind(session) : null;
  }

  function entryURL(raw: string) {
    const route = panelRoute(raw, origin!);
    return route && !route.params.size ? route.url : null;
  }

  async function exchange(url: URL, session: NoticeSession, spec: NativeAdminRequest):
    Promise<{ answer: Awaited<ReturnType<NativeAdminClientOptions["transport"]["request"]>> } | AdminFailure> {
    if (url.origin !== origin!.origin || url.hash) return invalid;
    if (!current(session)) return changed;
    const acp = adminPaths.includes(url.pathname);
    if (acp && !separateCookieBound(session)) return unbound;
    let answer;
    try { answer = await options.transport.request(url.href, spec); }
    catch { return current(session) ? { kind: "network" } as const : changed; }
    if (!current(session)) return changed;
    if (acp && !separateCookieBound(session)) return unbound;
    if (answer.redirect === "followed" || answer.url !== url.href) return malformed;
    return { answer };
  }

  async function htmlResponse(url: URL, spec: NativeAdminRequest, allowLogin: boolean): Promise<{ doc: Node; body: string } | AdminFailure> {
    const reply = await exchange(url, spec.session, spec);
    if ("kind" in reply) return reply;
    const { answer } = reply;
    if (answer.redirect !== "none") return malformed;
    if ([401, 403, 429].includes(answer.status))
      return { kind: "refused", code: answer.status === 401 ? "admin_login" : answer.status === 403 ? "admin_noperm" : "busy" };
    if (answer.status !== 200 || !/^text\/html\b/i.test(answer.contentType)) return malformed;
    const doc = documentFrom(answer.body);
    return panelRefusal(doc, allowLogin) ?? { doc, body: answer.body };
  }

  function request(url: URL, session: NoticeSession, body?: string, allowLogin = false) {
    const spec: NativeAdminRequest = body === undefined
      ? { method: "GET", fresh: true, session, effect: adminPaths.includes(url.pathname), headers: {} }
      : { method: "POST", fresh: true, session, effect: true, body, headers: { "Content-Type": "application/x-www-form-urlencoded" } };
    return htmlResponse(url, spec, allowLogin);
  }

  function readForm(url: URL, session: NoticeSession, body: string) {
    return htmlResponse(url, { method: "POST", fresh: true, session, effect: false, body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" } }, false);
  }

  async function scopeFrom(doc: Node, entry: URL, session: NoticeSession): Promise<Scope | null> {
    const viewer = panelViewer(doc, entry, session);
    if (!viewer) return null;
    const { username, dispatch, needsForumIdentity } = viewer;
    if (needsForumIdentity && await verifyForumIdentity(entry, session, username)) return null;
    if (!current(session) || !separateCookieBound(session)) return null;
    return { username, dispatch, entry, session };
  }

  async function verifyForumIdentity(entry: URL, session: NoticeSession, username: string): Promise<AdminFailure | null> {
    if (!separateCookieBound(session)) return unbound;
    const url = new URL("/home.php?mod=spacecp", entry);
    const page = await request(url, session);
    if ("kind" in page) return page;
    if (!current(session)) return changed;
    if (!separateCookieBound(session)) return unbound;
    if (nativeIdentity(page.body, url) !== session.memberId) return malformed;
    const header = byId(page.doc, "um");
    const profile = header && one(descendants(header, node => node.tagName === "strong" && hasClass(node, "vwmy") && !hiddenInMarkup(node)));
    const link = profile && one(direct(profile).filter(node => node.tagName === "a" && !hiddenInMarkup(node)));
    const target = new URL("/home.php?mod=space&uid=" + session.memberId, entry);
    if (!link || safeURL(attr(link, "href"), url.href)?.href !== target.href) return malformed;
    return text(link) === username && visibleLabel(link) === username ? null : malformed;
  }

  function grant(scope: Scope): NativeAdminAccess {
    const result = Object.freeze({ kind: "native-admin-access" as const, memberId: scope.session.memberId, username: scope.username });
    access.set(result, scope);
    return result;
  }

  async function readNativeAdminAccess(url: string): Promise<NativeAdminAccess | AdminFailure> {
    const entry = entryURL(url);
    if (!entry) return invalid;
    const session = owner();
    if (!session) return { kind: "refused", code: "admin_login" };
    const view = await request(entry, session);
    if ("kind" in view) return view;
    const scope = await scopeFrom(view.doc, entry, session);
    if (!current(session)) return changed;
    return scope ? grant(scope) : malformed;
  }

  async function stillAuthorized(scope: Scope) {
    const view = await request(scope.entry, scope.session);
    if ("kind" in view) return false;
    const viewer = await scopeFrom(view.doc, scope.entry, scope.session);
    return viewer?.username === scope.username && viewer.dispatch.url.href === scope.dispatch.url.href;
  }

  function beginWrite() {
    if (writing) return false;
    writing = true;
    return true;
  }
  function endWrite() {
    writing = false;
  }
  function scopeFor(grant: NativeAdminAccess) {
    const scope = access.get(grant);
    return scope && sessionEpochs.get(scope.session) === epoch ? scope : undefined;
  }
  return { readNativeAdminAccess, request, readForm, exchange, entryURL, owner, scopeFrom, verifyForumIdentity, grant, renewAuthorization, separateCookieBound,
    stillAuthorized, current, beginWrite, endWrite, scopeFor };
}

export type NativeAdminPanel = ReturnType<typeof createNativeAdminPanel>;
