import { nativeIdentity, operationURL } from "../account-forms.js";
import { activityReadURL } from "../activity-reads.js";
import { nativeCommentList } from "../native-comment-list.js";
import {
  attr, children, controlDisabled, descendants, hasClass, hiddenInMarkup,
  text, visibleLabel, type Element, type Node,
} from "../html.js";
import type { NoticeSession } from "../notice-transport.js";
import {
  nativePostAuthor, nativePostMessage, nativePostTable, nativeThreadPage, within,
} from "../special/native-thread-surface.js";
import { moderationWindow, nativeForm, type OfferedModeration } from "./forms.js";
import { forum, type moderationHost, validId } from "./protocol.js";
import type { ModerationEffect, ModerationTarget } from "./types.js";

type Host = ReturnType<typeof moderationHost>;
const invalid = { kind: "invalid-response" } as const;
const unavailable = { kind: "refused", code: "permission-not-offered" } as const;
const changed = { kind: "refused", code: "moderation-terms-changed" } as const;
const ajaxXML = /^(?:text|application)\/xml\b/i;
const one = (nodes: Element[]) => nodes.length === 1 ? nodes[0]! : null;
const byId = (root: Node, id: string) => one(descendants(root, (node) => attr(node, "id") === id));
const has = (node: Element, name: string) => node.attrs.some((item) => item.name === name);

interface CommentRow {
  id: string;
  memberId: string;
  name: string;
  message: string;
  canDelete: boolean;
}

interface CommentReview {
  kind: "native-comment-removal";
  offer: OfferedModeration;
  thread: string;
  authorId: string;
  rows: Map<string, CommentRow>;
}

const commentScope = (target: ModerationTarget) => ({
  mod: "misc", action: "commentmore", tid: target.threadIds[0]!, pid: target.postId!,
});

async function readCommentPost(host: Host, owner: NoticeSession, target: ModerationTarget, thread: string) {
  const reply = await host.exchange(thread, owner);
  if (reply.kind !== "answer") return reply;
  if (reply.data !== null || !/^text\/html\b/i.test(reply.contentType)) return invalid;
  if (reply.failure) return { kind: "refused", code: "forum-refusal" } as const;
  const source = new URL(thread);
  const viewer = nativeIdentity(reply.html, source);
  if (viewer !== owner.memberId)
    return viewer === null ? invalid : { kind: "session-changed" } as const;
  const page = nativeThreadPage(reply.doc, source, { boardId: target.forumId, threadId: target.threadIds[0]! });
  const post = page?.posts.find((node) => attr(node, "id") === `post_${target.postId}`);
  const table = post && nativePostTable(post);
  const message = table && nativePostMessage(table, target.postId!);
  const mount = table && byId(table, `comment_${target.postId}`);
  const authorId = table && nativePostAuthor(table, source);
  if (!mount || mount.tagName !== "div" || !hasClass(mount, "cm") || hiddenInMarkup(mount) ||
    !message || within(mount, message) || !authorId) return invalid;
  return { kind: "comment-post" as const, authorId };
}

async function readComments(host: Host, owner: NoticeSession, target: ModerationTarget, thread: string) {
  const base = new URL(thread);
  const rows = new Map<string, CommentRow>();
  let total = 1;
  for (let page = 1; page <= total; page += 1) {
    const url = activityReadURL(base, { view: "comments", threadId: target.threadIds[0]!, postId: target.postId!, page }, true)!;
    const reply = await host.exchange(url.href, owner, false, undefined, thread);
    if (reply.kind !== "answer") return reply;
    if (reply.data !== null || !ajaxXML.test(reply.contentType)) return invalid;
    if (reply.failure) return { kind: "refused", code: "forum-refusal" } as const;
    const listing = nativeCommentList(reply.html, url, { threadId: target.threadIds[0]!, postId: target.postId! }, page);
    if (!listing) return invalid;
    if (page === 1) total = listing.pages;
    if (listing.pages !== total) return invalid;
    for (const { id, memberId, name, message, canDelete } of listing.rows) {
      if (!validId(id) || rows.has(id)) return invalid;
      rows.set(id, { id, memberId, name, message, canDelete });
    }
  }
  return { kind: "comment-list" as const, rows };
}

function callbackPost(doc: Node, url: URL, target: ModerationTarget) {
  const script = one(descendants(doc, (node) => node.tagName === "script" &&
    children(node).map(text).join("").includes("function succeedhandle_mods")));
  if (!script || has(script, "src") || attr(script, "type") !== "text/javascript" || attr(script, "reload") !== "1") return false;
  const code = children(script).map(text).join("");
  const callback = /^\s*function succeedhandle_mods\(locationhref\)\s*\{\s*ajaxget\('([^'\\]+)',\s*'comment_([1-9]\d*)'\);\s*hideWindow\('mods'\);\s*\}/.exec(code);
  return !!callback && callback[2] === target.postId &&
    operationURL(callback[1]!, url, "/forum.php", commentScope(target))?.searchParams.size === 4;
}

function deletionOffer(doc: Node, url: string, target: ModerationTarget, row: CommentRow): OfferedModeration | null {
  const root = byId(doc, "floatlayout_topicadmin");
  const form = byId(doc, "topicadminform");
  const label = root && byId(root, "return_mods");
  if (!root || !form || !label || !["1 comment selected", "选择了 1 个点评", "選擇了 1 個點評"].includes(visibleLabel(label)) ||
    !within(form, root) || hiddenInMarkup(form) ||
    !/^\s*ajaxpost\('topicadminform',\s*'return_mods',\s*'return_mods',\s*'onerror'\);\s*return false;\s*$/.test(attr(form, "onsubmit")) ||
    descendants(doc, (node) => attr(node, "form") === "topicadminform").length ||
    !callbackPost(doc, new URL(url), target)) return null;
  const allowed = new Map([
    ["formhash", "input:hidden"], ["fid", "input:hidden"], ["tid", "input:hidden"], ["handlekey", "input:hidden"],
    ["topiclist", "input:hidden"], ["reason", "textarea:"], ["sendreasonpm", "input:checkbox"], ["modsubmit", "button:submit"],
  ]);
  const seen = new Set<string>();
  for (const control of descendants(form, (node) => ["input", "select", "textarea", "button"].includes(node.tagName))) {
    const name = attr(control, "name");
    const type = `${control.tagName}:${attr(control, "type")}`;
    if (seen.has(name) || (controlDisabled(control) && (name !== "sendreasonpm" || !has(control, "checked"))) ||
      (!type.endsWith(":hidden") && hiddenInMarkup(control))) return null;
    if (name === "page" && type === "input:hidden") {
      if ((attr(control, "value") || "1") !== String(target.page ?? 1)) return null;
    } else if (allowed.get(name) !== type) return null;
    seen.add(name);
  }
  if ([...allowed.keys()].some((key) => !seen.has(key)) || (target.page && !seen.has("page"))) return null;
  const native = nativeForm(doc, url, target, true);
  if (!native || native.offeredThreadIds || !new URL(native.url).searchParams.has("modclick")) return null;
  return { ...native, form: Object.freeze({ ...native.form, context: Object.freeze([
    `Comment ${row.id} · ${row.name} · ${row.message}`,
    "The forum removes this comment and can update the comment count, rating summary or author credits.",
  ]) }) };
}

export async function reviewNativeCommentRemoval(host: Host, owner: NoticeSession, target: ModerationTarget, previous?: CommentReview) {
  const thread = forum(host.origin, { mod: "viewthread", tid: target.threadIds[0]!, ...(target.page && { page: String(target.page) }) });
  const post = await readCommentPost(host, owner, target, thread);
  if (post.kind !== "comment-post") return post;
  if (previous && post.authorId !== previous.authorId) return changed;
  const list = await readComments(host, owner, target, thread);
  if (list.kind !== "comment-list") return list;
  const row = list.rows.get(target.commentId!);
  if (previous && (!row || JSON.stringify(row) !== JSON.stringify(previous.rows.get(row.id)))) return changed;
  if (!row) return { kind: "refused", code: "comment-not-offered" } as const;
  if (!row.canDelete) return unavailable;
  // Stock score cleanup can update or delete other rows with authorid=0.
  if ([...list.rows.values()].some(entry => entry.id !== row.id && entry.memberId === "0"))
    return { kind: "refused", code: "guest-comment-bystander" } as const;
  const url = moderationWindow(host.origin, target, true);
  const reply = await host.exchange(url, owner, false, undefined, thread);
  if (reply.kind !== "answer") return reply;
  if (reply.data !== null || !ajaxXML.test(reply.contentType)) return invalid;
  if (reply.failure) return { kind: "refused", code: "forum-refusal" } as const;
  const offer = deletionOffer(reply.doc, url, target, row);
  if (!offer) return previous ? changed : invalid;
  if (previous) {
    const fixed = (offer: OfferedModeration) => [...offer.fixed].filter(([key]) => key !== "formhash");
    if (previous.offer.url !== offer.url || JSON.stringify(fixed(previous.offer)) !== JSON.stringify(fixed(offer)) ||
      JSON.stringify(previous.offer.form.fields) !== JSON.stringify(offer.form.fields)) return changed;
  }
  return { kind: "native-comment-removal", offer, thread, rows: list.rows, authorId: post.authorId } satisfies CommentReview;
}

function deletionReceipt(doc: Node, source: URL, target: ModerationTarget) {
  const script = one(descendants(doc, (node) => node.tagName === "script" &&
    /(?:succeed|error)handle_mods/.test(children(node).map(text).join(""))));
  if (!script || has(script, "src") || attr(script, "type") !== "text/javascript" || attr(script, "reload") !== "1") return null;
  const code = children(script).map(text).join("");
  const success = /^\s*if\(typeof succeedhandle_mods=='function'\) \{succeedhandle_mods\('([^'\\]+)', '([^'\\]+)', \{\}\);\}\s*$/.exec(code);
  if (success && ["Management operation successful", "管理操作成功"].includes(success[2]!.trim())) {
    const link = operationURL(success[1]!, source, "/forum.php", { mod: "viewthread", tid: target.threadIds[0]! });
    if (link?.searchParams.size === 3 && (link.searchParams.get("page") || "1") === String(target.page ?? 1))
      return { kind: "success" as const };
  }
  const denied = /^\s*if\(typeof errorhandle_mods=='function'\) \{errorhandle_mods\('([^'\\]+)', \{\}\);\}\s*$/.exec(code)?.[1]?.trim();
  const refusals: Record<string, string> = {
    "Post comment not found": "postcomment_not_found",
    "Sorry, you do not have permission to delete comments": "no_privilege_delcomment",
    "Sorry, you do not have permission to use management functions": "admin_nopermission",
    "Please enter the reason": "admin_reason_invalid",
  };
  return denied && Object.hasOwn(refusals, denied) ? { kind: "refused" as const, code: refusals[denied]! } : null;
}

export async function submitNativeCommentRemoval(host: Host, owner: NoticeSession, review: CommentReview, body: URLSearchParams): Promise<ModerationEffect> {
  const target = review.offer.form.target;
  const refreshed = await reviewNativeCommentRemoval(host, owner, target, review);
  if (refreshed.kind !== "native-comment-removal") return refreshed;
  const { thread, offer, authorId } = refreshed;
  body.set("formhash", offer.fixed.get("formhash")!);
  const reply = await host.exchange(offer.url, owner, true, body.toString(), thread);
  const uncertain = { kind: "uncertain", target } as const;
  if (reply.kind === "refused") return reply;
  if (reply.kind !== "answer" || reply.data !== null || !ajaxXML.test(reply.contentType)) return uncertain;
  const receipt = deletionReceipt(reply.doc, new URL(offer.url), target);
  if (receipt?.kind === "refused") return receipt;
  if (receipt?.kind !== "success" || reply.failure) return uncertain;
  const after = await readCommentPost(host, owner, target, thread);
  if (after.kind !== "comment-post" || after.authorId !== authorId) return uncertain;
  const readback = await readComments(host, owner, target, thread);
  const commentId = target.commentId!;
  if (readback.kind !== "comment-list" || readback.rows.has(commentId) ||
    [...refreshed.rows].some(([id, row]) => id !== commentId && readback.rows.get(id)?.memberId !== row.memberId))
    return uncertain;
  return { kind: "acknowledged", target, code: "admin_succeed", verification: Object.freeze({
    kind: "post-comment-removal", postId: target.postId!, commentId,
  }) };
}
