import { activityURL } from "../activity-protocol.js";
import {
  attr,
  controlDisabled,
  descendants,
  element,
  hasClass,
  hiddenInMarkup,
  safeURL,
  text,
  visibleLabel,
  type Element,
  type Node,
} from "../html.js";
import { formhash, hidden, pageNumber, panelDestination, positive } from "./protocol.js";
import type { ModeratorReportItem, ModeratorReportsPage } from "./types.js";

const reportPageSize = "20";
const emptyMessages = ["No new reports or no forum selected", "没有新的举报或没有选择版块"];
const successMessages = [
  "Processing successful, now returning to the management panel",
  "处理成功，现在返回管理面板",
];
const refusalMessages = ["You do not have permission to perform this operation", "您没有权限进行此操作"];

export interface NativeReportRow {
  item: ModeratorReportItem;
  target: string;
  reporterField: string;
  rewardValues: readonly number[];
  currency: string | null;
  canMessage: boolean;
}
export interface NativeReportList {
  page: ModeratorReportsPage;
  submit: { url: URL; token: string } | null;
  rows: ReadonlyMap<string, NativeReportRow>;
}

function one(nodes: Element[]): Element | null {
  return nodes.length === 1 ? nodes[0]! : null;
}
function visible(root: Node, predicate: (node: Element) => boolean) {
  return descendants(root, (node) => !hiddenInMarkup(node) && predicate(node));
}
function formFor(node: Element) {
  return node.tagName === "form" && attr(node, "method").toLowerCase() === "post" &&
    ["", "application/x-www-form-urlencoded"].includes(attr(node, "enctype").toLowerCase());
}
function targetFor(raw: string, source: URL, allowed: readonly string[]) {
  const url = panelDestination(raw, source, "report");
  if (!url || [...url.searchParams.keys()].some((key) =>
    key !== "mod" && key !== "action" && !allowed.includes(key))) return null;
  return url;
}

function reportScope(doc: Node, source: URL, forumId: string) {
  const shell = one(visible(doc, (node) => attr(node, "id") === "ct"));
  const root = shell && one(visible(shell, (node) => hasClass(node, "mdcp")));
  const sidebar = shell && one(visible(shell, (node) => hasClass(node, "tbn")));
  if (!root || !sidebar) return null;
  const active = one(visible(sidebar, (node) => node.tagName === "li" && hasClass(node, "a")));
  const tab = active && one(visible(active, (node) => node.tagName === "a"));
  const destination = tab && targetFor(attr(tab, "href"), source, ["fid"]);
  const navForum = destination?.searchParams.get("fid");
  if (!destination || (navForum && (!positive(navForum) || (forumId !== "0" && navForum !== forumId)))) return null;

  const selector = one(visible(root, (node) => formFor(node) &&
    targetFor(attr(node, "action"), source, []) !== null));
  if (!selector) return null;
  const fields = hidden(selector, ["do", "formhash"]);
  if (fields?.do !== "search" || !formhash(fields.formhash)) return null;
  const pageSize = one(visible(selector, (node) => node.tagName === "input" &&
    attr(node, "name") === "lpp" && !controlDisabled(node)));
  const choose = one(visible(selector, (node) => node.tagName === "select" &&
    attr(node, "name") === "fid" && !controlDisabled(node)));
  if (!pageSize || !choose) return null;
  const size = attr(pageSize, "value");
  if (size !== reportPageSize && !(forumId === "0" && size === "")) return null;
  const options = visible(choose, (node) => node.tagName === "option" && !controlDisabled(node));
  if (!options[0] || attr(options[0], "value") !== "") return null;
  const selected = options.filter((option) => option.attrs.some(({name}) => name === "selected"));
  if (selected.length > 1 || (attr(selected[0] ?? options[0], "value") || "0") !== forumId) return null;
  const forums = [];
  const seen = new Set<string>();
  for (const option of options.slice(1)) {
    const id = attr(option, "value");
    const name = visibleLabel(option);
    if (!positive(id) || !name || seen.has(id)) return null;
    seen.add(id);
    forums.push(Object.freeze({ id, name }));
  }
  if ((forumId !== "0" && !seen.has(forumId)) || (navForum && !seen.has(navForum))) return null;
  return { root, selector, forums: Object.freeze(forums) };
}

function terminalPage(root: Element, source: URL, forumId: string, number: number) {
  const pagers = visible(root, (node) => hasClass(node, "pg"));
  if (pagers.length === 0) return number === 1 ? 1 : null;
  const pager = one(pagers);
  if (!pager) return null;
  const active = one(visible(pager, (node) => node.tagName === "strong"));
  const displayed = one(visible(pager, (node) => node.tagName === "span" &&
    attr(node, "title") !== "" && /^\/\s*\d+/.test(visibleLabel(node))));
  const total = Number(/^\/\s*(\d+)(?:\D|$)/.exec(visibleLabel(displayed ?? undefined))?.[1]);
  if (!active || visibleLabel(active) !== String(number) || !pageNumber(total) || total < number) return null;
  const foundNext = [];
  for (const link of visible(pager, (node) => node.tagName === "a")) {
    const url = targetFor(attr(link, "href"), source, ["fid", "lpp", "page"]);
    if (!url || url.searchParams.get("fid") !== forumId || url.searchParams.get("lpp") !== reportPageSize) return null;
    const rawPage = url.searchParams.get("page") ?? "1";
    const page = Number(rawPage);
    if (!positive(rawPage) || !pageNumber(page) || page > total) return null;
    if (hasClass(link, "nxt")) foundNext.push(page);
  }
  return (number < total ? foundNext.length === 1 && foundNext[0] === number + 1 : foundNext.length === 0)
    ? total : null;
}

function rowReason(cell: Element) {
  const headings = cell.childNodes.filter((node) => element(node) && node.tagName === "strong");
  if (headings.length !== 3) return null;
  const start = cell.childNodes.indexOf(headings[1]!);
  const stop = cell.childNodes.indexOf(headings[2]!);
  const reply = cell.childNodes.slice(start + 1, stop).map((part) =>
    element(part) ? (part.tagName === "br" ? "\n" : visibleLabel(part)) : text(part),
  ).join("").split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  const link = one(visible(cell, (node) => node.tagName === "a"));
  if (!link || link.parentNode !== cell || cell.childNodes.indexOf(link) >= start) return null;
  return { href: attr(link, "href"), message: reply };
}

function targetIds(target: URL, source: URL) {
  const params = target.searchParams;
  if (target.origin === source.origin && target.pathname === "/forum.php" &&
    new Set(params.keys()).size === params.size) {
    if (params.get("mod") === "redirect" && params.get("goto") === "findpost" && params.size === 4) {
      const threadId = params.get("ptid");
      const postId = params.get("pid");
      if (positive(postId) && (threadId === "0" || positive(threadId)))
        return { threadId: threadId === "0" ? null : threadId, postId };
    }
    if (params.get("mod") === "viewthread" && params.size === 2) {
      const threadId = params.get("tid");
      if (positive(threadId)) return { threadId, postId: null };
    }
  }
  return { threadId: null, postId: null };
}

function rowRewards(cell: Element, id: string) {
  const controls = visible(cell, (node) => ["select", "input", "textarea"].includes(node.tagName) &&
    !controlDisabled(node));
  if (!controls.length) return { values: [], currency: null, canMessage: false };
  const [select, message] = controls;
  if (controls.length !== 2 || select?.tagName !== "select" || attr(select, "name") !== `creditsvalue[${id}]` ||
    select.attrs.some(({name}) => name === "multiple" || name === "form") ||
    message?.tagName !== "input" || attr(message, "name") !== `msg[${id}]` ||
    attr(message, "type") !== "text" || attr(message, "value") || message.attrs.some(({name}) => name === "form")) return null;
  if (select.parentNode !== cell) return null;
  const caption = cell.childNodes.slice(0, cell.childNodes.indexOf(select)).map(text).join("")
    .replace(/\s+/g, " ").trim();
  const currency = /^(.+?)\s*[:：]$/.exec(caption)?.[1];
  if (!currency) return null;
  const values = new Set<number>();
  for (const option of visible(select, (node) => node.tagName === "option" && !controlDisabled(node))) {
    const raw = attr(option, "value");
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || String(value) !== raw || values.has(value)) return null;
    values.add(value);
  }
  return values.size ? { values: [...values].sort((a, b) => a - b), currency, canMessage: true } : null;
}

function reportRow(row: Element, source: URL): NativeReportRow | null {
  const cells = row.childNodes.filter(element);
  if (cells.length !== 4 || cells.some((cell) => cell.tagName !== "td" || hiddenInMarkup(cell))) return null;
  const [selection, detail, reporter, credits] = cells as [Element, Element, Element, Element];
  const check = one(visible(selection, (node) => node.tagName === "input" && attr(node, "type") === "checkbox" &&
    attr(node, "name") === "reportids[]" && !controlDisabled(node) && !node.attrs.some(({name}) => name === "form")));
  const id = check && attr(check, "value");
  if (!positive(id) || attr(check!, "id") !== `report_${id}`) return null;
  const supplied = hidden(selection, [`reportuids[${id}]`])?.[`reportuids[${id}]`];
  const profileLink = one(visible(reporter, (node) => node.tagName === "a"));
  const profile = profileLink && activityURL(attr(profileLink, "href"), source);
  if ((!positive(supplied) && supplied !== "0") || profile?.pathname !== "/home.php" ||
    profile.searchParams.size !== 2 || profile.searchParams.get("mod") !== "space" ||
    profile.searchParams.get("uid") !== supplied) return null;
  const reason = rowReason(detail);
  const target = reason && safeURL(reason.href, source.href);
  const reward = rowRewards(credits, id);
  if (!reason || !target || !reward) return null;
  return {
    item: Object.freeze({ id, reporterId: supplied === "0" ? null : supplied, ...targetIds(new URL(target), source), message: reason.message }),
    target,
    reporterField: supplied,
    rewardValues: Object.freeze(reward.values),
    currency: reward.currency,
    canMessage: reward.canMessage,
  };
}

export function decodeNativeReports(doc: Node, source: URL, forumId: string, number: number): NativeReportList | null {
  const scope = reportScope(doc, source, forumId);
  if (!scope) return null;
  const { root, selector, forums } = scope;
  const forms = visible(root, (node) => attr(node, "id") === "reportform");
  const rows = new Map<string, NativeReportRow>();
  const pages = terminalPage(root, source, forumId, number);
  if (pages === null) return null;
  let submit: NativeReportList["submit"] = null;
  let reward: ModeratorReportsPage["reward"] = null;
  if (forms.length === 0) {
    const marker = root.childNodes.filter((node) => node !== selector).map((node) =>
      element(node) ? (node.tagName === "p" ? visibleLabel(node) : "") : text(node),
    ).join(" ").replace(/\s+/g, " ").trim();
    if (pages !== 1 || !emptyMessages.includes(marker)) return null;
  } else {
    const form = one(forms);
    if (!form || !positive(forumId) || !formFor(form)) return null;
    const url = targetFor(attr(form, "action"), source, ["fid"]);
    const token = hidden(form, ["formhash"])?.formhash;
    const button = one(visible(form, (node) => node.tagName === "button" && attr(node, "type") === "submit" &&
      attr(node, "name") === "reportsubmit" && attr(node, "value") === "true" && !controlDisabled(node) &&
      !node.attrs.some(({name}) => ["form", "formaction", "formmethod", "formenctype"].includes(name))));
    const table = one(visible(form, (node) => node.tagName === "table" && attr(node, "id") === "list_modcp_logs"));
    if (!url || url.searchParams.get("fid") !== forumId || !formhash(token) || !button || !table) return null;
    const records = table.childNodes.filter(element).filter((node) => node.tagName === "tbody").flatMap((body) =>
      body.childNodes.filter(element).filter((node) => node.tagName === "tr" && !hiddenInMarkup(node)));
    for (const record of records) {
      if (visible(record, (node) => node === button).length) continue;
      const decoded = reportRow(record, source);
      if (!decoded || rows.has(decoded.item.id)) return null;
      rows.set(decoded.item.id, decoded);
    }
    if (!rows.size || rows.size > Number(reportPageSize)) return null;
    const first = rows.values().next().value!;
    const values = first.rewardValues;
    if ([...rows.values()].some((row) => row.currency !== first.currency || row.rewardValues.length !== values.length ||
      row.rewardValues.some((value, index) => value !== values[index]))) return null;
    if (values.length && first.currency)
      reward = Object.freeze({ min: values[0]!, max: values.at(-1)!, values, currency: first.currency });
    submit = { url, token };
  }
  const page = Object.freeze({
    forumId, page: number, pages, forums, items: Object.freeze([...rows.values()].map(({item}) => item)),
    canResolve: submit !== null, canDelete: false as const, reward,
  });
  return { page, submit, rows };
}

export function nativeReportReceipt(doc: Node, source: URL, forumId: string) {
  const message = one(visible(doc, (node) => attr(node, "id") === "messagetext"));
  if (!message || message.childNodes.some((node) =>
    element(node) ? node.tagName !== "p" || hiddenInMarkup(node) : node.nodeName === "#text" && text(node).trim(),
  )) return null;
  const paragraphs = message.childNodes.filter(element);
  const announcement = one(paragraphs.filter((node) => !hasClass(node, "alert_btnleft")));
  const continuation = one(paragraphs.filter((node) => hasClass(node, "alert_btnleft")));
  const link = continuation && one(visible(continuation, (node) => node.tagName === "a"));
  const destination = link && targetFor(attr(link, "href"), source, ["fid", "lpp"]);
  if (!announcement || announcement.childNodes.some((node) => element(node) && node.tagName !== "script") ||
    !link || !visibleLabel(link) || !destination || destination.searchParams.get("fid") !== forumId ||
    !["", reportPageSize].includes(destination.searchParams.get("lpp") ?? "")) return null;
  const caption = visibleLabel(announcement);
  if (hasClass(message, "alert_right") && !hasClass(message, "alert_error") &&
    !hasClass(message, "alert_info") && successMessages.includes(caption)) return "success";
  if (!hasClass(message, "alert_right") && (hasClass(message, "alert_info") || hasClass(message, "alert_error")) &&
    refusalMessages.includes(caption)) return "refused";
  return null;
}
