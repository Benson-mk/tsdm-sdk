import { nativeIdentity, operationURL } from "../account-forms.js";
import type { ActivitySession } from "../activity-client.js";
import { attr, controlDisabled, descendants, element, hasClass, hiddenInMarkup, visibleLabel, type Element, type Node } from "../html.js";
import { nativeMemberLink, nativePostAuthor, nativePostMessage, nativePostTable, nativeThreadPage, within } from "../special/native-thread-surface.js";
import type { HostResponse } from "../types.js";
import { activePanelTab, selectedForum } from "./native.js";
import type { NativePrunablePost } from "./native-search.js";
import { formhash, hidden, pageNumber, panelRoute, positive, type PanelContext } from "./protocol.js";
import type { ModeratorPostDeletionObservation, ModeratorPostDeletionPlan, ModeratorPostDeletionTarget } from "./types.js";

const missingThreadMessages = [
  "Sorry, the specified thread does not exist, has been deleted, or is under moderation",
  "抱歉，指定的主题不存在或已被删除或正在被审核",
  "抱歉，指定的主題不存在或已被刪除或正在被審核",
];

function one(nodes: Element[]): Element | undefined {
  return nodes.length === 1 ? nodes[0] : undefined;
}
function visible(root: Node, predicate: (node: Element) => boolean) {
  return descendants(root, (node) => !hiddenInMarkup(node) && predicate(node));
}
function location(response: HostResponse): string | null {
  const values = Object.entries(response.headers ?? {}).filter(([key]) => key.toLowerCase() === "location");
  const value = values.length === 1 ? values[0]?.[1] : undefined;
  if (typeof value === "string") return value;
  return value?.length === 1 ? value[0] ?? null : null;
}
function nativeHTML(reply: Awaited<ReturnType<PanelContext["request"]>>, owner: ActivitySession, url: URL) {
  return reply.kind === "response" && reply.response.redirect === "none" && /^text\/html\b/i.test(reply.response.contentType) &&
    reply.parsed.data === null && nativeIdentity(reply.parsed.html, url) === owner.memberId ? reply.parsed : null;
}
function missingThread(doc: Node) {
  const message = one(visible(doc, (node) => attr(node, "id") === "messagetext" && hasClass(node, "alert_error")));
  const paragraph = message && one(visible(message, (node) => node.tagName === "p"));
  return missingThreadMessages.includes(visibleLabel(paragraph));
}
function threadTarget(post: NativePrunablePost) {
  return { boardId: post.item.forumId, threadId: post.item.threadId };
}
function livePost(doc: Node, source: URL, post: NativePrunablePost) {
  const page = nativeThreadPage(doc, source, threadTarget(post));
  const node = page?.posts.find((item) => attr(item, "id") === `post_${post.item.id}`);
  const table = node && nativePostTable(node);
  const message = table && nativePostMessage(table, post.item.id);
  if (!table || !message || hiddenInMarkup(message)) return null;
  if (post.item.authorId && nativePostAuthor(table, source) !== post.item.authorId) return null;
  const permalink = one(visible(table, (node) => node.tagName === "a" && attr(node, "id") === `postnum${post.item.id}` && !within(node, message)));
  if (!permalink || !visibleLabel(permalink)) return null;
  const raw = attr(permalink, "href");
  const opening = operationURL(raw, source, "/forum.php", { mod: "viewthread", tid: post.item.threadId });
  if (opening && [...opening.searchParams.keys()].every((key) => ["mod", "tid", "fromuid"].includes(key))) return "opening-post";
  const reply = operationURL(raw, source, "/forum.php", { mod: "redirect", goto: "findpost", pid: post.item.id, ptid: post.item.threadId });
  return reply && [...reply.searchParams.keys()].every((key) => ["mod", "goto", "pid", "ptid", "fromuid"].includes(key)) ? "reply" : null;
}

async function lookup(panel: PanelContext, owner: ActivitySession, post: NativePrunablePost, allowAudit = false) {
  const source = new URL(post.locator);
  if (!allowAudit) source.searchParams.delete("modthreadkey");
  const found = await panel.request(source, owner, undefined, false, true);
  if (found.kind !== "response") return { kind: "unknown" } as const;
  if (found.response.status === 200) {
    const html = nativeHTML(found, owner, source);
    if (html && missingThread(html.doc)) return { kind: "missing-thread" } as const;
  }
  if (found.response.status !== 301) return { kind: "unknown" } as const;
  const redirect = location(found.response);
  if (!redirect) return { kind: "unknown" } as const;
  let parsed: URL;
  try { parsed = new URL(redirect, source); }
  catch { return { kind: "unknown" } as const; }
  const fragment = parsed.hash;
  parsed.hash = "";
  const target = operationURL(parsed.href, source, "/forum.php", { mod: "viewthread", tid: post.item.threadId });
  if (!target) return { kind: "unknown" } as const;
  if (!fragment && target.searchParams.size === 2) return { kind: "parent-fallback", target } as const;
  if (fragment !== `#pid${post.item.id}` || !positive(target.searchParams.get("page")) ||
    (target.searchParams.has("modthreadkey") && target.searchParams.get("modthreadkey") !== source.searchParams.get("modthreadkey")) ||
    [...target.searchParams.keys()].some((key) => !["mod", "tid", "page", "ordertype", "modthreadkey"].includes(key)))
    return { kind: "unknown" } as const;
  return { kind: "linked-post", target } as const;
}

async function readPrunableThread(panel: PanelContext, owner: ActivitySession, url: URL) {
  const first = await panel.request(url, owner, undefined, false, true);
  if (first.kind !== "response") return null;
  if (first.response.status === 200) {
    const html = nativeHTML(first, owner, url);
    return html ? { html, url } : null;
  }
  // Stock viewthread can recalculate post positions and redirect once to the
  // same logical page, omitting the first-page parameter.
  if (first.response.status !== 302 || first.response.redirect !== "none") return null;
  const redirect = location(first.response);
  const target = redirect && operationURL(redirect, url, "/forum.php", { mod: "viewthread", tid: url.searchParams.get("tid")! });
  if (!target) return null;
  const expected = new URL(url);
  if (!target.searchParams.has("page") && expected.searchParams.get("page") === "1") {
    expected.searchParams.delete("page");
  }
  if (target.searchParams.size !== expected.searchParams.size ||
      [...expected.searchParams].some(([key, value]) => target.searchParams.get(key) !== value)) return null;
  const second = await panel.readNative(target, owner);
  if (second.kind !== "response") return null;
  const html = nativeHTML(second, owner, target);
  return html ? { html, url: target } : null;
}

export async function inspectPrunableRole(panel: PanelContext, owner: ActivitySession, post: NativePrunablePost) {
  const route = await lookup(panel, owner, post, true);
  if (route.kind !== "linked-post") return null;
  const page = await readPrunableThread(panel, owner, route.target);
  return page ? livePost(page.html.doc, page.url, post) : null;
}

function binPage(doc: Node, source: URL, forumId: string, action: string, table: string) {
  const main = one(visible(doc, (node) => attr(node, "id") === "ct"));
  const pane = main && one(visible(main, (node) => hasClass(node, "mdcp")));
  if (!pane || !activePanelTab(pane, source, action) || selectedForum(pane) !== forumId) return null;
  const list = one(visible(pane, (node) => attr(node, "id") === "threadlist"));
  const form = list && one(visible(list, (node) => node.tagName === "form" && attr(node, "id") === "moderate"));
  if (!form) return null;
  const route = operationURL(attr(form, "action"), source, "/forum.php", { mod: "modcp", action, fid: forumId });
  const fields = hidden(form, ["formhash", "oldop", "dosubmit", "posttableid"]);
  if (route?.searchParams.size !== 3 || attr(form, "method").toLowerCase() !== "post" || fields?.oldop !== "list" ||
    fields.dosubmit !== "submit" || !formhash(fields.formhash) || (action === "recyclebinpost" && fields.posttableid !== table)) return null;
  return form;
}
function binContains(form: Element, source: URL, target: ModeratorPostDeletionTarget, authorId: string | null) {
  const value = target.role === "reply" ? target.postId : target.threadId;
  const fields = visible(form, (node) => node.tagName === "input" && attr(node, "type") === "checkbox" &&
    attr(node, "name") === "moderate[]" && attr(node, "value") === value && !controlDisabled(node));
  const field = one(fields);
  if (!field) return false;
  const row = one(visible(form, (node) => node.tagName === "tr" && within(field, node)));
  if (!row) return false;
  const match = one(visible(row, (node) => {
    if (node.tagName !== "a") return false;
    const params: Record<string, string> = target.role === "reply"
      ? { mod: "redirect", goto: "findpost", pid: target.postId, ptid: target.threadId }
      : { mod: "viewthread", tid: target.threadId };
    const link = operationURL(attr(node, "href"), source, "/forum.php", params);
    return !!link && [...link.searchParams.keys()].every((key) => key in params || key === "modthreadkey");
  }));
  if (!match) return false;
  if (target.role !== "reply" || authorId === null) return true;
  const author = one(visible(row, (node) => node.tagName === "a" &&
    !!node.parentNode && element(node.parentNode) && node.parentNode.tagName === "td" &&
    hasClass(node.parentNode, "by") && nativeMemberLink(node, source) !== null));
  return !!author && nativeMemberLink(author, source) === authorId;
}
function nextBinPage(form: Element, source: URL, forumId: string, action: string, table: string, page: number) {
  const pager = one(visible(form, (node) => hasClass(node, "pg")));
  if (!pager || visibleLabel(one(visible(pager, (node) => node.tagName === "strong"))) !== String(page)) return null;
  const next = one(visible(pager, (node) => node.tagName === "a" && hasClass(node, "nxt")));
  const url = next && operationURL(attr(next, "href"), source, "/forum.php", { mod: "modcp", action, fid: forumId, page: String(page + 1) });
  if (!url || [...url.searchParams.keys()].some((key) => !["mod", "action", "fid", "page", "op", "do", "posttableid"].includes(key)) ||
    (url.searchParams.has("op") && url.searchParams.get("op") !== "list") || url.searchParams.get("do") ||
    (url.searchParams.has("posttableid") && url.searchParams.get("posttableid") !== table)) return null;
  if (action === "recyclebinpost") url.searchParams.set("posttableid", table);
  return url;
}
async function inRecycleBin(panel: PanelContext, owner: ActivitySession, target: ModeratorPostDeletionTarget, table: string, authorId: string | null) {
  const { forumId } = target;
  const action = target.role === "reply" ? "recyclebinpost" : "recyclebin";
  let url: URL | null = panelRoute(panel.origin, { action, fid: forumId, ...(action === "recyclebinpost" && { posttableid: table }) });
  for (let page = 1; url && pageNumber(page); page++) {
    const reply = await panel.readNative(url, owner);
    if (reply.kind !== "response" || !/^text\/html\b/i.test(reply.response.contentType)) return false;
    const form = binPage(reply.parsed.doc, url, forumId, action, table);
    if (!form) return false;
    if (binContains(form, url, target, authorId)) return true;
    url = nextBinPage(form, url, forumId, action, table, page);
  }
  return false;
}

async function observe(panel: PanelContext, owner: ActivitySession, target: ModeratorPostDeletionTarget, post: NativePrunablePost, table: string) {
  let state: ModeratorPostDeletionObservation["state"] = "unknown";
  if (target.role === "opening-post") {
    const url = new URL(`/forum.php?mod=viewthread&tid=${target.threadId}`, panel.origin);
    const thread = await panel.request(url, owner);
    const html = nativeHTML(thread, owner, url);
    if (html && thread.kind === "response") {
      if (thread.response.status === 200 && livePost(html.doc, url, post) === target.role) return "still-present";
      if (thread.response.status === 404 && missingThread(html.doc)) {
        state = "thread-unavailable";
        if ((await lookup(panel, owner, post)).kind === "missing-thread") return "thread-missing";
      }
    }
  } else {
    const lookupResult = await lookup(panel, owner, post);
    if (lookupResult.kind === "linked-post" || lookupResult.kind === "parent-fallback") {
      const page = await readPrunableThread(panel, owner, lookupResult.target);
      if (page) {
        if (livePost(page.html.doc, page.url, post) === target.role) return "still-present";
        if (lookupResult.kind === "parent-fallback") {
          const parent = nativeThreadPage(page.html.doc, page.url, threadTarget(post));
          if (parent?.posts.some((node) => nativePostTable(node)) &&
            !parent.posts.some((node) => attr(node, "id") === `post_${post.item.id}`)) return "post-missing";
        }
      }
    }
  }
  return await inRecycleBin(panel, owner, target, table, post.item.authorId) ? "recycled" as const : state;
}

export async function verifyPostDeletion(
  panel: PanelContext, owner: ActivitySession, plan: ModeratorPostDeletionPlan, posts: readonly NativePrunablePost[],
) {
  const states = new Map<string, ModeratorPostDeletionObservation["state"]>();
  const parents = new Map<string, ModeratorPostDeletionObservation["state"]>();
  const key = ({ forumId, threadId }: ModeratorPostDeletionTarget) => `${forumId}:${threadId}`;
  for (const [index, target] of plan.targets.entries()) {
    if (target.role !== "opening-post" || !panel.current(owner)) continue;
    const state = await observe(panel, owner, target, posts[index]!, plan.postTableId);
    states.set(target.postId, state);
    parents.set(key(target), state);
  }
  for (const [index, target] of plan.targets.entries()) {
    if (target.role !== "reply" || !panel.current(owner)) continue;
    const parent = parents.get(key(target));
    const state = parent === "recycled" ? "thread-recycled" : parent === "thread-missing" ? "thread-missing" :
      await observe(panel, owner, target, posts[index]!, plan.postTableId);
    states.set(target.postId, state);
  }
  const current = panel.current(owner);
  const observations = plan.targets.map((target) => Object.freeze({ ...target,
    state: current ? states.get(target.postId) ?? "unknown" : "unknown",
  }));
  const confirmedIds = observations.filter(({ state }) => ["recycled", "thread-recycled", "post-missing", "thread-missing"].includes(state))
    .map(({ postId }) => postId);
  const remainingIds = observations.filter(({ state }) => state === "still-present").map(({ postId }) => postId);
  const unknownIds = observations.filter(({ state }) => state === "unknown" || state === "thread-unavailable").map(({ postId }) => postId);
  const kind = confirmedIds.length === posts.length ? "completed" : confirmedIds.length ? "partial" :
    remainingIds.length === posts.length ? "redrawn" : "uncertain";
  return { kind, observations: Object.freeze(observations), confirmedIds, remainingIds, unknownIds } as const;
}
