import { attr, children, controlDisabled, descendants, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import type { HostResponse } from "../types.js";
import {
  byId, direct, exactAction, hiddenPanelFields, invalid, malformed, memberIdPattern, named, one,
  panelActionRoute, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import type { AdminFailure, NativeAdminAccess, NativeAdminMemberAvatar } from "./types.js";

const unverified = { kind: "refused", code: "avatar_unverified" } as const;
const fallbackPath = /^(?:\/[\w.-]+)*\/avatar\/noavatar\.(?:svg|png|jpe?g|gif|webp)$/i;
const dynamicPaths = ["/uc_server/avatar.php", "/avatar.php", "/avatar/"];
const redirectStatuses = [301, 302, 303, 307, 308];

interface AvatarEditor {
  readonly username: string;
  readonly active: URL;
  readonly fallback: URL;
  readonly memberImage: URL;
  readonly mode: "static" | "lazy" | "dynamic";
}

function editorValue(table: Element, labels: readonly string[]) {
  const body = one(direct(table).filter((node) => node.tagName === "tbody"));
  if (!body) return undefined;
  const rows = direct(body);
  const matches = rows.flatMap((row, index) => {
    const caption = one(direct(row).filter((node) => node.tagName === "td" && hasClass(node, "td27")));
    if (!caption || !labels.includes(visibleLabel(caption).replace(/[:：]$/, "").trim())) return [];
    const following = rows[index + 1];
    const value = following && hasClass(following, "noborder") && one(direct(following).filter((node) => node.tagName === "td" && hasClass(node, "rowform")));
    return value && !hiddenInMarkup(value) ? [value] : [undefined];
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function defaultAvatar(doc: Node, source: URL) {
  const config = descendants(doc, (node) => node.tagName === "script" && !attr(node, "src"))
    .map((node) => children(node).map(text).join(""));
  const declarations = config.flatMap((script) => [...script.matchAll(/\bDEFAULTAVATAR\s*=\s*/g)].map((match) => ({ script, valueAt: match.index + match[0].length })));
  if (declarations.length !== 1) return null;
  const { script, valueAt } = declarations[0]!;
  if (!/\bIN_ADMINCP\s*=\s*true\b/.test(script)) return null;
  const raw = /^(['"])([^'"\\\r\n]+)\1\s*[,;]/.exec(script.slice(valueAt))?.[2];
  const fallback = raw && safeURL(raw, source.href);
  return fallback && fallback.origin === source.origin && !fallback.search && !fallback.hash && fallbackPath.test(fallback.pathname) ? fallback : null;
}

function memberImage(fallback: URL, memberId: string) {
  const number = memberId.padStart(9, "0");
  return new URL(`${number.slice(0, 3)}/${number.slice(3, 5)}/${number.slice(5, 7)}/${number.slice(7)}_avatar_middle.jpg`, fallback);
}

function staticMatch(url: URL, expected: URL) {
  return url.origin === expected.origin && url.pathname === expected.pathname && !url.hash &&
    (url.searchParams.size === 0 || (url.searchParams.size === 1 && [...url.searchParams].every(([key, value]) =>
      ["random", "r", "ts"].includes(key) && /^\d{1,15}$/.test(value))));
}

function dynamicMatch(url: URL, memberId: string) {
  const params = url.searchParams;
  if (!dynamicPaths.includes(url.pathname) || params.get("uid") !== memberId || params.get("size") !== "middle" ||
    params.size !== new Set(params.keys()).size) return false;
  if (params.size === 2) return true;
  return params.size === 3 && (params.get("random") === "1" || params.get("ts") === "1");
}

function decodeEditor(doc: Node, scope: Scope, memberId: string, source: URL): AvatarEditor | null {
  const root = byId(doc, "cpcontainer");
  const form = byId(doc, "cpform");
  const tabs = root && one(descendants(root, (node) => node.tagName === "ul" && hasClass(node, "tab1") && !hiddenInMarkup(node)));
  const item = tabs && one(direct(tabs).filter((node) => node.tagName === "li" && hasClass(node, "current")));
  const tab = item && one(direct(item).filter((node) => node.tagName === "a"));
  const query = { action: "members", operation: "edit", uid: memberId };
  const formParent = form?.parentNode;
  if (!root || hiddenInMarkup(root) || !tab || !visibleLabel(tab) || !exactAction(attr(tab, "href"), scope, query) ||
    form?.tagName !== "form" || hiddenInMarkup(form) || !formParent || !hasClass(formParent, "cpcontainer") ||
    attr(form, "name") !== "cpform" || attr(form, "method") !== "post" || attr(form, "enctype") !== "multipart/form-data" ||
    attr(form, "target") || attr(form, "onsubmit") || !exactAction(attr(form, "action"), scope, query) || !hiddenPanelFields(form)) return null;
  const table = one(direct(form).filter((node) => node.tagName === "table" && hasClass(node, "tb") && hasClass(node, "tb2")));
  if (!table || visibleLabel(editorValue(table, ["User UID", "members_edit_uid", "用户 UID", "用户UID"])) !== memberId) return null;
  const cell = editorValue(table, ["Avatar", "头像"]);
  const username = visibleLabel(editorValue(table, ["Username", "用户名"]));
  const image = cell && one(direct(cell).filter((node) => node.tagName === "img" && hasClass(node, "user_avatar") && !hiddenInMarkup(node)));
  const button = cell && named(cell, "clearavatar");
  const fallback = defaultAvatar(doc, source);
  if (!username || !image || !fallback || button?.tagName !== "input" || attr(button, "type") !== "checkbox" || attr(button, "value") !== "1" ||
    controlDisabled(button) || attr(image, "srcset") || descendants(doc, (node) => attr(node, "form") === "cpform" || node.tagName === "base").length) return null;
  const expected = memberImage(fallback, memberId);
  const raw = attr(image, "src");
  const deferred = attr(image, "data-src");
  const uid = attr(image, "data-uid");
  const lazy = hasClass(image, "_avt");
  if (raw && deferred && raw !== deferred) return null;
  if (uid) {
    if (!lazy || uid !== memberId || raw || deferred || attr(image, "data-size") !== "middle") return null;
    const nonce = attr(image, "data-random");
    if (nonce && !/^\d{1,15}$/.test(nonce)) return null;
    const active = new URL(expected.href);
    if (nonce) active.searchParams.set("r", nonce);
    return { username, active, fallback, memberImage: expected, mode: "lazy" };
  }
  if (deferred && !lazy) return null;
  const active = safeURL(deferred || raw, source.href);
  if (!active || active.origin !== source.origin || active.hash) return null;
  if (active.href === fallback.href || staticMatch(active, expected))
    return { username, active, fallback, memberImage: expected, mode: lazy ? "lazy" : "static" };
  return dynamicMatch(active, memberId) ? { username, active, fallback, memberImage: expected, mode: "dynamic" } : null;
}

function imageResponse(answer: HostResponse) {
  return answer.redirect === "none" && answer.status === 200 && /^image\/[a-z\d.+-]+\b/i.test(answer.contentType);
}

function redirectedAsset(answer: HostResponse, from: URL) {
  if (answer.redirect === "followed" || !redirectStatuses.includes(answer.status)) return null;
  const candidates = Object.entries(answer.headers ?? {}).filter(([key]) => key.toLowerCase() === "location");
  if (candidates.length !== 1) return null;
  const raw = candidates[0]?.[1];
  const location = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : undefined) : raw;
  return typeof location === "string" ? safeURL(location, from.href) : null;
}

export function createNativeAdminAvatars(panel: NativeAdminPanel) {
  const reviews = new WeakMap<NativeAdminMemberAvatar, Scope>();

  function asset(scope: Scope, url: URL) {
    return panel.exchange(url, scope.session, { method: "GET", fresh: true, effect: false, session: scope.session, headers: { Accept: "image/*" } });
  }

  async function observe(scope: Scope, memberId: string): Promise<NativeAdminMemberAvatar | AdminFailure> {
    const source = panelActionRoute(scope.dispatch, { action: "members", operation: "edit", uid: memberId });
    const page = await panel.request(source, scope.session);
    if ("kind" in page) return page;
    const editor = decodeEditor(page.doc, scope, memberId, source);
    if (!editor) return malformed;
    const { username, active, fallback, memberImage: expected, mode } = editor;
    const observed = (state: NativeAdminMemberAvatar["state"], url: URL) => Object.freeze({ kind: "native-admin-member-avatar" as const,
      memberId, username, state, url: url.href });
    const first = await asset(scope, active);
    if ("kind" in first) return first;
    if (imageResponse(first.answer)) {
      if (mode === "dynamic") return unverified;
      return observed(active.href === fallback.href ? "default" : "custom", active);
    }
    const destination = redirectedAsset(first.answer, active);
    if (destination && (destination.href === fallback.href || staticMatch(destination, expected))) {
      const redirected = await asset(scope, destination);
      if ("kind" in redirected) return redirected;
      return imageResponse(redirected.answer) ? observed(destination.href === fallback.href ? "default" : "custom", destination) : unverified;
    }
    if (mode === "lazy" && active.href !== fallback.href && first.answer.redirect === "none" && [404, 410].includes(first.answer.status)) {
      const replacement = await asset(scope, fallback);
      if ("kind" in replacement) return replacement;
      if (imageResponse(replacement.answer)) return observed("default", fallback);
    }
    return unverified;
  }

  async function readNativeAdminMemberAvatar(access: NativeAdminAccess, memberId: string) {
    const scope = panel.scopeFor(access);
    if (!scope || typeof memberId !== "string" || !memberIdPattern.test(memberId) || memberId.length > 9) return invalid;
    const result = await observe(scope, memberId);
    if (result.kind === "native-admin-member-avatar") reviews.set(result, scope);
    return result;
  }

  return { readNativeAdminMemberAvatar, observe,
    owns: (avatar: NativeAdminMemberAvatar, scope: Scope) => reviews.get(avatar) === scope,
    consume: (avatar: NativeAdminMemberAvatar) => { reviews.delete(avatar); },
    sameCustom: (before: NativeAdminMemberAvatar, after: NativeAdminMemberAvatar) => after.state === "custom" &&
      before.memberId === after.memberId && before.username === after.username && new URL(before.url).pathname === new URL(after.url).pathname };
}

export type NativeAdminAvatars = ReturnType<typeof createNativeAdminAvatars>;
