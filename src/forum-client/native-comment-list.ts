import { operationURL } from "./account-forms.js";
import { attr, children, descendants, element, fragmentFrom, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "./html.js";
import { nativeMemberLink } from "./special/native-thread-surface.js";
import { positive } from "./posts/forms.js";

type CommentTarget = { threadId: string; postId: string };
const elements = (node: Node) => children(node).filter(element);
const one = (nodes: Element[]) => nodes.length === 1 ? nodes[0]! : undefined;
const commentScope = ({ threadId, postId }: CommentTarget) => ({ mod: "misc", action: "commentmore", tid: threadId, pid: postId });

function nativeCommentPageCount(footer: Element, source: URL, target: CommentTarget, page: number) {
  const sections = elements(footer);
  if (!sections.length) return page === 1 && !visibleLabel(footer) ? 1 : null;
  const pager = one(sections);
  if (!pager || !hasClass(pager, "pg") || hiddenInMarkup(pager)) return null;
  const current = one(elements(pager).filter(node => node.tagName === "strong"));
  const input = one(descendants(pager, node => node.tagName === "input" && attr(node, "name") === "custompage"));
  const count = one(descendants(pager, node => node.tagName === "span" && /^\/\s*\d/.test(visibleLabel(node))));
  const total = Number(/^\/\s*([1-9]\d*)\s*(?:页|頁|pages?)$/i.exec(visibleLabel(count))?.[1]);
  if (visibleLabel(current) !== String(page) || !input || hiddenInMarkup(input) ||
      attr(input, "value") !== String(page) || !Number.isSafeInteger(total) || total < 2 || total < page) return null;
  const links = elements(pager).filter(node => node.tagName === "a");
  const next = links.filter(node => hasClass(node, "nxt"));
  if (next.length !== Number(page < total)) return null;
  for (const link of links) {
    const url = operationURL(attr(link, "href"), source, "/forum.php", commentScope(target));
    const selected = positive(url?.searchParams.get("page"));
    if (hiddenInMarkup(link) || url?.searchParams.size !== 5 || !selected || Number(selected) > total ||
        (hasClass(link, "nxt") && selected !== String(page + 1))) return null;
  }
  return total;
}

function aggregateScores(summary: Element) {
  const scores = new Map<string, number>();
  let caption = "";
  for (const child of children(summary)) {
    if (!element(child)) {
      caption += text(child);
    } else if (child.tagName === "i" && hasClass(child, "cmstarv") && !hiddenInMarkup(child)) {
      const name = /^([^:]+):$/.exec(caption.trim())?.[1]?.trim();
      const value = visibleLabel(child);
      if (!name || scores.has(name) || !/^[0-5](?:\.\d)?$/.test(value) || Number(value) > 5) return null;
      scores.set(name, Number(value));
      caption = "";
    } else if (child.tagName !== "br" && !(child.tagName === "span" && hasClass(child, "fico-star"))) return null;
  }
  return scores.size && !caption.trim() ? Array.from(scores, ([name, score]) => ({ name, score })) : null;
}

function commentRow(row: Element, source: URL, target: CommentTarget, page: number) {
  const [byline, content, extra] = elements(row);
  if (row.tagName !== "div" || !hasClass(row, "pstl") || hiddenInMarkup(row) || extra || !byline || !content ||
      !hasClass(byline, "psta") || !hasClass(content, "psti")) return null;
  const author = one(elements(byline).filter(node => node.tagName === "a" && hasClass(node, "xw1") && !hiddenInMarkup(node)));
  const name = visibleLabel(author ?? byline);
  const memberId = author ? nativeMemberLink(author, source) : ["Guest", "游客", "遊客"].includes(name) ? "0" : null;
  if (!memberId || !name) return null;
  const footer = one(elements(content).filter(node => node.tagName === "span" && hasClass(node, "xg1") && !hiddenInMarkup(node)));
  if (!footer) return null;
  const link = one(elements(footer).filter(node => node.tagName === "a" && !hiddenInMarkup(node) &&
    /^\s*showWindow\('comment',\s*this\.href\)\s*;?\s*$/.test(attr(node, "onclick"))));
  const reply = link && operationURL(attr(link, "href"), source, "/forum.php", { ...commentScope(target), action: "comment" });
  const replyId = positive(reply?.searchParams.get("rpid"));
  if ((link || hasClass(row, "cl")) && (!replyId || !reply || [...reply.searchParams].some(([key, value]) =>
      !["mod", "action", "tid", "pid", "rpid"].includes(key) && !(key === "extra" && value === "") &&
      !(key === "page" && value === String(page))))) return null;
  const deletes = elements(footer).filter(node => node.tagName === "a" && !hiddenInMarkup(node) &&
    /^\s*modaction\('delcomment',/.test(attr(node, "onclick")));
  const deletionId = deletes[0] && /^\s*modaction\('delcomment',\s*([1-9]\d*)\)\s*;?\s*$/.exec(attr(deletes[0], "onclick"))?.[1];
  if (deletes.length && (deletes.length !== 1 || !deletionId || (replyId && deletionId !== replyId) ||
    attr(deletes[0]!, "href") !== "javascript:;" || !visibleLabel(deletes[0]))) return null;
  const id = replyId ?? deletionId;
  const rawParent = row.attrs.find(({ name }) => name === "data-comment-parent")?.value;
  const parentCommentId = positive(rawParent);
  if (rawParent !== undefined && (!id || !parentCommentId || parentCommentId === id)) return null;
  const exactTime = one(elements(footer).filter(node => node.tagName === "span" && !hiddenInMarkup(node) && attr(node, "title")));
  const time = exactTime ? attr(exactTime, "title") : children(footer).filter(node => !element(node)).map(text).join("")
    .replace(/\s+IP\s*:[\s\S]*$/i, "").replace(/^\s*(?:Posted on|发表于|發表於)\s*/i, "").trim();
  const message = children(content).filter(node => node !== footer && !(element(node) && hasClass(node, "cm-to")))
    .map(node => element(node) ? node.tagName === "br" ? "\n" : visibleLabel(node) : text(node))
    .join("").split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  return time && message
    ? {
        reply,
        row: { ...(id && { id }), ...(parentCommentId && { parentCommentId }),
          memberId, name, time, message, canDelete: Boolean(deletionId) },
      }
    : null;
}

export function nativeCommentList(html: string, url: URL, target: CommentTarget, page: number, replyFor?: string) {
  const fragment = fragmentFrom(html);
  if (children(fragment).some(node => !element(node) && text(node).trim())) return null;
  const parts = elements(fragment);
  const footer = parts.pop();
  if (footer?.tagName !== "div" || !hasClass(footer, "pgs") || !hasClass(footer, "mbm") || hiddenInMarkup(footer)) return null;
  const pages = nativeCommentPageCount(footer, url, target, page);
  if (!pages) return null;
  const context = { kind: "comments" as const, page, pages, hasNext: page < pages };
  if (!parts.length) return pages === 1 ? { ...context, rows: [], count: 0 } : null;
  const title = parts.shift();
  if (title?.tagName !== "h3" || !hasClass(title, "psth") || !["Comments", "点评", "點評"].includes(visibleLabel(title))) return null;
  const summary = parts[0];
  const scores = summary && hasClass(summary, "pstl") && descendants(summary, node => hasClass(node, "cmstarv")).length
    ? aggregateScores(parts.shift()!) : undefined;
  if (scores === null || !parts.length) return null;
  const rows: NonNullable<ReturnType<typeof commentRow>>["row"][] = [];
  let replyURL: URL | undefined;
  for (const part of parts) {
    const parsed = commentRow(part, url, target, page);
    if (!parsed) return null;
    const { row, reply } = parsed;
    if (!row || (row.id && rows.some(previous => previous.id === row.id))) return null;
    if (replyFor && reply && row.id === replyFor) replyURL = reply;
    rows.push(row);
  }
  return { ...context, rows, ...(pages === 1 && { count: rows.length }), ...(scores && { scores }),
    ...(replyURL && { replyURL }) };
}
