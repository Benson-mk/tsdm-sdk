import { attr, children, controlDisabled, descendants, element, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import {
  byId, changed, direct, exactAction, hiddenPanelFields, invalid, malformed, memberIdPattern, named,
  one, onlyKnownControls, panelActionRoute, stale, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import type {
  AdminFailure, NativeAdminAccess, NativeAdminAuthoredPost, NativeAdminAuthoredPostRemovalResult, NativeAdminAuthoredPosts,
} from "./types.js";

const tableListQuery = { action: "postsplit", operation: "manage" };
const searchQuery = { action: "prune" };
const resultsQuery = { action: "prune", frame: "no" };
const pageSize = 20;
const filterNames = ["users", "useip", "keywords", "lengthlimit", "starttime", "endtime"] as const;
const decimal = /^(?:0|[1-9]\d*)$/;
const tableSize = /^(?:0|[1-9]\d*)(?:(?:\.\d{1,2})? (?:KB|MB|GB)| Bytes)?$/;
function calendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const scopeRefusal = { kind: "refused", code: "prune_scope" } as const;
const cutoffRefusal = { kind: "refused", code: "prune_cutoff_unqualified" } as const;
const uncertain = { kind: "uncertain", operation: "native-authored-post-readback" } as const;
const captions = [
  { tables: ["Split Table Name", "Data Size", "Remarks", ""], result: "Number of Eligible Posts",
    headings: ["", "Subject", "Content", "Forum", "Author", "Time"], empty: "No posts matching the criteria",
    limit: "The time range you specified exceeds the limit" },
  { tables: ["分表名称", "数据大小", "备注信息", ""], result: "符合条件的帖子数",
    headings: ["", "标题", "内容", "版块", "作者", "时间"], empty: "没有与条件匹配的帖子",
    limit: "您指定的时间范围超过限制" },
] as const;

interface TableSlot { id: string; name: string }
type FilterName = typeof filterNames[number];
interface SearchForm {
  readonly url: URL;
  readonly fields: Record<string, string>;
  readonly menu: readonly string[] | null;
  readonly table: string;
  readonly number: number;
  readonly pageSize: number;
  readonly filters: Record<FilterName, string>;
}

const has = (node: Element, attribute: string) => node.attrs.some(({ name }) => name === attribute);
const headingsMatch = (row: Element | undefined, names: readonly string[]) =>
  row?.tagName === "tr" && hasClass(row, "header") &&
  direct(row).length === names.length &&
  direct(row).every((node, index) => node.tagName === "th" && visibleLabel(node) === names[index]);

function panelForm(doc: Node, scope: Scope, id: string, route: Record<string, string>, target = "", wrapper?: string) {
  const form = byId(doc, id);
  if (!form || form.tagName !== "form" || attr(form, "name") !== id || attr(form, "method") !== "post" ||
      attr(form, "target") !== target || attr(form, "onsubmit") || attr(form, "enctype") ||
      (wrapper && byId(doc, wrapper) !== form.parentNode) ||
      descendants(doc, (node) => attr(node, "form") === id || node.tagName === "base").length)
    return null;
  const url = exactAction(attr(form, "action"), scope, route);
  return url ? { form, url } : null;
}

function tableRows(form: Element, extraClass?: string) {
  const table = one(direct(form).filter((node) =>
    node.tagName === "table" && hasClass(node, "tb") && hasClass(node, "tb2") &&
    (!extraClass || hasClass(node, extraClass))));
  const body = table && one(direct(table).filter((node) => node.tagName === "tbody"));
  if (!body) return null;
  // The stock submit helper emits its Enter-key script after the footer row.
  const rows = direct(body).filter((node) => node.tagName !== "script");
  return rows.every((node) => node.tagName === "tr") ? rows : null;
}

function input(scope: Element, name: string, type: string, known?: Set<Element>) {
  const field = named(scope, name);
  if (field?.tagName !== "input" || attr(field, "type") !== type ||
      controlDisabled(field) || has(field, "readonly")) return null;
  known?.add(field);
  return field;
}

function memberValue(rows: readonly Element[], labels: readonly string[]) {
  const matches = rows.flatMap((row, index) => {
    const heading = one(direct(row).filter((node) => node.tagName === "td" && hasClass(node, "td27")));
    if (!heading || !labels.includes(visibleLabel(heading).replace(/[:：]$/, "").trim())) return [];
    const next = rows[index + 1];
    return next && hasClass(next, "noborder")
      ? direct(next).filter((node) => node.tagName === "td" && hasClass(node, "rowform"))
      : [];
  });
  return one(matches);
}

function memberAuthorLink(doc: Node, scope: Scope, memberId: string) {
  const query = { action: "members", operation: "edit", uid: memberId };
  const root = byId(doc, "cpcontainer");
  const form = byId(doc, "cpform");
  const tabs = root && one(descendants(root, (node) => node.tagName === "ul" && hasClass(node, "tab1") && !hiddenInMarkup(node)));
  const active = tabs && one(direct(tabs).filter((node) => node.tagName === "li" && hasClass(node, "current")));
  const link = active && one(direct(active).filter((node) => node.tagName === "a"));
  if (!root || !link || !exactAction(attr(link, "href"), scope, query) ||
      !form || !form.parentNode || !hasClass(form.parentNode, "cpcontainer") ||
      form.tagName !== "form" || attr(form, "method") !== "post" || hiddenInMarkup(form) ||
      attr(form, "enctype") !== "multipart/form-data" || !exactAction(attr(form, "action"), scope, query) ||
      !hiddenPanelFields(form)) return null;
  const rows = tableRows(form);
  if (!rows || visibleLabel(memberValue(rows, ["User UID", "用户 UID", "用户UID"])) !== memberId) return null;
  const username = visibleLabel(memberValue(rows, ["Username", "用户名"]));
  const stats = memberValue(rows, ["Statistics", "统计信息"]);
  if (!username || /[,&%?#\x00-\x1f\x7f]/.test(username) || !stats || hiddenInMarkup(stats))
    return null;
  const offered = direct(stats).flatMap((node) => {
    if (node.tagName !== "a" || !hasClass(node, "act") || !visibleLabel(node)) return [];
    const url = exactAction(attr(node, "href"), scope, {
      ...searchQuery, detail: "1", users: username, searchsubmit: "1", perpage: "50", fromumanage: "1",
    });
    return url ? [url] : [];
  });
  return offered.length === 1 ? { username, url: offered[0]! } : null;
}

function inventory(doc: Node, scope: Scope): TableSlot[] | null {
  const found = panelForm(doc, scope, "cpform", tableListQuery);
  if (!found || hiddenInMarkup(found.form) || !hiddenPanelFields(found.form)) return null;
  const rows = tableRows(found.form);
  if (!rows || rows.length < 3 || !captions.some(({ tables }) => headingsMatch(rows[0], tables))) return null;
  const footer = rows.at(-1);
  if (!footer || !input(footer, "postsplit_manage", "submit")) return null;
  const slots: TableSlot[] = [];
  const seen = new Set<string>();
  const physical = /^([a-zA-Z0-9_]*forum_post)(?:_([1-9]\d*))?$/;
  let baseName: string | undefined;
  for (const row of rows.slice(1, -1)) {
    const cells = direct(row);
    if (cells.length !== 4 || cells.some((node) => node.tagName !== "td") ||
        !hasClass(row, "hover") || hiddenInMarkup(row)) return null;
    const name = visibleLabel(cells[0]);
    const match = physical.exec(name);
    if (!match) return null;
    const id = match[2] ?? "0";
    baseName ??= match[1];
    const link = one(direct(cells[3]!).filter((node) => node.tagName === "a"));
    if (match[1] !== baseName || seen.has(id) || !tableSize.test(visibleLabel(cells[1])) ||
        !input(cells[2]!, `memo[${id}]`, "text") ||
        !link || !exactAction(attr(link, "href"), scope, { action: "postsplit", operation: "split", tableid: id }))
      return null;
    seen.add(id);
    slots.push({ id, name });
  }
  return slots[0]?.id === "0" ? slots : null;
}

function select(form: Element, name: string, known: Set<Element>) {
  const node = named(form, name);
  if (node?.tagName !== "select" || has(node, "multiple") || controlDisabled(node)) return null;
  const options = descendants(node, (child) => child.tagName === "option");
  const selected = options.filter((option) => has(option, "selected"));
  if (!options.length || selected.length > 1 || options.some(controlDisabled)) return null;
  known.add(node);
  return { values: options.map((option) => attr(option, "value")), selected: attr(selected[0] ?? options[0]!, "value") };
}

function decodeSearch(doc: Node, scope: Scope): SearchForm | null {
  const found = panelForm(doc, scope, "pruneforum", searchQuery, "", "searchposts");
  if (!found) return null;
  const { form, url } = found;
  const setup = hiddenPanelFields(form);
  if (!setup) return null;
  const { fields, known } = setup;
  const rawPage = input(form, "page", "hidden", known);
  const pp = input(form, "pp", "hidden", known);
  const context = input(form, "fromumanage", "hidden", known);
  const submit = input(form, "searchsubmit", "submit", known);
  if (!rawPage || !pp || !context || !submit || attr(context, "value") !== "1" ||
      !memberIdPattern.test(attr(rawPage, "value")) || !attr(submit, "value")) return null;
  const number = Number(attr(rawPage, "value"));
  const size = Number(attr(pp, "value"));
  const detail = descendants(form, (node) => attr(node, "name") === "detail");
  if (!Number.isSafeInteger(number) || ![20, 50].includes(size) || detail.length !== 2 ||
      detail.some((node) => node.tagName !== "input" || attr(node, "type") !== "radio" || controlDisabled(node)) ||
      detail.map((node) => attr(node, "value")).sort().join("") !== "01" ||
      detail.filter((node) => has(node, "checked")).length !== 1 ||
      !detail.some((node) => attr(node, "value") === "1" && has(node, "checked"))) return null;
  detail.forEach((node) => known.add(node));
  const forums = select(form, "forums", known);
  const perPage = select(form, "perpage", known);
  if (!forums || forums.selected !== "" || !perPage?.values.includes(String(pageSize))) return null;
  const postTable = named(form, "posttableid") ? select(form, "posttableid", known) : null;
  if (postTable && (new Set(postTable.values).size !== postTable.values.length ||
      postTable.values.some((id) => !decimal.test(id)))) return null;

  const values = filterNames.map((name) => {
    const field = input(form, name, "text", known);
    return field ? attr(field, "value") : null;
  });
  if (values.some((value) => value === null) || !onlyKnownControls(form, known)) return null;
  const filters = Object.fromEntries(filterNames.map((name, i) => [name, values[i]!])) as Record<FilterName, string>;
  return { url, fields: { ...fields, searchsubmit: attr(submit, "value") }, number, pageSize: size,
    table: postTable?.selected ?? "0", menu: postTable?.values ?? null, filters };
}

function addTargetLink(raw: string, origin: URL, path: string, expected: Record<string, string>, names: readonly string[] = []) {
  const url = safeURL(raw, origin.href);
  return url && url.origin === origin.origin && !url.hash && url.pathname === path &&
    url.searchParams.size === Object.keys(expected).length + names.length &&
    Object.entries(expected).every(([key, value]) => url.searchParams.getAll(key).length === 1 && url.searchParams.get(key) === value) &&
    names.every((name) => url.searchParams.getAll(name).length === 1 && memberIdPattern.test(url.searchParams.get(name)!))
    ? url : null;
}

function postRow(row: Element, scope: Scope, memberId: string, username: string): NativeAdminAuthoredPost | null {
  const cells = direct(row);
  if (row.tagName !== "tr" || !hasClass(row, "hover") || hiddenInMarkup(row) ||
      cells.length !== 6 || cells.some((node) => node.tagName !== "td")) return null;
  const id = input(cells[0]!, "pidarray[]", "checkbox");
  const postId = id && attr(id, "value");
  if (!postId || !memberIdPattern.test(postId) || !has(id, "checked")) return null;
  const links = [cells[1]!, cells[3]!, cells[4]!].map((cell) =>
    one(direct(cell).filter((node) => node.tagName === "a" && attr(node, "target") === "_blank" && !hiddenInMarkup(node))));
  const [locator, forum, author] = links;
  if (!locator || !forum || !author || visibleLabel(author) !== username) return null;
  const post = addTargetLink(attr(locator, "href"), scope.entry, "/forum.php",
    { mod: "redirect", goto: "findpost", pid: postId }, ["ptid"]);
  const board = addTargetLink(attr(forum, "href"), scope.entry, "/forum.php", { mod: "forumdisplay" }, ["fid"]);
  const profile = addTargetLink(attr(author, "href"), scope.entry, "/home.php", { mod: "space", uid: memberId });
  const displayedAt = visibleLabel(cells[5]);
  return post && board && profile && displayedAt ? Object.freeze({
    postId, threadId: post.searchParams.get("ptid")!, forumId: board.searchParams.get("fid")!,
    subject: visibleLabel(locator), preview: visibleLabel(cells[2]), displayedAt,
  }) : null;
}

function qualifiedPager(node: Element, scope: Scope, total: number, number: number, pages: number) {
  const controls = descendants(node, (child) => hasClass(child, "pg") && !hiddenInMarkup(child));
  if (pages === 1) return controls.length === 0;
  const pager = one(controls);
  if (!pager || !pager.parentNode || !hasClass(pager.parentNode, "cuspages") ||
      !hasClass(pager.parentNode, "right")) return false;
  const fields = direct(pager);
  if (visibleLabel(one(fields.filter((child) => child.tagName === "em"))) !== String(total) ||
      visibleLabel(one(fields.filter((child) => child.tagName === "strong"))) !== String(number)) return false;
  const next = fields.filter((child) => child.tagName === "a" && hasClass(child, "nxt"));
  if (number === pages) return next.length === 0;
  const link = one(next);
  const href = link && attr(link, "href");
  return !!href && (href === `javascript:page(${number + 1})` ||
    !!exactAction(href, scope, { ...searchQuery, page: String(number + 1) }));
}

function decodeResult(
  doc: Node, scope: Scope, requested: { table: string; number: number; size: number; username: string; cutoff: string },
  slots: readonly TableSlot[], memberId: string,
) {
  const form = decodeSearch(doc, scope);
  const output = panelForm(doc, scope, "cpform", resultsQuery, "pruneframe", "postlist");
  if (!form || !output || hiddenInMarkup(output.form) || !hiddenPanelFields(output.form) ||
      form.number !== requested.number || form.pageSize !== requested.size || form.table !== requested.table ||
      form.filters.users !== requested.username || form.filters.endtime !== requested.cutoff ||
      Object.entries(form.filters).some(([key, value]) => !["users", "endtime"].includes(key) && value !== "")) return malformed;
  const offered = form.menu ?? ["0"];
  if (offered.length !== slots.length || slots.some(({ id }) => !offered.includes(id))) return malformed;
  const tableInput = input(output.form, "posttableid", "hidden");
  if (!tableInput) return malformed;
  // The member link and single-table form omit the table parameter. Stock
  // emits an empty hidden slot on those base-table responses.
  const rawTable = attr(tableInput, "value");
  const actualTable = rawTable || (!requested.cutoff || !form.menu ? "0" : "");
  if (actualTable !== requested.table) return malformed;
  const rows = tableRows(output.form, "fixpadding");
  if (!rows?.length || rows[0]?.tagName !== "tr") return malformed;
  const title = one(direct(rows[0]!).filter((node) => node.tagName === "th" && hasClass(node, "partition")));
  const heading = title ? children(title).filter((node) => !(element(node) && node.tagName === "a")).map(text).join("").trim() : "";
  const language = captions.find(({ result }) => heading.startsWith(`${result} `));
  if (!language) return malformed;
  const rawTotal = heading.slice(language.result.length + 1);
  const total = Number(rawTotal);
  if (!decimal.test(rawTotal) || !Number.isSafeInteger(total)) return malformed;
  const pages = Math.max(1, Math.ceil(total / requested.size));
  if (requested.number > pages || !qualifiedPager(output.form, scope, total, requested.number, pages)) return malformed;
  const messages = descendants(output.form, (node) => node.tagName === "h4" &&
    hasClass(node, "infotitle3") && !hiddenInMarkup(node) && !!node.parentNode && hasClass(node.parentNode, "infobox"));
  if (total === 0) {
    const message = visibleLabel(one(messages));
    if (rows.length !== 1 || named(output.form, "prunesubmit")) return malformed;
    if (message === language.limit) return scopeRefusal;
    if (message !== language.empty) return malformed;
    return { form, total, pages, posts: [] as NativeAdminAuthoredPost[] };
  }
  const footer = rows.at(-1);
  if (messages.length || !headingsMatch(rows[1], language.headings) || !footer ||
      !input(footer, "prunesubmit", "submit")) return malformed;
  const entries = rows.slice(2, -1);
  if (entries.length !== Math.min(requested.size, total - (requested.number - 1) * requested.size))
    return malformed;
  const posts: NativeAdminAuthoredPost[] = [];
  for (const row of entries) {
    const post = postRow(row, scope, memberId, requested.username);
    if (!post || posts.some((prior) => prior.postId === post.postId)) return malformed;
    posts.push(post);
  }
  return { form, total, pages, posts };
}

export function createNativeAdminAuthoredPosts(panel: NativeAdminPanel, now: () => number) {
  const snapshots = new WeakMap<NativeAdminAuthoredPosts, NativeAdminAccess>();

  async function readNativeAdminAuthoredPosts(
    access: NativeAdminAccess,
    memberId: string,
    options: { beforeForumDate: string },
  ): Promise<NativeAdminAuthoredPosts | AdminFailure | typeof stale> {
    const scope = panel.scopeFor(access);
    const cutoff = options?.beforeForumDate;
    if (!scope || typeof memberId !== "string" || !memberIdPattern.test(memberId) || !calendarDate(cutoff)) return invalid;
    if (!panel.current(scope.session)) return changed;
    // Stock search treats its current forum day as a moving cutoff. Compare to
    // the earliest current day across UTC offsets and leave a small clock margin.
    const earliestToday = new Date(now() - 13 * 60 * 60 * 1000);
    if (!Number.isFinite(earliestToday.getTime()) || cutoff >= earliestToday.toISOString().slice(0, 10))
      return cutoffRefusal;
    const editor = await panel.request(panelActionRoute(scope.dispatch, { action: "members", operation: "edit", uid: memberId }), scope.session);
    if ("kind" in editor) return editor;
    const author = memberAuthorLink(editor.doc, scope, memberId);
    if (!author) return malformed;
    const list = await panel.request(panelActionRoute(scope.dispatch, tableListQuery), scope.session);
    if ("kind" in list) return list;
    const slots = inventory(list.doc, scope);
    if (!slots) return malformed;
    const initial = await panel.request(author.url, scope.session);
    if ("kind" in initial) return initial;
    const seeded = decodeResult(initial.doc, scope, {
      table: "0", number: 1, size: 50, username: author.username, cutoff: "",
    }, slots, memberId);
    if ("kind" in seeded) return seeded;

    let search = seeded.form;
    const seen = new Set<string>();
    const tables: NativeAdminAuthoredPosts["tables"][number][] = [];
    for (const { id } of slots) {
      const posts: NativeAdminAuthoredPost[] = [];
      let total: number | undefined;
      let pages = 1;
      for (let number = 1; number <= pages; number++) {
        const filters = { users: author.username, useip: "", keywords: "", lengthlimit: "", starttime: "", endtime: cutoff };
        const body = new URLSearchParams({ ...search.fields, ...filters, fromumanage: "1", detail: "1",
          page: String(number), pp: String(pageSize), perpage: String(pageSize), forums: "",
          ...(search.menu && { posttableid: id }),
        });
        const response = await panel.readForm(search.url, scope.session, body.toString());
        if ("kind" in response) return response;
        const result = decodeResult(response.doc, scope, { table: id, number, size: pageSize, username: author.username, cutoff }, slots, memberId);
        if ("kind" in result) return result;
        if (total !== undefined && total !== result.total) return stale;
        total = result.total;
        pages = result.pages;
        search = result.form;
        for (const post of result.posts) {
          if (seen.has(post.postId)) return malformed;
          seen.add(post.postId);
          posts.push(post);
        }
      }
      tables.push(Object.freeze({ tableId: id, posts: Object.freeze(posts) }));
    }
    const snapshot = Object.freeze({ kind: "native-admin-authored-posts" as const, memberId, username: author.username,
      beforeForumDate: cutoff, tables: Object.freeze(tables) });
    snapshots.set(snapshot, access);
    return snapshot;
  }

  async function verifyNativeAdminAuthoredPostRemoval(
    before: NativeAdminAuthoredPosts,
    removedPostIds: readonly string[],
  ): Promise<NativeAdminAuthoredPostRemovalResult> {
    const access = snapshots.get(before);
    if (!access || !Array.isArray(removedPostIds) || !removedPostIds.length) return invalid;
    const scope = panel.scopeFor(access);
    if (!scope || !panel.current(scope.session)) return changed;
    const removed = [...removedPostIds];
    const chosen = new Set(removed);
    const expected = new Map<string, { tableId: string; threadId: string; forumId: string }>();
    let matched = 0;
    for (const { tableId, posts } of before.tables) {
      for (const { postId, threadId, forumId } of posts) {
        if (chosen.has(postId)) matched++;
        else expected.set(postId, { tableId, threadId, forumId });
      }
    }
    if (chosen.size !== removed.length || matched !== removed.length) return invalid;
    const remaining = await readNativeAdminAuthoredPosts(access, before.memberId, { beforeForumDate: before.beforeForumDate });
    if (remaining.kind !== "native-admin-authored-posts") return uncertain;
    if (remaining.username !== before.username || remaining.tables.length !== before.tables.length ||
        before.tables.some(({ tableId }) => !remaining.tables.some((table) => table.tableId === tableId)))
      return uncertain;
    for (const { tableId, posts } of remaining.tables) {
      for (const { postId, threadId, forumId } of posts) {
        const previous = expected.get(postId);
        if (!previous || previous.tableId !== tableId || previous.threadId !== threadId || previous.forumId !== forumId)
          return uncertain;
        expected.delete(postId);
      }
    }
    if (expected.size) return uncertain;
    return { kind: "native-admin-authored-post-removal-observed", removed: Object.freeze(removed), remaining };
  }

  return { readNativeAdminAuthoredPosts, verifyNativeAdminAuthoredPostRemoval };
}
