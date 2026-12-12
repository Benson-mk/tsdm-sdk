import { operationURL } from "../account-forms.js";
import {
  attr, children, controlDisabled, descendants, element, hasClass, hiddenInMarkup, visibleLabel, type Element, type Node,
} from "../html.js";
import { within } from "../special/native-thread-surface.js";
import { formhash, hidden, pageNumber, positive, type PanelFields } from "./protocol.js";
import type { ModeratorSearchItem, ModeratorSearchKind, ModeratorSearchPage } from "./types.js";

export const searchOps = { threads: "thread", posts: "post" } as const;
export const searchFilters = {
  threads: ["threadoption", "users", "keywords", "starttime", "endtime", "viewsmore", "viewsless",
    "repliesmore", "repliesless", "noreplydays", "typeid"],
  posts: ["threadoption", "users", "keywords", "useip", "starttime", "endtime"],
} as const;
const postDate = /^(?:0|\d{4}-\d{1,2}-\d{1,2})$/;
const tableId = /^(?:0|[1-9]\d{0,17})$/;
type Choice = { id: string; label: string };
interface SearchForm {
  url: URL;
  values: PanelFields;
  choices: Record<string, Choice[]>;
  table: string;
  endtimeFixed: boolean;
}
export interface NativePrunablePost {
  item: ModeratorSearchItem;
  locator: URL;
}
export interface NativePostDeletionOffer {
  url: URL;
  fields: PanelFields;
  posts: Map<string, NativePrunablePost>;
}
export interface NativeSearchView {
  page: ModeratorSearchPage;
  form: SearchForm;
  total: number;
  links: Map<number, URL>;
  deletion: NativePostDeletionOffer | null;
}
export interface NativeSearchTarget {
  url: URL;
  values: PanelFields;
  table: string;
  fixedEndtime: string | null;
}

function one(nodes: Element[]): Element | undefined {
  return nodes.length === 1 ? nodes[0] : undefined;
}
function visible(root: Node, matches: (node: Element) => boolean) {
  return descendants(root, (node) => !hiddenInMarkup(node) && matches(node));
}
function has(node: Element, name: string) {
  return node.attrs.some((item) => item.name === name);
}
function route(raw: string, url: URL, kind: ModeratorSearchKind) {
  return operationURL(raw, url, "/forum.php", { mod: "modcp", action: "thread", op: searchOps[kind] });
}
function normalizedForum(id: string | null) {
  return id === null || id === "" ? "0" : id;
}
function choices(select: Element, matches: (id: string) => boolean) {
  if (select.tagName !== "select" || has(select, "multiple") || controlDisabled(select)) return null;
  const options = visible(select, (node) => node.tagName === "option" && !controlDisabled(node));
  const offered = options.map((node) => ({ id: attr(node, "value"), label: visibleLabel(node) }));
  const selected = options.filter((node) => has(node, "selected"));
  if (!offered.length || selected.length > 1 || offered.some(({ id, label }) => !matches(id) || !label) ||
    new Set(offered.map(({ id }) => id)).size !== offered.length) return null;
  return { offered, value: selected.length ? attr(selected[0]!, "value") : offered[0]!.id };
}
function parseForm(pane: Element, source: URL, kind: ModeratorSearchKind, forumId: string, table: string) {
  const forms = visible(pane, (node) => node.tagName === "form" && !attr(node, "id") &&
    route(attr(node, "action"), source, kind)?.searchParams.size === 3);
  const form = one(forms);
  if (!form || attr(form, "method").toLowerCase() !== "post") return null;
  const fixed = hidden(form, ["do", "formhash"]);
  if (fixed?.do !== "search" || !formhash(fixed.formhash)) return null;
  const submitName = kind === "threads" ? "submit" : "searchsubmit";
  const controls = new Map<string, Element>();
  const allowed = new Set(["do", "formhash", "fid", submitName, ...searchFilters[kind], ...(kind === "posts" ? ["posttableid"] : [])]);
  for (const control of descendants(form, (node) => ["select", "input", "textarea", "button"].includes(node.tagName))) {
    const name = attr(control, "name");
    if (!allowed.has(name) || controls.has(name) || has(control, "form") ||
      hiddenInMarkup(control)) return null;
    controls.set(name, control);
  }
  const button = controls.get(submitName);
  if (button?.tagName !== "button" || attr(button, "type") !== "submit" || attr(button, "id") !== "searchsubmit" ||
    attr(button, "value") !== "true" || controlDisabled(button) || has(button, "formaction") || has(button, "formmethod")) return null;
  const selections: Record<string, Choice[]> = {};
  const values: PanelFields = {};
  const select = (name: string, allowedValue: (id: string) => boolean) => {
    const control = controls.get(name);
    const selected = control && choices(control, allowedValue);
    if (!selected) return false;
    selections[name] = selected.offered;
    values[name] = selected.value;
    return true;
  };
  const threadChoices = kind === "threads" ? ["0", "1", "2", "3", "4", "5", "999", "888"] : ["0", "1", "2"];
  if (!select("fid", (id) => !id || id === "0" || positive(id)) || normalizedForum(values.fid!) !== forumId ||
    !select("threadoption", (id) => threadChoices.includes(id))) return null;
  if (kind === "threads" && !select("typeid", (id) => !id || id === "0" || positive(id))) return null;
  if (kind === "posts" && controls.has("posttableid") && !select("posttableid", (id) => tableId.test(id))) return null;
  if (kind === "posts" && (values.posttableid ?? "0") !== table) return null;
  let endtimeFixed = false;
  for (const key of searchFilters[kind]) {
    if (Object.hasOwn(values, key)) continue;
    const control = controls.get(key);
    if (control?.tagName !== "input" || attr(control, "type") !== "text") return null;
    const locked = controlDisabled(control) || has(control, "readonly");
    if (locked && (kind !== "posts" || key !== "endtime" || !controlDisabled(control))) return null;
    if (locked) endtimeFixed = true;
    values[key] = attr(control, "value");
  }
  return { url: route(attr(form, "action"), source, kind)!, values, choices: selections, table, endtimeFixed };
}

function scopeBoard(node: Element, source: URL) {
  const link = operationURL(attr(node, "href"), source, "/forum.php", { mod: "forumdisplay" });
  return link?.searchParams.size === 2 && link.searchParams.has("fid") ? normalizedForum(link.searchParams.get("fid")) : null;
}
function forumTotal(pane: Element, source: URL, forumId: string, kind: ModeratorSearchKind) {
  const headingClass = kind === "threads" ? "pbm" : "mtm";
  const otherClass = kind === "threads" ? "ptm" : "mbm";
  const heading = one(visible(pane, (node) => node.tagName === "h2" && hasClass(node, headingClass) && hasClass(node, otherClass)));
  if (!heading) return null;
  const board = one(visible(heading, (node) => node.tagName === "a" && hasClass(node, "xi2")));
  const count = visibleLabel(one(visible(heading, (node) => node.tagName === "strong")));
  return board && scopeBoard(board, source) === forumId && /^\d+$/.test(count) && Number.isSafeInteger(Number(count)) ? Number(count) : null;
}
function item(row: Element, source: URL, kind: ModeratorSearchKind, forumId: string, subjectCell: Element) {
  const authorCell = visible(row, (node) => node.tagName === "td" && hasClass(node, "by"))[0];
  const author = authorCell && one(visible(authorCell, (node) => node.tagName === "cite"));
  const authorLink = author && one(visible(author, (node) => node.tagName === "a"));
  const profile = authorLink && operationURL(attr(authorLink, "href"), source, "/home.php", { mod: "space" });
  const uid = profile?.searchParams.get("uid");
  let threadId: string | null | undefined;
  let id: string | null | undefined;
  let subject = "";
  let message = "";
  let locator: URL | null = null;
  if (kind === "threads") {
    const marker = one(visible(subjectCell, (node) => node.tagName === "span" && /^thread_\d+$/.test(attr(node, "id"))));
    const link = marker && one(visible(marker, (node) => node.tagName === "a"));
    const target = link && operationURL(attr(link, "href"), source, "/forum.php", { mod: "viewthread" });
    threadId = target?.searchParams.get("tid");
    if (target?.searchParams.size !== 2 || `thread_${threadId}` !== attr(marker!, "id")) return null;
    id = threadId;
    subject = visibleLabel(link);
  } else {
    const candidates = children(subjectCell).filter(element).filter((node) => node.tagName === "a" && !hiddenInMarkup(node));
    const link = one(candidates);
    const target = link && operationURL(attr(link, "href"), source, "/forum.php", { mod: "redirect", goto: "findpost" });
    if (!target || [...target.searchParams.keys()].some((key) => !["mod", "goto", "pid", "ptid", "modthreadkey"].includes(key))) return null;
    locator = target;
    id = target.searchParams.get("pid");
    threadId = target.searchParams.get("ptid");
    const boardCell = one(visible(row, (node) => node.tagName === "td" && hasClass(node, "frm")));
    const linkToBoard = boardCell && one(visible(boardCell, (node) => node.tagName === "a"));
    const fid = linkToBoard && scopeBoard(linkToBoard, source);
    if (!positive(fid) || (forumId !== "0" && fid !== forumId)) return null;
    forumId = fid;
    subject = visibleLabel(link);
    const excerpt = one(visible(subjectCell, (node) => node.tagName === "span" && hasClass(node, "xg1")));
    if (!excerpt) return null;
    message = visibleLabel(excerpt);
  }
  if (!positive(id) || !positive(threadId) || !subject || !author) return null;
  const value = Object.freeze({ id, forumId, threadId, subject, message, author: visibleLabel(author),
    authorId: profile?.searchParams.size === 2 && positive(uid) ? uid : null });
  return { value, locator, row };
}

function postDeletionOffer(
  form: Element,
  url: URL,
  fields: PanelFields,
  items: Iterable<NonNullable<ReturnType<typeof item>>>,
): NativePostDeletionOffer | null {
  const controls = descendants(form, (node) => ["input", "button", "textarea", "select"].includes(node.tagName) &&
    !controlDisabled(node));
  const allowed = ["formhash", "fid", "do", "posttableid", "delete[]", "deletesubmit", "nocredit", "chkall", "custompage"];
  if (controls.some((node) => !allowed.includes(attr(node, "name")) || has(node, "form")) ||
    Object.keys(fields).some((name) => controls.filter((node) => attr(node, "name") === name).length !== 1)) return null;
  const submit = one(controls.filter((node) => attr(node, "name") === "deletesubmit"));
  const credit = one(controls.filter((node) => attr(node, "name") === "nocredit"));
  const isCheckbox = (node: Element) => node.tagName === "input" && attr(node, "type") === "checkbox" && !hiddenInMarkup(node);
  if (!submit || submit.tagName !== "button" || attr(submit, "type") !== "submit" || attr(submit, "value") !== "true" ||
    hiddenInMarkup(submit) || has(submit, "formaction") || has(submit, "formmethod") ||
    !credit || !isCheckbox(credit) || attr(credit, "value") !== "1") return null;
  const selections = controls.filter((node) => attr(node, "name") === "delete[]");
  const posts = new Map<string, NativePrunablePost>();
  for (const { value, locator, row } of items) {
    const matching = selections.filter((node) => within(node, row));
    if (!matching.length) continue;
    const check = one(matching);
    if (!check || !locator || !isCheckbox(check) || attr(check, "value") !== value.id) return null;
    posts.set(value.id, { item: value, locator });
  }
  return posts.size && posts.size === selections.length
    ? { url, fields: { ...fields, deletesubmit: "true" }, posts } : null;
}

function readRows(list: Element, source: URL, kind: ModeratorSearchKind, forumId: string, table: string) {
  const form = one(visible(list, (node) => node.tagName === "form" && attr(node, "id") === "moderate"));
  if (!form || attr(form, "method").toLowerCase() !== "post") return null;
  const action = attr(form, "action");
  let postFields: PanelFields | null = null;
  if (kind === "threads") {
    const url = operationURL(action, source, "/forum.php", { mod: "topicadmin", action: "moderate", fid: forumId, infloat: "yes", nopost: "yes" });
    const fields = hidden(form, ["formhash", "frommodcp"]);
    if (url?.searchParams.size !== 5 || fields?.frommodcp !== "1" || !formhash(fields.formhash)) return null;
  } else {
    const fields = hidden(form, ["formhash", "fid", "do", "posttableid"]);
    if (route(action, source, kind)?.searchParams.size !== 3 || !fields || !Object.hasOwn(fields, "fid") ||
      normalizedForum(fields.fid!) !== forumId || fields.do !== "delete" || fields.posttableid !== table || !formhash(fields.formhash)) return null;
    postFields = fields;
  }
  const results = one(children(form).filter(element).filter((node) => node.tagName === "table" && !hiddenInMarkup(node)));
  if (!results) return null;
  const bodies = children(results).filter(element).filter((node) => node.tagName === "tbody" && !hasClass(node, "th"));
  const rows = bodies.flatMap((body) => children(body).filter(element).filter((node) =>
    node.tagName === "tr" && !hasClass(node, "th") && !hasClass(node, "bw0_all")));
  const items = new Map<string, NonNullable<ReturnType<typeof item>>>();
  for (const row of rows) {
    if (hiddenInMarkup(row)) return null;
    const subject = one(children(row).filter(element).filter((node) => node.tagName === "th" && !hiddenInMarkup(node)));
    const found = subject && item(row, source, kind, forumId, subject);
    if (!found || items.has(found.value.id)) return null;
    items.set(found.value.id, found);
  }
  if (!items.size) return null;
  const deletion = postFields ? postDeletionOffer(form, route(action, source, kind)!, postFields, items.values()) : null;
  return { items: [...items.values()].map(({ value }): ModeratorSearchItem => value), deletion };
}

function pagination(list: Element | undefined, source: URL, kind: ModeratorSearchKind, fid: string, table: string, number: number, stored: boolean) {
  const links = new Map<number, URL>();
  const pagers = list ? visible(list, (node) => hasClass(node, "pg")) : [];
  if (!pagers.length) return number === 1 ? { links, pages: 1 } : null;
  const pager = one(pagers);
  if (!pager || visibleLabel(one(visible(pager, (node) => node.tagName === "strong"))) !== String(number)) return null;
  for (const link of visible(pager, (node) => node.tagName === "a")) {
    const target = route(attr(link, "href"), source, kind);
    const query = target?.searchParams;
    const active = query?.get("page");
    if (!target || !query || !active || !positive(active) || !pageNumber(Number(active)) ||
      [...query.keys()].some((key) => !["mod", "action", "op", "fid", "do", "posttableid", "page"].includes(key)) ||
      normalizedForum(query.get("fid")) !== fid || (query.get("do") ?? "") !== (stored ? "list" : "") ||
      (kind === "posts" ? query.get("posttableid") !== table : Boolean(query.get("posttableid")))) return null;
    const n = Number(active);
    if ((hasClass(link, "nxt") && n !== number + 1) || (hasClass(link, "prev") && n !== number - 1) ||
      (links.has(n) && links.get(n)?.href !== target.href)) return null;
    links.set(n, target);
  }
  return links.size ? { links: stored ? links : new Map<number, URL>(), pages: Math.max(number, ...links.keys()) } : null;
}

const refusals: Record<string, string> = {
  "Insufficient search criteria! You should set at least one search condition among keyword, post author, or posting IP": "search-condition",
  "Time range error! Moderators can only delete posts from the past 1 week, super moderators can delete posts within 2 weeks, please reselect the start time": "search-date-range",
  "The keyword you entered is invalid! Each keyword must consist of at least 2 Chinese characters or 4 English characters": "search-keyword",
};

export function decodeNativeSearch(doc: Node, source: URL, kind: ModeratorSearchKind, forumId: string, table: string, number: number,
  expected?: NativeSearchTarget, afterFirst = false) {
  const content = one(visible(doc, (node) => attr(node, "id") === "ct"));
  const pane = content && one(visible(content, (node) => hasClass(node, "mdcp")));
  const tabs = pane && one(visible(pane, (node) => node.tagName === "ul" && hasClass(node, "tb")));
  const active = tabs && one(visible(tabs, (node) => node.tagName === "li" && hasClass(node, "a")));
  const link = active && one(visible(active, (node) => node.tagName === "a"));
  if (!pane || !link || !route(attr(link, "href"), source, kind)) return null;
  const form = parseForm(pane, source, kind, forumId, table);
  if (!form) return null;
  const errors = visible(pane, (node) => node.tagName === "p" && hasClass(node, "xi1"));
  if (errors.length) {
    const code = errors.length === 1 && refusals[visibleLabel(errors[0])];
    return code ? { kind: "refused", code } as const : null;
  }
  if (expected) {
    if ((expected.fixedEndtime !== null) !== form.endtimeFixed) return null;
    for (const key of searchFilters[kind]) {
      // The thread template reads typeid from the request instead of the saved search.
      if (key === "typeid" && afterFirst && !form.values.typeid) continue;
      const fallback = key === "threadoption" ? "0" : "";
      const value = key === "endtime" && expected.fixedEndtime !== null
        ? expected.fixedEndtime : expected.values[key] ?? fallback;
      if (form.values[key] !== value) return null;
    }
  }
  const listNodes = descendants(pane, (node) => attr(node, "id") === "threadlist");
  const list = listNodes[0];
  if (listNodes.length > 1 || (list && hiddenInMarkup(list))) return null;
  const displaysResults = !!expected || (kind === "threads" && forumId !== "0");
  const total = displaysResults ? forumTotal(pane, source, forumId, kind) : 0;
  if (total === null || (total > 0) !== Boolean(list)) return null;
  const rows = list ? readRows(list, source, kind, forumId, table) : { items: [], deletion: null };
  if (!rows || rows.items.length > total) return null;
  const { items, deletion } = rows;
  const pager = pagination(list, source, kind, forumId, table, number, !!expected);
  if (!pager) return null;
  const menu = (name: string) => Object.freeze((form.choices[name] ?? []).map((choice) => Object.freeze(choice)));
  const page = Object.freeze({ kind, forumId, page: number, pages: pager.pages, items: Object.freeze(items),
    canSearch: kind === "posts" || forumId !== "0", canDelete: !!deletion,
    native: Object.freeze({ forums: Object.freeze(menu("fid").filter(({ id }) => positive(id))),
      postTables: menu("posttableid"), postTableId: kind === "posts" ? table : null,
      filterValues: Object.freeze(Object.fromEntries(searchFilters[kind].map((key) => [key, form.values[key]!]))),
      threadOptions: menu("threadoption"), threadTypes: menu("typeid"), endtimeFixed: form.endtimeFixed }),
  });
  return { kind: "native-search", view: { page, form, total, links: pager.links, deletion } } as const;
}

export function nativeSearchTarget(view: NativeSearchView, conditions: PanelFields): NativeSearchTarget | null {
  const { kind, forumId } = view.page;
  const { form } = view;
  const { posttableid, ...values } = conditions;
  if (values.threadoption && !form.choices.threadoption?.some(({ id }) => id === values.threadoption)) return null;
  if (values.typeid && !form.choices.typeid?.some(({ id }) => id === values.typeid)) return null;
  const table = posttableid ?? form.table;
  if (posttableid !== undefined && !(form.choices.posttableid ?? [{ id: "0" }]).some(({ id }) => id === table)) return null;
  if (kind === "threads") {
    if (Object.entries(values).every(([key, value]) => (key === "threadoption" || key === "typeid") ? value === "0" : !value)) return null;
    if (["viewsmore", "viewsless", "repliesmore", "repliesless", "noreplydays"].some((key) => values[key] && !tableId.test(values[key]!))) return null;
  } else {
    if ((!values.users && !values.keywords && !values.useip) || (form.endtimeFixed && values.endtime)) return null;
    const start = values.starttime || form.values.starttime;
    if (!start || !postDate.test(start)) return null;
    values.starttime = start;
    if (!form.endtimeFixed) {
      const end = values.endtime || form.values.endtime;
      if (!end || !postDate.test(end) || (start === "0" && end === "0")) return null;
      values.endtime = end;
    }
  }
  const url = new URL(form.url);
  url.searchParams.set("do", "search");
  url.searchParams.set(kind === "threads" ? "submit" : "searchsubmit", "true");
  url.searchParams.set("fid", forumId);
  if (kind === "posts") url.searchParams.set("posttableid", table);
  for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
  return { url, table, values, fixedEndtime: form.endtimeFixed ? form.values.endtime! : null };
}
