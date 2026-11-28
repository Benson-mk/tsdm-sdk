import { nativeIdentity } from "../account-forms.js";
import {
  attr,
  children,
  controlDisabled,
  descendants,
  documentFrom,
  element,
  fragmentFrom,
  hasClass,
  hiddenInMarkup,
  visibleLabel,
  type Element,
  type Node,
} from "../html.js";
import { decodeStructuredThread } from "../structured-thread.js";
import {
  forumURL,
  json,
  numericId,
  positive,
  record,
  sessionChanged,
  text,
  unknown,
  type MediaHost,
} from "./host.js";
import { attachmentAccessRefusal, paidThreadURL, readQuote } from "./paid-attachment.js";
import { attachment } from "./retrieval.js";
import type { MediaResponse, MediaSession, PaidAttachmentTarget } from "./types.js";

function signedTarget(url: URL | null, target: PaidAttachmentTarget, owner: MediaSession, origin: URL) {
  if (!url || url.searchParams.has("ck")) return false;
  const id = attachment(url, origin);
  return id?.attachmentId === target.attachmentId &&
    id.threadId === target.threadId && id.memberId === owner.memberId;
}

function quoteTarget(url: URL | null, target: PaidAttachmentTarget) {
  return url?.searchParams.size === 4 &&
    url.searchParams.get("mod") === "misc" &&
    url.searchParams.get("action") === "attachpay" &&
    url.searchParams.get("aid") === target.attachmentId &&
    url.searchParams.get("tid") === target.threadId;
}

function parentElement(node: Node): Element | null {
  return "parentNode" in node && node.parentNode && element(node.parentNode)
    ? node.parentNode : null;
}

function attachmentRow(link: Element) {
  const name = parentElement(link);
  if (!name || name.tagName !== "p" || !hasClass(name, "attnm")) return null;
  for (let parent = parentElement(name); parent; parent = parentElement(parent)) {
    if (parent.tagName === "dl") return hasClass(parent, "tattl") ? parent : null;
  }
  return null;
}

function blocksAccess(row: Element, base: URL) {
  if (hasClass(row, "attach_nopermission") || hasClass(row, "locked")) return true;
  return descendants(row, (node) => {
    if (hiddenInMarkup(node)) return false;
    if (hasClass(node, "attach_nopermission") || hasClass(node, "locked")) return true;
    if (node.tagName === "p" && /^阅读权限\s*[:：]/.test(visibleLabel(node))) return true;
    if (node.tagName !== "a") return false;
    const url = forumURL(attr(node, "href"), base, "/forum.php");
    return url?.searchParams.get("mod") === "misc" &&
      url.searchParams.get("action") === "attachpay";
  }).length > 0;
}

type AttachmentState =
  | { kind: "accessible"; filename: string }
  | { kind: "locked"; filename: string }
  | { kind: "unverified" };

function bodyStates(body: string, base: URL, target: PaidAttachmentTarget, owner: MediaSession) {
  const states: AttachmentState[] = [];
  for (const link of descendants(fragmentFrom(body), (node) => node.tagName === "a")) {
    const row = attachmentRow(link);
    if (!row || hiddenInMarkup(link)) continue;
    const key = attr(link, "id");
    const url = forumURL(attr(link, "href"), base, "/forum.php");
    const filename = visibleLabel(link);
    const offer = quoteTarget(url, target);
    const exactId = key === `aid${target.attachmentId}`;
    if (!filename || (!offer && !exactId)) continue;
    if (offer && (!key || exactId)) {
      states.push({ kind: "locked", filename });
    } else if (
      exactId && signedTarget(url, target, owner, base) && !blocksAccess(row, base)
    ) {
      states.push({ kind: "accessible", filename });
    } else {
      states.push({ kind: "unverified" });
    }
  }
  return states;
}

export async function readPurchaseAccess(host: MediaHost, target: PaidAttachmentTarget, owner: MediaSession) {
  const url = paidThreadURL(host.origin, target.threadId);
  const result = await host.request(url, owner);
  if (result.kind === "session-changed") return result;
  if (result.kind !== "response" || result.response.status !== 200 ||
      !/^application\/json(?:\s*;|$)/i.test(result.response.contentType))
    return unknown("The forum did not establish the attachment's access state.");
  const page = decodeStructuredThread(json(text(result.response)));
  const viewer = numericId(page?.uid);
  if (viewer !== null && viewer !== owner.memberId) return sessionChanged;
  if (!page || viewer !== owner.memberId ||
      positive(record(page.thread)?.tid) !== target.threadId || !Array.isArray(page.posts))
    return unknown("The thread did not establish the original viewer and exact thread.");

  const posts = page.posts.map(record);
  const rows = posts.flatMap((post) =>
    Array.isArray(post?.attachments) ? post.attachments.map(record) : [],
  ).filter((row) => positive(row?.aid) === target.attachmentId);
  const native = posts.flatMap((post) =>
    typeof post?.body_html === "string" ? bodyStates(post.body_html, url, target, owner) : [],
  );
  const unverified = () => unknown("The forum did not establish the exact attachment's access state.");
  if (rows.length > 1 || native.length > 1 || native[0]?.kind === "unverified")
    return unverified();
  const row = rows[0];
  const fromBody = native[0];
  if (!row) return fromBody ?? unverified();
  const filename = typeof row.filename === "string" ? row.filename.replace(/\s+/g, " ").trim() : "";
  const download = forumURL(row.download, url, "/forum.php");
  const state = row.locked === 0 && signedTarget(download, target, owner, url)
    ? "accessible"
    : row.locked === 1 && !row.download && positive(row.price) ? "locked" : null;
  if (!state || !filename || (fromBody && (fromBody.kind !== state || fromBody.filename !== filename)))
    return unverified();
  return state === "accessible"
    ? { kind: "accessible", filename } as const
    : { kind: "locked", filename } as const;
}

export function paymentFields(quote: Extract<ReturnType<typeof readQuote>, { kind: "offer" }>) {
  const { action, form, attachment: target } = quote;
  const controls = descendants(form, (node) =>
    ["button", "input", "select", "textarea"].includes(node.tagName) &&
    !(node.tagName === "button" && attr(node, "type").toLowerCase() === "button"),
  );
  const fields = new Map(controls.map((node) => [attr(node, "name"), node]));
  const has = (node: Element, names: string[]) =>
    node.attrs.some(({ name }) => names.includes(name));
  if (fields.size !== 5 || controls.length !== 5 ||
      has(form, ["onsubmit", "target", "enctype"]) ||
      controls.some((node) => controlDisabled(node) || has(node, ["form"]))) return null;
  const aid = fields.get("aid");
  const formhash = fields.get("formhash");
  const referer = fields.get("referer");
  const buyall = fields.get("buyall");
  const submit = fields.get("paysubmit");
  if (!aid || !formhash || !referer || !buyall || !submit ||
      [aid, formhash, referer].some((node) =>
        node.tagName !== "input" || attr(node, "type").toLowerCase() !== "hidden") ||
      attr(aid, "value") !== target.attachmentId ||
      buyall.tagName !== "input" || attr(buyall, "type").toLowerCase() !== "checkbox" ||
      has(buyall, ["checked"]) ||
      submit.tagName !== "button" || attr(submit, "type").toLowerCase() !== "submit" ||
      attr(submit, "value") !== "true" || visibleLabel(submit) !== "购买附件" ||
      has(submit, ["formaction", "formmethod", "formtarget", "formenctype", "onclick"]))
    return null;
  const hash = attr(formhash, "value");
  const ref = attr(referer, "value");
  if (!/^[a-zA-Z0-9]{6,128}$/.test(hash) || (ref && !forumURL(ref, action))) return null;
  return new URLSearchParams({
    aid: target.attachmentId, formhash: hash, referer: ref, paysubmit: "true",
  }).toString();
}

function noticeMessage(scope: Element) {
  const message = children(scope).find((node): node is Element =>
    element(node) && node.tagName === "p" && !hiddenInMarkup(node),
  );
  return visibleLabel(message ?? scope);
}

function alertScopes(notice: Element, name: string) {
  return [
    ...(hasClass(notice, name) ? [notice] : []),
    ...descendants(notice, (node) => hasClass(node, name) && !hiddenInMarkup(node)),
  ];
}

export function purchaseAcknowledgement(
  response: MediaResponse, url: URL, target: PaidAttachmentTarget, owner: MediaSession, filename: string,
) {
  if (response.status < 200 || (response.status >= 300 && response.status < 400) ||
      !/^text\/html(?:\s*;|$)/i.test(response.contentType)) return "ambiguous";
  const body = text(response);
  const viewer = nativeIdentity(body, url);
  if (viewer !== null && viewer !== owner.memberId) return "unrelated";
  const doc = documentFrom(body);
  const notices = descendants(doc, (node) => attr(node, "id") === "messagetext");
  if (notices.length !== 1) return "ambiguous";
  if (viewer === null && descendants(doc, (node) => ["um", "inner_stat"].includes(attr(node, "id"))).length)
    return "ambiguous";
  const notice = notices[0]!;
  if (hiddenInMarkup(notice)) return "ambiguous";
  const info = alertScopes(notice, "alert_info");
  const errors = alertScopes(notice, "alert_error");
  const links = descendants(notice, (node) =>
    node.tagName === "a" && Boolean(attr(node, "href")) && !hiddenInMarkup(node));
  const destination = links.length === 1 ? forumURL(attr(links[0]!, "href"), url, "/forum.php") : null;
  if (
    !info.length && errors.length === 1 && viewer === owner.memberId &&
    attachmentAccessRefusal(noticeMessage(errors[0]!)) && quoteTarget(destination, target)
  ) return "refused";
  if (response.status >= 300) return "ambiguous";
  if (
    info.length === 1 && !errors.length &&
    noticeMessage(info[0]!) === `附件购买成功，开始下载“${filename}”` &&
    signedTarget(destination, target, owner, url)
  ) return "acknowledged";
  return visibleLabel(notice) ? "unrelated" : "ambiguous";
}
