import { operationURL } from "../account-forms.js";
import {
  attr,
  children,
  descendants,
  documentFrom,
  element,
  hasClass,
  hiddenInMarkup,
  text,
  type Element,
  type Node,
} from "../html.js";
import { positive } from "../posts/forms.js";

export function within(node: Node, ancestor: Node) {
  for (
    let current: Node | null = node;
    current && "parentNode" in current;
    current = current.parentNode
  ) {
    if (current === ancestor) return true;
  }
  return false;
}

export function nativeThreadPage(
  body: string | Node,
  source: URL,
  target: { boardId: string; threadId: string },
): { doc: Node; posts: Element[] } | null {
  const doc = typeof body === "string" ? documentFrom(body) : body;
  const lists = descendants(doc, (node) => attr(node, "id") === "postlist");
  const bases = descendants(doc, (node) => node.tagName === "base");
  const list = lists[0];
  if (
    lists.length !== 1 || !list || hiddenInMarkup(list) ||
    (bases.length && (
      bases.length !== 1 ||
      attr(bases[0]!, "href") !== `${source.origin}/` ||
      attr(bases[0]!, "target")
    ))
  )
    return null;
  const identities = descendants(doc, (node) =>
    node.tagName === "script" && !attr(node, "src") && !within(node, list),
  ).flatMap((node) => {
    const code = children(node).map(text).join("");
    const match = /^\s*var fid = parseInt\('([1-9]\d*)'\), tid = parseInt\('([1-9]\d*)'\);\s*$/.exec(code);
    return match ? [match] : [];
  });
  const identity = identities[0];
  if (
    identities.length !== 1 ||
    identity?.[1] !== target.boardId ||
    identity[2] !== target.threadId
  )
    return null;
  const posts = children(list).filter(element).filter((node) =>
    /^post_[1-9]\d*$/.test(attr(node, "id")),
  );
  const ids = new Set(posts.map((post) => attr(post, "id")));
  return ids.size === posts.length ? { doc, posts } : null;
}

export function nativePostTable(post: Element): Element | undefined {
  if (hiddenInMarkup(post)) return undefined;
  const tables = children(post).filter(element).filter((node) =>
    node.tagName === "table" &&
    attr(node, "id") === `pid${attr(post, "id").slice(5)}` &&
    (hasClass(node, "plhin") || hasClass(node, "tsdm_post_t")),
  );
  return tables.length === 1 ? tables[0] : undefined;
}

export function nativeMemberLink(anchor: Element, source: URL) {
  const url = operationURL(attr(anchor, "href"), source, "/home.php", { mod: "space" });
  return url && url.searchParams.size === 2 ? positive(url.searchParams.get("uid")) : null;
}

export function nativePostAuthor(table: Element, source: URL) {
  const message = nativePostMessage(table, attr(table, "id").slice(3));
  if (!message) return null;
  const anchors = descendants(table, (node) => {
    const header = node.parentNode;
    if (
      node.tagName !== "a" || hiddenInMarkup(node) || within(node, message) ||
      !header || !element(header) || !hasClass(header, "authi")
    )
      return false;
    const info = header.parentNode;
    return hasClass(node, "xw1") ||
      (hasClass(node, "xi2") && info && element(info) && hasClass(info, "pti")) === true;
  });
  return anchors.length === 1 ? nativeMemberLink(anchors[0]!, source) : null;
}

export function nativePostMessage(table: Element, postId: string): Element | undefined {
  const messages = descendants(table, (node) =>
    attr(node, "id") === `postmessage_${postId}` && hasClass(node, "t_f"),
  );
  return messages.length === 1 ? messages[0] : undefined;
}
