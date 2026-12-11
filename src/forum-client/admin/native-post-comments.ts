import { attr, children, controlDisabled, element, descendants, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import {
  byId, changed, direct, exactAction, hiddenPanelFields, invalid, malformed,
  memberIdPattern, named, one, onlyKnownControls, panelActionRoute, stale, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import type { AdminFailure, NativeAdminAccess, NativeAdminPostComment, NativeAdminPostCommentDeleteResult, NativeAdminPostComments } from "./types.js";

const pageSize = 20;
const searchQuery = { action: "postcomment", search: "true" };
const deleteQuery = { action: "postcomment", frame: "no" };
const queryFields = ["message", "searchtid", "searchpid", "author", "authorid", "ip", "starttime", "endtime"];
const emptyFilters = { message: "", searchtid: "", searchpid: "", author: "", ip: "" };
const captions = [
  { title: "Number of Eligible Ratings", heads: ["", "Rating Content", "Author", "Time", "IP Address", ""], empty: "No ratings matching the criteria",
    limit: "The time range you specified exceeds the limit", receipt: "Rating deleted successfully", post: "View Post" },
  { title: "符合条件的点评数", heads: ["", "点评内容", "作者", "时间", "IP 地址", ""], empty: "没有与条件匹配的点评",
    limit: "您指定的时间范围超过限制", receipt: "删除点评成功", post: "查看帖子" },
];
const uncertain = { kind: "uncertain", operation: "native-post-comment-delete" } as const;
const scopeRefusal = { kind: "refused", code: "postcomment_scope" } as const;
const decimal = /^(?:0|[1-9]\d*)$/;

interface SearchForm {
  readonly url: URL;
  readonly fields: Record<string, string>;
  readonly displayedPage: number;
  readonly filters: Record<string, string>;
}
interface ReviewedPage {
  readonly scope: Scope;
  readonly search: SearchForm;
  readonly action: URL;
  readonly fields: Record<string, string>;
  readonly page: NativeAdminPostComments;
}

const has = (node: Element, attribute: string) => node.attrs.some(({ name }) => name === attribute);
const query = (memberId: string) => ({ ...emptyFilters, authorid: memberId, starttime: "0", endtime: "0" });

function formWithin(doc: Node, wrapper: string, id: string, target = "") {
  const box = byId(doc, wrapper);
  const form = byId(doc, id);
  if (!box || box.tagName !== "div" || form?.tagName !== "form" || byId(box, id) !== form || attr(form, "name") !== id ||
    attr(form, "method") !== "post" || attr(form, "target") !== target || attr(form, "enctype") || attr(form, "onsubmit") ||
    descendants(doc, (node) => attr(node, "form") === id || node.tagName === "base").length) return null;
  return form;
}

function field(form: Element, name: string, type: string, known: Set<Element>) {
  const input = named(form, name);
  if (input?.tagName !== "input" || attr(input, "type") !== type || controlDisabled(input) || has(input, "readonly")) return null;
  known.add(input);
  return attr(input, "value");
}

function decodeSearch(doc: Node, scope: Scope, initial: boolean): SearchForm | null {
  const form = formWithin(doc, "searchposts", "postcommentforum");
  if (!form || (initial && hiddenInMarkup(form))) return null;
  const url = exactAction(attr(form, "action"), scope, searchQuery);
  const setup = hiddenPanelFields(form);
  if (!url || !setup) return null;
  const { fields, known } = setup;
  const rawPage = field(form, "page", "hidden", known);
  const displayedPage = Number(rawPage);
  const pp = field(form, "pp", "hidden", known);
  const submit = field(form, "searchsubmit", "submit", known);
  if (!rawPage || !memberIdPattern.test(rawPage) || !Number.isSafeInteger(displayedPage) || !submit || pp === null ||
    (initial ? displayedPage !== 1 || (pp !== "" && pp !== String(pageSize)) : pp !== String(pageSize))) return null;
  const detail = descendants(form, (node) => attr(node, "name") === "detail");
  if (detail.length !== 2 || detail.some((node) => node.tagName !== "input" || attr(node, "type") !== "radio" || controlDisabled(node)) ||
    detail.map((node) => attr(node, "value")).sort().join("") !== "01" ||
    (!initial && (detail.filter((node) => has(node, "checked")).length !== 1 || !detail.some((node) => attr(node, "value") === "1" && has(node, "checked"))))) return null;
  detail.forEach((node) => known.add(node));
  const select = named(form, "perpage");
  const size = select && one(direct(select).filter((node) => node.tagName === "option" && attr(node, "value") === String(pageSize) && !controlDisabled(node)));
  if (select?.tagName !== "select" || has(select, "multiple") || controlDisabled(select) || !size) return null;
  known.add(select);
  const filters: Record<string, string> = {};
  for (const name of queryFields) {
    const value = field(form, name, "text", known);
    if (value === null) return null;
    filters[name] = value;
  }
  return onlyKnownControls(form, known) ? { url, fields: { ...fields, searchsubmit: submit }, displayedPage, filters } : null;
}

function singleLink(cell: Element) {
  return one(direct(cell).filter((node) => node.tagName === "a" && attr(node, "target") === "_blank"));
}

function rowComment(row: Element, source: URL, memberId: string, details: (typeof captions)[number], known: Set<Element>): NativeAdminPostComment | null {
  if (row.tagName !== "tr" || !hasClass(row, "hover") || hiddenInMarkup(row)) return null;
  const cols = direct(row);
  if (cols.length !== 6 || cols.some((cell) => cell.tagName !== "td")) return null;
  const id = field(cols[0]!, "delete[]", "checkbox", known);
  const author = singleLink(cols[2]!);
  const profile = author && safeURL(attr(author, "href"), source.href);
  const username = visibleLabel(author);
  const postLink = singleLink(cols[5]!);
  const post = postLink && safeURL(attr(postLink, "href"), source.href);
  const threadId = post?.searchParams.get("ptid");
  const postId = post?.searchParams.get("pid");
  const displayedAt = visibleLabel(cols[3]);
  if (!id || !memberIdPattern.test(id) || !username || !displayedAt ||
    !profile || profile.origin !== source.origin || profile.hash || profile.pathname !== "/home.php" || profile.searchParams.size !== 2 ||
    profile.searchParams.get("mod") !== "space" || profile.searchParams.get("uid") !== memberId ||
    !post || post.origin !== source.origin || post.hash || post.pathname !== "/forum.php" || post.searchParams.size !== 4 ||
    post.searchParams.get("mod") !== "redirect" || post.searchParams.get("goto") !== "findpost" || visibleLabel(postLink) !== details.post ||
    !threadId || !memberIdPattern.test(threadId) || !postId || !memberIdPattern.test(postId)) return null;
  const control = named(cols[0]!, "delete[]");
  if (!control || hiddenInMarkup(control) || has(control, "checked")) return null;
  return Object.freeze({ id, username, threadId, postId, text: visibleLabel(cols[1]), displayedAt });
}

function pagination(form: Element, scope: Scope, page: number, pages: number, total: number, known: Set<Element>) {
  const controls = descendants(form, (node) => hasClass(node, "pg") && !hiddenInMarkup(node));
  if (pages === 1) return controls.length === 0;
  const pager = one(controls);
  if (!pager || !pager.parentNode || !hasClass(pager.parentNode, "cuspages") || !hasClass(pager.parentNode, "right")) return false;
  const fields = direct(pager);
  if (visibleLabel(one(fields.filter((node) => node.tagName === "em"))) !== String(total) ||
    visibleLabel(one(fields.filter((node) => node.tagName === "strong"))) !== String(page)) return false;
  for (const input of descendants(pager, (node) => node.tagName === "input" && attr(node, "name") === "custompage" && attr(node, "type") === "text")) known.add(input);
  const next = fields.filter((node) => node.tagName === "a" && hasClass(node, "nxt"));
  if (page === pages) return next.length === 0;
  const link = one(next);
  const href = link && attr(link, "href");
  if (!href || !(href === `javascript:page(${page + 1})` || exactAction(href, scope, { action: "postcomment", page: String(page + 1) }))) return false;
  return true;
}

function decodeResult(doc: Node, scope: Scope, memberId: string, displayedPage: number): ReviewedPage | AdminFailure {
  const removal = formWithin(doc, "postlist", "cpform", "postcommentframe");
  if (!removal || hiddenInMarkup(removal)) return malformed;
  const action = exactAction(attr(removal, "action"), scope, deleteQuery);
  const setup = hiddenPanelFields(removal);
  const table = one(direct(removal).filter((node) => node.tagName === "table" && hasClass(node, "tb") && hasClass(node, "fixpadding")));
  const body = table && one(direct(table).filter((node) => node.tagName === "tbody"));
  if (!action || !setup || !body) return malformed;
  const [header, ...rows] = direct(body);
  const title = header && one(direct(header).filter((node) => node.tagName === "th" && hasClass(node, "partition")));
  const prefix = title && children(title).filter((node) => !(element(node) && node.tagName === "a")).map(text).join("").trim();
  const details = prefix && captions.find(({ title }) => prefix.startsWith(`${title} `));
  if (!prefix || !details) return malformed;
  const rawTotal = prefix.slice(details.title.length + 1);
  const total = Number(rawTotal);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const emptyRow = rows[0] && one(direct(rows[0]!).filter((node) => node.tagName === "td" && hasClass(node, "lineheight")));
  if (emptyRow && visibleLabel(emptyRow) === details.limit && rawTotal === "0") return scopeRefusal;
  if (!decimal.test(rawTotal) || !Number.isSafeInteger(total) || displayedPage > pages) return malformed;

  const search = decodeSearch(doc, scope, false);
  if (!search || search.displayedPage !== displayedPage || Object.entries(query(memberId)).some(([name, value]) => search.filters[name] !== value)) return malformed;
  const { fields, known } = setup;
  const submit = field(removal, "postcommentsubmit", "submit", known);
  const all = named(removal, "chkall");
  if (!submit || field(removal, "cids", "hidden", known) === null || all?.tagName !== "input" || attr(all, "type") !== "checkbox" || has(all, "checked")) return malformed;
  known.add(all);
  // In stock Discuz, an empty cids selects the explicit delete[] branch.
  fields.cids = "";
  fields.postcommentsubmit = submit;
  const trailing = rows.at(-1);
  if (trailing?.tagName === "script" && !attr(trailing, "src")) {
    const control = named(removal, "postcommentsubmit");
    if (!control) return malformed;
    const button = /^submit_(postcommentsubmit_[a-z\d]{4})$/i.exec(attr(control, "id"));
    const binding = children(trailing).map(text).join("").trim();
    if (!button || binding !== `_attachEvent(document.documentElement, 'keydown', function (e) { entersubmit(e, '${button[1]}'); });`)
      return malformed;
    rows.pop();
  }
  const footer = rows.pop();
  if (!footer || footer.tagName !== "tr" || !descendants(footer, (node) => node === all).length) return malformed;
  const comments: NativeAdminPostComment[] = [];
  if (total > 0) {
    const head = rows.shift();
    const entered = head && direct(head).map((cell) => visibleLabel(cell));
    if (!head || !hasClass(head, "header") || entered?.length !== details.heads.length ||
      !entered.every((value, index) => value === details.heads[index]) || rows.length !== Math.min(pageSize, total - (displayedPage - 1) * pageSize)) return malformed;
    const ids = new Set<string>();
    for (const row of rows) {
      const comment = rowComment(row, search.url, memberId, details, known);
      if (!comment || ids.has(comment.id)) return malformed;
      ids.add(comment.id);
      comments.push(comment);
    }
  } else if (rows.length !== 1 || visibleLabel(emptyRow) !== details.empty) return malformed;
  if (!pagination(removal, scope, displayedPage, pages, total, known) || !onlyKnownControls(removal, known)) return malformed;
  const page = Object.freeze({ kind: "native-admin-post-comments" as const, memberId, page: displayedPage, pages, total, comments: Object.freeze(comments) });
  return { scope, search, action, fields, page };
}

function confirmsDeletion(doc: Node) {
  const container = byId(doc, "cpcontainer");
  if (!container || byId(doc, "postcommentforum") || byId(doc, "cpform")) return false;
  const scripts = descendants(container, (node) => node.tagName === "script" && !attr(node, "src"))
    .map((node) => children(node).map(text).join("").trim()).filter((value) => value.includes("postcommentforum"));
  return scripts.length === 1 && captions.some(({ receipt }) => scripts[0] === `alert('${receipt}');parent.$('postcommentforum').searchsubmit.click();`);
}

export function createNativeAdminPostComments(panel: NativeAdminPanel): {
  readNativeAdminPostComments(access: NativeAdminAccess, memberId: string): Promise<NativeAdminPostComments | AdminFailure>;
  openNextNativeAdminPostComments(page: NativeAdminPostComments): Promise<NativeAdminPostComments | AdminFailure>;
  deleteNativeAdminPostComments(page: NativeAdminPostComments, ids: readonly string[], approved: boolean): Promise<NativeAdminPostCommentDeleteResult>;
} {
  const reviewed = new WeakMap<NativeAdminPostComments, ReviewedPage>();

  async function runSearch(scope: Scope, search: SearchForm, memberId: string, page: number) {
    const body = new URLSearchParams({ ...search.fields, ...query(memberId), page: String(page), pp: String(pageSize), detail: "1", perpage: String(pageSize) });
    const reply = await panel.readForm(search.url, scope.session, body.toString());
    return "kind" in reply ? reply : decodeResult(reply.doc, scope, memberId, page);
  }

  async function openAuthor(scope: Scope, memberId: string, page = 1) {
    const url = panelActionRoute(scope.dispatch, searchQuery);
    const reply = await panel.request(url, scope.session);
    if ("kind" in reply) return reply;
    const form = decodeSearch(reply.doc, scope, true);
    return form ? runSearch(scope, form, memberId, page) : malformed;
  }

  function review(result: ReviewedPage) {
    reviewed.set(result.page, result);
    return result.page;
  }

  async function readNativeAdminPostComments(access: NativeAdminAccess, memberId: string) {
    const scope = panel.scopeFor(access);
    if (!scope || typeof memberId !== "string" || !memberIdPattern.test(memberId)) return invalid;
    const result = await openAuthor(scope, memberId);
    return "kind" in result ? result : review(result);
  }

  async function openNextNativeAdminPostComments(page: NativeAdminPostComments) {
    const before = reviewed.get(page);
    if (!before || page.page >= page.pages) return invalid;
    const result = await runSearch(before.scope, before.search, page.memberId, page.page + 1);
    if ("kind" in result) return result;
    const earlier = new Set(page.comments.map(({ id }) => id));
    return result.page.total === page.total && !result.page.comments.some(({ id }) => earlier.has(id)) ? review(result) : malformed;
  }

  async function verifyRemoval(scope: Scope, memberId: string, expected: number, removed: ReadonlySet<string>) {
    const first = await openAuthor(scope, memberId);
    if ("kind" in first || first.page.total !== expected) return null;
    const seen = new Set<string>();
    let next = first;
    for (let page = 1; page <= first.page.pages; page++) {
      if (page > 1) {
        const result = await runSearch(scope, next.search, memberId, page);
        if ("kind" in result || result.page.total !== expected) return null;
        next = result;
      }
      for (const { id } of next.page.comments) {
        if (seen.has(id) || removed.has(id)) return null;
        seen.add(id);
      }
    }
    return seen.size === expected ? first : null;
  }

  async function deleteNativeAdminPostComments(page: NativeAdminPostComments, ids: readonly string[], approved: boolean): Promise<NativeAdminPostCommentDeleteResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const before = reviewed.get(page);
    if (!before || !Array.isArray(ids) || !ids.length || before.scope.dispatch.style !== "x5") return invalid;
    const target = new Set<string>(ids);
    const chosen = page.comments.filter(({ id }) => target.has(id));
    if (target.size !== ids.length || chosen.length !== target.size) return invalid;
    const { scope } = before;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    reviewed.delete(page);
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const fresh = await openAuthor(scope, page.memberId, page.page);
      if ("kind" in fresh) return fresh.kind === "refused" || fresh.kind === "session-changed" ? fresh : stale;
      if (fresh.action.href !== before.action.href || fresh.fields.postcommentsubmit !== before.fields.postcommentsubmit || fresh.page.total !== page.total ||
        JSON.stringify(chosen) !== JSON.stringify(fresh.page.comments.filter(({ id }) => target.has(id)))) return stale;
      const body = new URLSearchParams(fresh.fields);
      for (const id of target) body.append("delete[]", id);
      const answer = await panel.request(fresh.action, scope.session, body.toString());
      if ("kind" in answer) return answer.kind === "refused" ? answer : uncertain;
      if (!confirmsDeletion(answer.doc) || !await panel.stillAuthorized(scope)) return uncertain;
      const verified = await verifyRemoval(scope, page.memberId, fresh.page.total - target.size, target);
      return verified ? { kind: "native-admin-post-comment-delete-observed", removed: Object.freeze([...target]), page: review(verified) } : uncertain;
    } finally {
      panel.endWrite();
    }
  }

  return { readNativeAdminPostComments, openNextNativeAdminPostComments, deleteNativeAdminPostComments };
}
