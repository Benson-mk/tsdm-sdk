import { attr, children, descendants, element, hasClass, hiddenInMarkup, text, type Element, type Node } from "./html.js";

const uniqueVisibleId = (doc: Node, id: string): Element | undefined => {
  const nodes = descendants(doc, node => attr(node, "id") === id && !hiddenInMarkup(node));
  return nodes.length === 1 ? nodes[0] : undefined;
};

export function dayIndex(value: string) {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.getTime() / 86_400_000 : null;
}

export function forumClockFromDocument(doc: Node) {
  const footer = uniqueVisibleId(doc, "ft");
  const info = footer && uniqueVisibleId(footer, "debuginfo");
  const parent = info?.parentNode;
  if (!parent || !element(parent) || parent.tagName !== "p" || !hasClass(parent, "xs0")) return null;
  const value = children(parent).filter((node) => !element(node)).map(text).join("").trim();
  const match = /^GMT([+-]\d{1,2}(?:\.\d+)?)?,\s+(\d{4}-\d{1,2}-\d{1,2})\s+\d{1,2}:\d{2}(?::\d{2})?(?: [AP]M)?$/i.exec(value);
  const day = match && dayIndex(match[2]!);
  return day === null ? null : { day, offset: Number(match![1] ?? "0") };
}
