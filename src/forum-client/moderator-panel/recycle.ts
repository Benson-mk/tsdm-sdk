import type {
  ModeratorRecycleBinKind,
  ModeratorRecycleMode,
  ModeratorRecycleItem,
  ModeratorRecycleBinPage,
  ModeratorRecycleResult,
} from "./types.js";
import type {
  PanelFailure,
  PanelLoginOffer,
  PanelSelectionOutcome,
} from "./types.js";
import type { ActivitySession } from "../activity-client.js";
import { nativeIdentity, operationURL } from "../account-forms.js";
import { id, record, string } from "../activity-protocol.js";
import {
  attr,
  controlDisabled,
  descendants,
  hasClass,
  hiddenInMarkup,
  label,
  type Element,
  type Node,
} from "../html.js";
import {
  activePanelTab,
  authorLink,
  hasNext,
  offeredEmpty,
  panelForms,
  selectedForum,
  selectedRows,
} from "./native.js";
import {
  addQuery,
  assessSelection,
  discoverPanelMode,
  exactFields,
  formhash,
  hidden,
  jsonV4Read,
  jsonV4Write,
  pageNumber,
  panelDestination,
  panelRefusal,
  panelRoute,
  positive,
  validSelection,
  type PanelContext,
  type PanelFields,
} from "./protocol.js";

type BinAction = "restore" | "delete";
const actions = { threads: "recyclebin", posts: "recyclebinpost" } as const;
const postFilters = ["keywords", "users", "starttime", "endtime"];
const threadFilters = [
  ...postFilters,
  "threadoption",
  "typeid",
  "viewsmore",
  "viewsless",
  "repliesmore",
  "repliesless",
  "noreplydays",
];
const binIncludes = (kind: ModeratorRecycleBinKind) =>
  kind === "threads" ? threadFilters : postFilters;
interface BinSearch {
  url: URL;
  token: string;
  filters: readonly string[];
  posttable?: string;
}
interface NativeBinScope {
  readonly postTableId?: string;
}
interface BinBinding {
  owner: ActivitySession;
  nativeOnly: boolean;
  structured: boolean;
  filtered: boolean;
  posttable?: string;
  scope?: NativeBinScope;
  fields: PanelFields | null;
  search: BinSearch | null;
}
interface BinData extends Omit<BinBinding, "owner" | "nativeOnly"> {
  items: ModeratorRecycleItem[];
  number: number;
  hasNext: boolean;
  restore: boolean;
  clear: boolean;
}
const digits = (value: unknown): value is string =>
  typeof value === "string" && /^\d+$/.test(value);
const postTableId = (value: unknown): value is string =>
  digits(value) && /^(?:0|[1-9]\d*)$/.test(value) && Number.isSafeInteger(Number(value));

function offeredPostTable(form: Element, table: string) {
  const menus = descendants(form, (node) => attr(node, "name") === "posttableid");
  if (!menus.length) return table === "0";
  const menu = menus[0]!;
  if (menus.length !== 1 || menu.tagName !== "select" || controlDisabled(menu)) return false;
  const options = descendants(menu, (node) => node.tagName === "option");
  const selected = options.filter((option) => option.attrs.some(({ name }) => name === "selected"));
  const values = options.map((option) => attr(option, "value"));
  return selected.length === 1 && attr(selected[0]!, "value") === table &&
    !controlDisabled(selected[0]!) && values.every(postTableId) && new Set(values).size === values.length;
}

function scopedBinItem(kind: ModeratorRecycleBinKind, row: Element, rowId: string, url: URL): ModeratorRecycleItem | null {
  const target: Record<string, string> = kind === "threads"
    ? { mod: "viewthread", tid: rowId }
    : { mod: "redirect", goto: "findpost", pid: rowId };
  const links = descendants(row, (node) => node.tagName === "a" && !hiddenInMarkup(node));
  const matches = links.flatMap((link) => {
    const locator = operationURL(attr(link, "href"), url, "/forum.php", target);
    const threadId = kind === "threads" ? rowId : locator?.searchParams.get("ptid");
    if (!locator || !positive(threadId) ||
      [...locator.searchParams.keys()].some((key) => !Object.hasOwn(target, key) && key !== "modthreadkey" &&
        !(kind === "posts" && key === "ptid"))) return [];
    return [{ link, threadId }];
  });
  const authorLinks = links.flatMap((link) => {
    const author = operationURL(attr(link, "href"), url, "/home.php", { mod: "space" });
    const uid = author?.searchParams.get("uid");
    return author?.searchParams.size === 2 && (uid === "0" || positive(uid)) ? [{ link, uid }] : [];
  });
  if (matches.length !== 1 || authorLinks.length !== 1) return null;
  return Object.freeze({ id: rowId, threadId: matches[0]!.threadId, title: label(matches[0]!.link),
    author: label(authorLinks[0]!.link), authorId: id(authorLinks[0]!.uid) });
}

function scopedBinPager(
  form: Element, url: URL, kind: ModeratorRecycleBinKind, forumId: string, number: number, filtered: boolean, table?: string,
) {
  const pagers = descendants(form, (node) => hasClass(node, "pg") && !hiddenInMarkup(node));
  if (!pagers.length) return number === 1 ? false : null;
  if (pagers.length !== 1) return null;
  const current = descendants(pagers[0]!, (node) => node.tagName === "strong");
  if (current.length !== 1 || label(current[0]!) !== String(number)) return null;
  const next = descendants(pagers[0]!, (node) => node.tagName === "a" && hasClass(node, "nxt"));
  if (!next.length) return false;
  const op = filtered ? "search" : "list";
  const offered = operationURL(attr(next[0]!, "href"), url, "/forum.php",
    { mod: "modcp", action: actions[kind], fid: forumId, op, page: String(number + 1) });
  return next.length === 1 && offered &&
    [...offered.searchParams.keys()].every((key) => ["mod", "action", "fid", "op", "page", "posttableid", "do"].includes(key)) &&
    (!offered.searchParams.has("posttableid") || offered.searchParams.get("posttableid") === table) &&
    !offered.searchParams.get("do") ? true : null;
}

function nativeBin(
  doc: Node,
  url: URL,
  kind: ModeratorRecycleBinKind,
  forumId: string,
  number: number,
  filtered: boolean,
  requestedScope?: NativeBinScope,
  qualifyDefault = false,
): BinData | null {
  const action = actions[kind];
  if (!activePanelTab(doc, url, action) || selectedForum(doc) !== forumId)
    return null;
  const searchForms = panelForms(doc, url, action, "search");
  const searchForm = searchForms.length === 1 ? searchForms[0] : undefined;
  // The stock handler defaults to table 0 and renders it in the archive selector.
  const hasTableSelector = qualifyDefault && kind === "posts" && searchForm &&
    descendants(searchForm, (node) => node.tagName === "select" && attr(node, "name") === "posttableid").length > 0;
  const scope = requestedScope ?? (hasTableSelector ? { postTableId: "0" } : undefined);
  const table = scope?.postTableId;
  if (scope && (!searchForm || (table !== undefined && !offeredPostTable(searchForm, table)))) return null;
  const searchUrl =
    searchForm &&
    panelDestination(attr(searchForm, "action"), url, action, "search");
  const searchToken = searchForm && hidden(searchForm, ["formhash"])?.formhash;
  const submitButton =
    searchForm &&
    descendants(
      searchForm,
      (node) =>
        ["button", "input"].includes(node.tagName) &&
        (attr(node, "type") === "submit" || scope !== undefined && node.tagName === "button" && !attr(node, "type")) &&
        attr(node, "name") === "searchsubmit" &&
        attr(node, "value") === "true" &&
        !controlDisabled(node),
    );
  const offered =
    searchForm &&
    descendants(
      searchForm,
      (node) =>
        ["input", "select"].includes(node.tagName) && !controlDisabled(node),
    );
  const search =
    searchUrl &&
    searchUrl.searchParams.size === 3 &&
    formhash(searchToken) &&
    submitButton?.length === 1
      ? {
          url: searchUrl,
          token: searchToken,
          ...(table !== undefined && { posttable: table }),
          filters: binIncludes(kind).filter((key) =>
            offered?.some((node) => attr(node, "name") === key),
          ),
        }
      : null;
  const bulk = panelForms(doc, url, action).filter(
    (form) => attr(form, "id") === "moderate",
  );
  const stockEmpty = scope && descendants(doc, (node) => hasClass(node, "emp") &&
    !hiddenInMarkup(node) && label(node) === "No related threads found").length === 1;
  if (!bulk.length && (scope ? number === 1 && stockEmpty : offeredEmpty(doc)))
    return {
      items: [],
      number,
      hasNext: hasNext(doc),
      restore: false,
      clear: false,
      fields: null,
      search,
      filtered,
      structured: false,
      ...(scope && { scope }),
      ...(table !== undefined && { posttable: table }),
    };
  if (bulk.length !== 1) return null;
  const form = bulk[0]!;
  const target = panelDestination(attr(form, "action"), url, action);
  const served = hidden(form, ["formhash", "oldop", "dosubmit", "posttableid"]);
  if (
    !target ||
    target.searchParams.size !== 3 ||
    target.searchParams.get("fid") !== forumId ||
    !served ||
    !formhash(served.formhash) ||
    !["list", "search"].includes(served.oldop ?? "") ||
    served.dosubmit !== "submit" ||
    (kind === "posts" && !digits(served.posttableid)) ||
    (scope && (served.posttableid !== table || served.oldop !== (filtered ? "search" : "list")))
  )
    return null;
  const fields: PanelFields = {
    formhash: served.formhash,
    ...(kind === "posts" && { posttableid: served.posttableid! }),
  };
  const rows = selectedRows(form, (node) => node.tagName === "tr");
  if (!rows) return null;
  const scopedRows = scope ? rows.map(({ row, id }) =>
    hiddenInMarkup(row) ? null : scopedBinItem(kind, row, id, url)) : null;
  if (scopedRows && (!scopedRows.length || !scopedRows.every((row) => row !== null))) return null;
  const next = scope ? scopedBinPager(form, url, kind, forumId, number, filtered, table) : hasNext(doc);
  if (next === null) return null;
  const items = scopedRows ?? rows.map(({ id: rowId, row }) => {
    const links = descendants(row, (node) => node.tagName === "a");
    const content = links.find((link) =>
      kind === "posts"
        ? /[?&]goto=findpost(?:&|$)/.test(attr(link, "href"))
        : /[?&]tid=(\d+)(?:&|$)/.exec(attr(link, "href"))?.[1] === rowId,
    );
    const author = links.find((link) => authorLink(link));
    const threadId =
      kind === "threads"
        ? rowId
        : id(content && /[?&]ptid=(\d+)/.exec(attr(content, "href"))?.[1]);
    return Object.freeze({
      id: rowId,
      threadId,
      title: label(content),
      author: label(author),
      authorId: authorLink(author),
    });
  });
  const allowed = (value: BinAction) =>
    descendants(
      form,
      (node) =>
        node.tagName === "button" &&
        !controlDisabled(node) &&
        new RegExp(
          `^\\s*modthreads\\('${value}'\\)(?:;\\s*return false)?;?\\s*$`,
        ).test(attr(node, "onclick")),
    ).length > 0;
  return {
    fields,
    ...(kind === "posts" && { posttable: served.posttableid! }),
    items,
    number,
    hasNext: next,
    restore: allowed("restore"),
    clear: allowed("delete"),
    search,
    filtered,
    structured: false,
    ...(scope && { scope }),
  };
}

function structuredBin(
  data: Record<string, unknown>,
  url: URL,
  owner: ActivitySession,
  kind: ModeratorRecycleBinKind,
  forumId: string,
  filtered: boolean,
): BinData | null {
  if (
    data.ok !== 1 ||
    data.schema !== 45 ||
    id(data.uid) !== owner.memberId ||
    String(data.fid) !== forumId ||
    data.enabled !== 1 ||
    data.need_forum === 1 ||
    !pageNumber(data.page) ||
    typeof data.pages !== "number" ||
    !Number.isSafeInteger(data.pages) ||
    !Array.isArray(data[kind])
  )
    return null;
  const action = actions[kind];
  const items: ModeratorRecycleItem[] = [];
  for (const raw of data[kind]) {
    const row = record(raw);
    const rowId = id(kind === "threads" ? row?.tid : row?.pid);
    if (
      !row ||
      !rowId ||
      id(row.fid) !== forumId ||
      items.some((item) => item.id === rowId)
    )
      return null;
    items.push(
      Object.freeze({
        id: rowId,
        threadId: id(row.tid),
        title: string(kind === "threads" ? row.subject : row.message),
        author: string(row.author),
        authorId: id(row.authorid),
      }),
    );
  }
  const offer = record(data.submit);
  const dest = panelDestination(string(offer?.url), url, action);
  const fixed = exactFields(offer?.fields, [
    "formhash",
    "oldop",
    "dosubmit",
    "posttableid",
  ]);
  const canSend =
    dest &&
    dest.searchParams.size === 3 &&
    dest.searchParams.get("fid") === forumId &&
    offer?.method === "POST" &&
    offer.ids_field === "moderate[]" &&
    offer.action_field === "op" &&
    fixed?.dosubmit === "submit" &&
    ["list", "search"].includes(fixed.oldop ?? "") &&
    formhash(fixed.formhash) &&
    (kind !== "posts" || digits(fixed.posttableid));
  const fields =
    canSend && fixed
      ? {
          formhash: fixed.formhash!,
          ...(kind === "posts" && { posttableid: fixed.posttableid! }),
        }
      : null;
  const available =
    Array.isArray(offer?.actions) && fields ? offer.actions : [];
  const searchOffer = record(data.search);
  const searchUrl = panelDestination(
    string(searchOffer?.url),
    url,
    action,
    "search",
  );
  const searchFields = exactFields(searchOffer?.fields, [
    "formhash",
    "searchsubmit",
  ]);
  const table =
    data.posttableid === undefined
      ? fixed?.posttableid
      : String(data.posttableid);
  const search =
    searchUrl &&
    searchUrl.searchParams.size === 3 &&
    searchOffer?.method === "POST" &&
    searchOffer.fid_field === "fid" &&
    searchFields?.searchsubmit === "true" &&
    formhash(searchFields.formhash) &&
    (kind === "threads" ||
      (searchOffer.posttable_field === "posttableid" && digits(table)))
      ? {
          url: addQuery(searchUrl, jsonV4Write),
          token: searchFields.formhash,
          filters: binIncludes(kind),
          ...(kind === "posts" && table !== undefined && { posttable: table }),
        }
      : null;
  return {
    fields,
    ...(kind === "posts" && digits(table) && { posttable: table }),
    items,
    number: data.page,
    hasNext: data.page < data.pages,
    restore: available.includes("restore"),
    clear: data.can_delete === 1 && available.includes("delete"),
    search,
    filtered,
    structured: true,
  };
}

export function panelRecycle(panel: PanelContext) {
  const bindings = new WeakMap<ModeratorRecycleBinPage, BinBinding>();
  const readUrl = (
    kind: ModeratorRecycleBinKind,
    forumId: string,
    number: number,
    structured: boolean,
    scope?: NativeBinScope,
  ) =>
    panelRoute(panel.origin, {
      action: actions[kind],
      fid: forumId,
      ...(number > 1 && { page: String(number) }),
      ...(scope?.postTableId !== undefined && { posttableid: scope.postTableId }),
      ...(structured && jsonV4Read),
    });
  function decode(
    reply: Extract<
      Awaited<ReturnType<PanelContext["write"]>>,
      { kind: "response" }
    >,
    url: URL,
    owner: ActivitySession,
    kind: ModeratorRecycleBinKind,
    forumId: string,
    number: number,
    filtered: boolean,
    scope?: NativeBinScope,
    nativeOnly = scope !== undefined,
  ) {
    const { data, doc, html } = reply.parsed;
    if (nativeOnly && (data !== null || nativeIdentity(html, url) !== owner.memberId)) return null;
    const htmlResponse = /^text\/html\b/i.test(reply.response.contentType);
    if (scope && !htmlResponse) return null;
    if (data?.type === `modcp_${actions[kind]}`)
      return structuredBin(data, url, owner, kind, forumId, filtered);
    return nativeBin(doc, url, kind, forumId, number, filtered, scope, nativeOnly && htmlResponse);
  }
  function expose(
    bin: BinData,
    owner: ActivitySession,
    kind: ModeratorRecycleBinKind,
    forumId: string,
    nativeOnly = bin.scope !== undefined,
  ): ModeratorRecycleResult {
    const page = Object.freeze({
      kind,
      forumId,
      ...(bin.scope?.postTableId !== undefined && { postTableId: bin.scope.postTableId }),
      number: bin.number,
      hasNext: bin.hasNext,
      items: Object.freeze(bin.items),
      canSearch: !!bin.search,
      canRestore: bin.restore,
      canPermanentlyDelete: bin.clear,
    });
    bindings.set(page, {
      owner,
      nativeOnly,
      structured: bin.structured,
      filtered: bin.filtered,
      ...(bin.posttable !== undefined && { posttable: bin.posttable }),
      ...(bin.scope && { scope: bin.scope }),
      fields: bin.fields,
      search: bin.search,
    });
    return { kind: "recycle-bin", page };
  }
  async function load(
    kind: ModeratorRecycleBinKind,
    forumId: string,
    number: number,
    owner: ActivitySession,
    structured: boolean,
    scope?: NativeBinScope,
    nativeOnly = scope !== undefined,
  ): Promise<ModeratorRecycleResult> {
    const url = readUrl(kind, forumId, number, structured, scope);
    const reply = nativeOnly ? await panel.readNative(url, owner) : await panel.read(url, owner);
    if (reply.kind !== "response") return reply;
    const bin = decode(reply, url, owner, kind, forumId, number, false, scope, nativeOnly);
    if (
      !bin &&
      structured &&
      reply.parsed.data?.type !== `modcp_${actions[kind]}`
    )
      return load(kind, forumId, number, owner, false);
    if (!bin || bin.number !== number) return { kind: "invalid-response" };
    return expose(bin, owner, kind, forumId, nativeOnly);
  }

  function changeFields(fields: PanelFields, op: BinAction, selected: readonly string[]) {
    const body = new URLSearchParams({ ...fields, op, oldop: "list", dosubmit: "submit" });
    selected.forEach((postId, index) => body.set(`moderate[${index}]`, postId));
    return body;
  }

  async function changeScopedBin(
    page: ModeratorRecycleBinPage,
    bound: BinBinding,
    scope: NativeBinScope,
    selected: readonly string[],
    op: BinAction,
  ): Promise<PanelFailure | PanelSelectionOutcome> {
    const { owner } = bound;
    const basis = new Map(page.items.filter((item) => selected.includes(item.id)).map((item) => [item.id, item]));
    let fields: PanelFields | null = null;
    const seen = new Set<string>();
    for (let number = bound.filtered ? 1 : page.number; pageNumber(number); number++) {
      const readback = await load(page.kind, page.forumId, number, owner, false, scope);
      if (!panel.current(owner)) return { kind: "session-changed" };
      if (readback.kind !== "recycle-bin" || !(op === "restore" ? readback.page.canRestore : readback.page.canPermanentlyDelete))
        break;
      if (readback.page.items.some((item) => seen.has(item.id))) break;
      for (const found of readback.page.items) {
        seen.add(found.id);
        const reviewed = basis.get(found.id);
        if (reviewed && found.threadId === reviewed.threadId && found.authorId === reviewed.authorId &&
          found.author === reviewed.author && found.title === reviewed.title) basis.delete(found.id);
      }
      if (!basis.size) {
        fields = bindings.get(readback.page)?.fields ?? null;
        break;
      }
      if (!bound.filtered || !readback.page.hasNext) break;
    }
    if (!fields) return { kind: "stale" };
    const url = panelRoute(panel.origin, { action: actions[page.kind], fid: page.forumId, page: "1" });
    const dispatched = await panel.write(url, owner, changeFields(fields, op, selected));
    if (dispatched.kind === "refused") return dispatched;
    if (dispatched.kind === "response") {
      const problem = panelRefusal(dispatched.response, dispatched.parsed);
      if (problem) return problem;
    }
    if (!panel.current(owner)) return { kind: "uncertain" };

    // Stock redraws the list in its write reply. Use fresh unfiltered reads,
    // including when the transport lost that reply.
    const listed = new Set<string>();
    for (let number = 1; pageNumber(number); number++) {
      const verified = await load(page.kind, page.forumId, number, owner, false, scope);
      if (!panel.current(owner)) return { kind: "uncertain" };
      if (verified.kind !== "recycle-bin" || verified.page.items.some(({ id: postId }) => listed.has(postId))) break;
      verified.page.items.forEach(({ id: postId }) => listed.add(postId));
      if (!verified.page.hasNext || selected.every((postId) => listed.has(postId)))
        return assessSelection(selected, [...listed], true);
    }
    return assessSelection(selected, [...listed], false);
  }

  async function change(
    page: ModeratorRecycleBinPage,
    ids: readonly string[],
    op: BinAction,
    confirmed: boolean,
  ): Promise<PanelFailure | PanelSelectionOutcome> {
    if (confirmed !== true) return { kind: "not-confirmed" };
    const bound = bindings.get(page);
    if (!bound) return { kind: "stale" };
    if (!panel.current(bound.owner)) return { kind: "session-changed" };
    if (
      !bound.fields ||
      !(op === "restore" ? page.canRestore : page.canPermanentlyDelete)
    )
      return { kind: "refused", code: `bin-${op}-unavailable` };
    if (
      !validSelection(
        ids,
        page.items.map((item) => item.id),
      )
    )
      return { kind: "invalid-input" };
    const selected = [...ids];
    bindings.delete(page);
    if (bound.scope) return changeScopedBin(page, bound, bound.scope, selected, op);
    const url = panelRoute(panel.origin, {
      action: actions[page.kind],
      fid: page.forumId,
      page: "1",
      ...(bound.structured && jsonV4Write),
    });
    const fields = changeFields(bound.fields, op, selected);
    const reply = await panel.write(url, bound.owner, fields);
    if (reply.kind !== "response") return reply;
    const problem = panelRefusal(reply.response, reply.parsed);
    if (problem) return problem;
    const returned = decode(
      reply,
      url,
      bound.owner,
      page.kind,
      page.forumId,
      1,
      false,
      undefined,
      bound.nativeOnly,
    );
    const tableMatches = (actual: string | undefined) =>
      page.kind === "threads" ||
      actual === bound.posttable ||
      (actual === undefined && bound.posttable === "0");
    if (!returned || returned.number !== 1) return { kind: "uncertain" };
    const listed = new Set(
      tableMatches(returned.posttable)
        ? returned.items.map((item) => item.id)
        : [],
    );
    const limit = bound.filtered ? 1 : page.number;
    for (let number = 1; number <= limit; number++) {
      const verified = await load(
        page.kind,
        page.forumId,
        number,
        bound.owner,
        bound.structured,
        undefined,
        bound.nativeOnly,
      );
      if (
        verified.kind !== "recycle-bin" ||
        !tableMatches(bindings.get(verified.page)?.posttable)
      )
        return assessSelection(selected, [...listed], false);
      verified.page.items.forEach((item) => listed.add(item.id));
      if (!verified.page.hasNext || selected.every((item) => listed.has(item)))
        return assessSelection(selected, [...listed], true);
    }
    return assessSelection(selected, [...listed], false);
  }
  return {
    async readRecycleBin(
      kind: ModeratorRecycleBinKind,
      forumId: string,
      number = 1,
      mode: ModeratorRecycleMode = "auto",
      table?: string,
    ): Promise<ModeratorRecycleResult> {
      if (
        !Object.hasOwn(actions, kind) ||
        !positive(forumId) ||
        !pageNumber(number) ||
        (mode !== "auto" && mode !== "native") ||
        (table !== undefined && (mode !== "native" || kind !== "posts" || !postTableId(table)))
      )
        return { kind: "invalid-input" };
      const owner = panel.session();
      if (!owner) return { kind: "refused", code: "login" };
      const structured =
        mode === "native"
          ? false
          : await discoverPanelMode(panel, owner, actions[kind]);
      const scope = mode === "native" && (kind === "threads" || table !== undefined)
        ? (table === undefined ? {} : { postTableId: table })
        : undefined;
      return typeof structured === "boolean"
        ? load(kind, forumId, number, owner, structured, scope, mode === "native")
        : structured;
    },
    async searchRecycleBin(
      page: ModeratorRecycleBinPage,
      conditions: Readonly<Record<string, string>>,
      confirmed: boolean,
    ): Promise<ModeratorRecycleResult> {
      if (confirmed !== true) return { kind: "not-confirmed" };
      const bound = bindings.get(page);
      if (!bound) return { kind: "stale" };
      if (!panel.current(bound.owner)) return { kind: "session-changed" };
      if (!bound.search)
        return { kind: "refused", code: "bin-search-unavailable" };
      const chosen = exactFields(conditions, bound.search.filters);
      if (!chosen) return { kind: "invalid-input" };
      const criteria = Object.fromEntries(
        Object.entries(chosen)
          .map(([key, value]) => [key, value.trim()])
          .filter(([, value]) => value),
      );
      if (!Object.keys(criteria).length) return { kind: "invalid-input" };
      const { url, token, posttable } = bound.search;
      const fields = new URLSearchParams({
        formhash: token,
        fid: page.forumId,
        ...criteria,
        ...(posttable !== undefined && { posttableid: posttable }),
        searchsubmit: "true",
      });
      const reply = await panel.write(url, bound.owner, fields);
      if (reply.kind !== "response") return reply;
      const problem = panelRefusal(reply.response, reply.parsed);
      if (problem) return problem;
      const bin = decode(
        reply,
        url,
        bound.owner,
        page.kind,
        page.forumId,
        1,
        true,
        bound.scope,
        bound.nativeOnly,
      );
      return bin && bin.number === 1
        ? expose(bin, bound.owner, page.kind, page.forumId, bound.nativeOnly)
        : { kind: "uncertain" };
    },
    restoreFromRecycleBin: (
      page: ModeratorRecycleBinPage,
      ids: readonly string[],
      confirmed: boolean,
    ) => change(page, ids, "restore", confirmed),
    permanentlyDeleteFromRecycleBin: (
      page: ModeratorRecycleBinPage,
      ids: readonly string[],
      confirmed: boolean,
    ) => change(page, ids, "delete", confirmed),
  };
}
