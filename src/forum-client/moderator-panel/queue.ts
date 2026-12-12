import type {
  ModeratorQueueKind,
  ModeratorQueueAction,
  ModeratorQueueItem,
  ModeratorQueuePage,
  ModeratorQueueReadOptions,
  ModeratorQueueResult,
  ModeratorQueueOutcome,
} from "./types.js";
import type {
  PanelFailure,
  PanelLoginOffer,
  PanelSelectionOutcome,
} from "./types.js";
import { nativeQueueAcknowledged, nativeQueueConfirmation, offeredQueueDialog } from "./native-queue-effect.js";
import type { ActivitySession } from "../activity-client.js";
import { activityURL, id, record, string } from "../activity-protocol.js";
import { attr, descendants, hasClass, hiddenInMarkup, label, visibleLabel, type Node } from "../html.js";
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
  assessSelection,
  discoverPanelMode,
  formhash,
  hidden,
  jsonV4Read,
  jsonV4Write,
  pageNumber,
  panelDestination,
  panelRefusal,
  panelRoute,
  offeredPostTable,
  postTableId as validPostTableId,
  positive,
  type PanelContext,
  type PanelFields,
} from "./protocol.js";

const decisions = ["validate", "ignore", "delete"] as const;
interface QueueBinding {
  owner: ActivitySession;
  structured: boolean;
  fields: PanelFields | null;
  nativeOnly: boolean;
  dialogs: ReadonlyMap<string, URL>;
}
const servedFields = ["formhash", "fid", "filter", "posttableid"];

function structuredQueue(
  data: Record<string, unknown>,
  url: URL,
  owner: ActivitySession,
  kind: ModeratorQueueKind,
  forumId: string,
) {
  if (
    data.ok !== 1 ||
    data.schema !== 42 ||
    id(data.uid) !== owner.memberId ||
    data.op !== kind ||
    data.allowed !== 1 ||
    data.filter !== 0 ||
    String(data.fid) !== forumId ||
    (kind !== "members" &&
      (!Array.isArray(data.forums) ||
        !data.forums.some((raw) => id(record(raw)?.fid) === forumId)))
  )
    return null;
  const values = kind === "members" ? data.members : data.items;
  if (
    !Array.isArray(values) ||
    !pageNumber(data.page) ||
    typeof data.pages !== "number" ||
    !Number.isSafeInteger(data.pages)
  )
    return null;
  const submit = record(data.submit);
  const fixed = record(submit?.fields);
  const destination = panelDestination(
    string(submit?.url),
    url,
    "moderate",
    kind,
  );
  const available = Array.isArray(submit?.actions)
    ? decisions.filter((action) =>
        (submit.actions as unknown[]).includes(action),
      )
    : [];
  const fields: PanelFields | null =
    destination &&
    destination.searchParams.size === 3 &&
    submit?.method === "POST" &&
    submit.ids_field === "moderate[]" &&
    submit.action_field === "modact" &&
    submit.reason_field === "reason" &&
    formhash(fixed?.formhash) &&
    fixed.filter === "0" &&
    (fixed.fid === undefined || fixed.fid === forumId)
      ? {
          formhash: fixed.formhash,
          filter: "0",
          ...(kind !== "members" && { fid: forumId }),
          ...(typeof fixed.posttableid === "string" &&
            /^\d+$/.test(fixed.posttableid) && {
              posttableid: fixed.posttableid,
            }),
        }
      : null;
  const items: ModeratorQueueItem[] = [];
  for (const value of values) {
    const row = record(value);
    const rowId = id(kind === "members" ? row?.uid : row?.id);
    if (
      !row ||
      !rowId ||
      (kind !== "members" && id(row.fid) !== forumId) ||
      items.some((item) => item.id === rowId)
    )
      return null;
    items.push(
      freezeItem({
        id: rowId,
        title: string(row.thread_subject),
        message: string(row.message),
        author: string(kind === "members" ? row.username : row.author),
        authorId: id(row.authorid),
        actions: fields
          ? available.filter(
              (action) =>
                kind !== "members" ||
                action !== "delete" ||
                row.can_delete === 1,
            )
          : [],
      }),
    );
  }
  return {
    fields,
    items,
    number: data.page,
    hasNext: data.page < data.pages,
    structured: true,
    dialogs: new Map<string, URL>(),
  };
}
function freezeItem(item: ModeratorQueueItem) {
  return Object.freeze({ ...item, actions: Object.freeze(item.actions) });
}

function stockQueueScope(doc: Node, url: URL, kind: ModeratorQueueKind, forumId: string, number: number, postTableId?: string) {
  const roots = descendants(doc, (node) => hasClass(node, "mdcp") && !hiddenInMarkup(node));
  if (roots.length !== 1) return null;
  const root = roots[0]!;
  const filters = descendants(root, (node) => node.tagName === "select" &&
    attr(node, "name") === "filter" && !hiddenInMarkup(node));
  const chosen = filters.length === 1 && descendants(filters[0]!, (node) => node.tagName === "option" &&
    node.attrs.some(({name}) => name === "selected"));
  if (!chosen || chosen.length !== 1 || attr(chosen[0]!, "value") !== "0") return null;
  const pagers = descendants(root, (node) => hasClass(node, "pg") && !hiddenInMarkup(node));
  if (!pagers.length && number !== 1) return null;
  let next = false;
  for (const pager of pagers) {
    const active = descendants(pager, (node) => node.tagName === "strong" && !hiddenInMarkup(node));
    if (active.length !== 1 || visibleLabel(active[0]) !== String(number)) return null;
    for (const link of descendants(pager, (node) => node.tagName === "a" && hasClass(node, "nxt") && !hiddenInMarkup(node))) {
      const target = panelDestination(attr(link, "href"), url, "moderate", kind);
      if (!target || target.searchParams.get("page") !== String(number + 1) ||
        target.searchParams.get("filter") !== "0" || (target.searchParams.get("fid") ?? "0") !== forumId ||
        (target.searchParams.get("showcensor") ?? "") !== "" ||
        (target.searchParams.has("posttableid") &&
          (kind !== "replies" || target.searchParams.get("posttableid") !== (postTableId ?? "0"))) ||
        [...target.searchParams.keys()].some((key) => !["mod", "action", "op", "page", "filter", "fid", "showcensor", "posttableid"].includes(key))) return null;
      next = true;
    }
  }
  return { root, next };
}

function nativeQueue(
  doc: Parameters<typeof activePanelTab>[0],
  url: URL,
  kind: ModeratorQueueKind,
  forumId: string,
  number: number,
  nativeOnly: boolean,
  postTableId?: string,
) {
  const scope = nativeOnly ? stockQueueScope(doc, url, kind, forumId, number, postTableId) : null;
  if (nativeOnly && !scope) return null;
  if (scope) doc = scope.root;
  const hasNextPage = scope ? scope.next : hasNext(doc);
  if (!activePanelTab(doc, url, "moderate", kind)) return null;
  if (kind !== "members" && selectedForum(doc) !== forumId) return null;
  const forms = panelForms(doc, url, "moderate", kind);
  if (postTableId !== undefined) {
    const selectors = forms.filter(form => descendants(form, node => node.tagName === "select" &&
      attr(node, "name") === "filter" && !hiddenInMarkup(node)).length === 1);
    if (selectors.length !== 1 || !offeredPostTable(selectors[0]!, postTableId)) return null;
  }
  const bulk = forms.filter((form) => attr(form, "id") === "moderate");
  const empty = scope
    ? descendants(scope.root, (node) => node.tagName === "p" && hasClass(node, "emp") &&
        ["Sorry, no matching results found", "抱歉，没有找到匹配结果"].includes(visibleLabel(node))).length === 1
    : offeredEmpty(doc);
  if (!bulk.length && empty)
    return {
      fields: null,
      items: [],
      number,
      hasNext: hasNextPage,
      structured: false,
      dialogs: new Map<string, URL>(),
    };
  if (bulk.length !== 1) return null;
  const form = bulk[0]!;
  const fields = hidden(form, servedFields);
  if (!fields || fields.filter !== "0") return null;
  if (kind === "members" && !formhash(fields.formhash)) {
    const tokens = forms.flatMap((form) => {
      const token = hidden(form, ["formhash"])?.formhash;
      return formhash(token) ? [token] : [];
    });
    if (new Set(tokens).size !== 1) return null;
    fields.formhash = tokens[0]!;
  }
  if (
    !formhash(fields.formhash) ||
    (kind !== "members" && fields.fid !== forumId)
  )
    return null;
  const rows = selectedRows(form, (row) =>
    kind === "members" ? row.tagName === "tr" : hasClass(row, "um"),
  );
  if (!rows || (scope && (!rows.length || rows.some(({id, row}) =>
    attr(row, "id") !== `pid_${id}` || hiddenInMarkup(row))))) return null;
  if (scope && kind !== "members") {
    if ((fields.posttableid || "0") !== (postTableId ?? "0")) return null;
    for (const { row } of rows) {
      const links = descendants(row, (node) => node.tagName === "a" && hasClass(node, "xw1") && !hiddenInMarkup(node));
      const board = links.length === 1 && activityURL(attr(links[0]!, "href"), url);
      if (!board || board.pathname !== "/forum.php" || board.searchParams.size !== 2 ||
        board.searchParams.get("mod") !== "forumdisplay" || board.searchParams.get("fid") !== forumId) return null;
    }
  }
  const dialogs = new Map<string, URL>();
  const items = rows.map(({ id, row }) => {
    const author = descendants(row, (node) =>
      kind === "members"
        ? node.tagName === "h5"
        : hasClass(node, "xi2") && node.tagName === "span",
    )[0];
    const link =
      author && descendants(author, (node) => node.tagName === "a")[0];
    const links = descendants(row, (node) => node.tagName === "a");
    const actions = decisions.filter((action) => {
      if (scope) {
        const selection = { kind, forumId, id, decision: action, ...(postTableId !== undefined && { postTableId }) };
        const offers = links.flatMap((link) => offeredQueueDialog(link, url, selection) ?? []);
        if (offers.length !== 1) return false;
        dialogs.set(`${id}:${action}`, offers[0]!);
        return true;
      }
      return links.some((node) => {
        const to = panelDestination(attr(node, "href"), url, "moderate", kind);
        return to?.searchParams.get("modact") === action && to.searchParams.get("moderate[]") === id;
      });
    });
    return freezeItem({
      id,
      title: label(descendants(row, (node) => hasClass(node, "xw1") && (!scope || node.tagName !== "a"))[0]),
      author: label(author),
      authorId: authorLink(link),
      message: scope && kind === "members"
        ? label(row.childNodes.filter((node) => "tagName" in node && node.tagName === "td")[2])
        : label(descendants(row, (node) => attr(node, "id") === `list_note_${id}`)[0]),
      actions,
    });
  });
  return { fields, items, number, hasNext: hasNextPage, structured: false, dialogs };
}

export function panelQueues(panel: PanelContext) {
  const bindings = new WeakMap<ModeratorQueuePage, QueueBinding>();
  async function load(
    kind: ModeratorQueueKind,
    forumId: string,
    number: number,
    owner: ActivitySession,
    mode: "structured" | "html" | "native",
    postTableId?: string,
  ): Promise<ModeratorQueueResult> {
    const structured = mode === "structured";
    const nativeOnly = mode === "native";
    const url = panelRoute(panel.origin, {
      action: "moderate",
      op: kind,
      ...(kind !== "members" && { fid: forumId }),
      filter: "0",
      ...(postTableId !== undefined && { posttableid: postTableId }),
      ...(number > 1 && { page: String(number) }),
      ...(structured && jsonV4Read),
    });
    const reply = nativeOnly ? await panel.readNative(url, owner) : await panel.read(url, owner);
    if (reply.kind !== "response") return reply;
    const data = reply.parsed.data;
    if (data?.type === "modcp_moderate" && data.allowed === 0)
      return { kind: "refused", code: "modcp_noperm" };
    const found =
      data?.type === "modcp_moderate"
        ? structuredQueue(data, url, owner, kind, forumId)
        : nativeQueue(reply.parsed.doc, url, kind, forumId, number, nativeOnly, postTableId);
    if (
      !found &&
      structured &&
      data?.type !== "modcp_moderate"
    )
      return load(kind, forumId, number, owner, "html");
    if (!found || found.number !== number) return { kind: "invalid-response" };
    const page = Object.freeze({
      kind,
      forumId,
      number,
      hasNext: found.hasNext,
      ...(postTableId !== undefined && { postTableId }),
      items: Object.freeze(found.items),
    });
    bindings.set(page, {
      owner,
      structured: found.structured,
      fields: found.fields,
      nativeOnly,
      dialogs: found.dialogs,
    });
    return { kind: "queue", page };
  }
  async function submitNative(
    page: ModeratorQueuePage,
    bound: QueueBinding,
    item: ModeratorQueueItem,
    decision: ModeratorQueueAction,
    reason: string,
  ): Promise<ModeratorQueueOutcome> {
    const itemId = item.id;
    const key = `${itemId}:${decision}`;
    const dialog = bound.dialogs.get(key);
    if (!dialog || /\0/.test(reason)) return { kind: "invalid-input" };
    const { postTableId } = page;
    const selected = { kind: page.kind, forumId: page.forumId, id: itemId, decision,
      ...(postTableId !== undefined && { postTableId }) };
    bindings.delete(page);
    const refreshed = await load(page.kind, page.forumId, page.number, bound.owner, "native", postTableId);
    if (refreshed.kind === "panel-login") return { kind: "refused", code: "panel-login" };
    if (refreshed.kind !== "queue") return refreshed;
    const current = refreshed.page.items.find((candidate) => candidate.id === itemId);
    const currentDialog = bindings.get(refreshed.page)?.dialogs.get(key);
    if (!current || currentDialog?.href !== dialog.href || current.authorId !== item.authorId ||
      current.author !== item.author || current.title !== item.title || current.message !== item.message) {
      return { kind: "refused", code: "queue-item-changed" };
    }
    const opened = await panel.read(currentDialog, bound.owner);
    if (opened.kind === "panel-login") return { kind: "refused", code: "panel-login" };
    if (opened.kind !== "response") return opened;
    if (opened.parsed.data !== null || !/^(?:text|application)\/xml\b/i.test(opened.response.contentType))
      return { kind: "invalid-response" };
    const offer = nativeQueueConfirmation(opened.parsed.doc, dialog, selected, reason.trim());
    if (!offer) return { kind: "invalid-response" };
    const reply = await panel.write(offer.url, bound.owner, offer.fields);
    if (reply.kind !== "response") return reply;
    if (reply.parsed.data !== null) return { kind: "uncertain" };
    const refused = panelRefusal(reply.response, reply.parsed);
    if (refused) return refused;
    if (!/^(?:text|application)\/xml\b/i.test(reply.response.contentType) ||
      !nativeQueueAcknowledged(reply.parsed.doc, offer.url, selected)) return { kind: "uncertain" };
    for (let number = 1; number <= page.number; number++) {
      const verified = await load(page.kind, page.forumId, number, bound.owner, "native", postTableId);
      if (verified.kind !== "queue") return assessSelection([itemId], [], false);
      if (verified.page.items.some((item) => item.id === itemId)) return assessSelection([itemId], [itemId], true);
      if (!verified.page.hasNext) return assessSelection([itemId], [], true);
    }
    return assessSelection([itemId], [], false);
  }
  return {
    async readQueue(
      kind: ModeratorQueueKind,
      forumId = "0",
      number = 1,
      { representation, postTableId }: ModeratorQueueReadOptions = {},
    ): Promise<ModeratorQueueResult> {
      if (
        !(["threads", "replies", "members"] as const).includes(kind) ||
        !pageNumber(number) ||
        (postTableId !== undefined && (representation !== "native" || kind !== "replies" || !validPostTableId(postTableId))) ||
        (kind === "members" ? forumId !== "0" : !positive(forumId))
      )
        return { kind: "invalid-input" };
      const owner = panel.session();
      if (!owner) return { kind: "refused", code: "login" };
      if (representation === "native") return load(kind, forumId, number, owner, "native", postTableId);
      const mode = await discoverPanelMode(panel, owner, "moderate");
      return typeof mode === "boolean"
        ? load(kind, forumId, number, owner, mode ? "structured" : "html")
        : mode;
    },
    async moderateQueue(
      page: ModeratorQueuePage,
      itemId: string,
      decision: ModeratorQueueAction,
      reason: string,
      confirmed: boolean,
    ): Promise<ModeratorQueueOutcome> {
      if (confirmed !== true) return { kind: "not-confirmed" };
      const bound = bindings.get(page);
      if (!bound) return { kind: "stale" };
      if (!panel.current(bound.owner)) return { kind: "session-changed" };
      const item = page.items.find((row) => row.id === itemId);
      if (!item || !decisions.includes(decision) || typeof reason !== "string")
        return { kind: "invalid-input" };
      if (!bound.fields || !item.actions.includes(decision))
        return { kind: "refused", code: "queue-action-unavailable" };
      if (bound.nativeOnly) return submitNative(page, bound, item, decision, reason);
      const members = page.kind === "members";
      const url = panelRoute(panel.origin, {
        action: "moderate",
        op: page.kind,
        ...(!members && { fid: page.forumId, infloat: "yes", inajax: "1" }),
        ...(bound.structured
          ? jsonV4Write
          : members
            ? { tsdmapp: "json" }
            : {}),
      });
      const fields = members
        ? new URLSearchParams({
            formhash: bound.fields.formhash!,
            filter: "0",
            modact: decision,
            modsubmit: "1",
            "moderate[0]": itemId,
            reason: reason.trim(),
          })
        : new URLSearchParams({
            ...bound.fields,
            modact: decision,
            modsubmit: "1",
            handlekey: "mods",
            "moderate[]": itemId,
            reason: reason.trim(),
          });
      bindings.delete(page);
      const reply = await panel.write(url, bound.owner, fields);
      if (reply.kind !== "response") return reply;
      const { data, doc } = reply.parsed;
      const scripts = descendants(
        doc,
        (node) => node.tagName === "script" && !attr(node, "src"),
      ).map((node) =>
        node.childNodes
          .map((child) => ("value" in child ? child.value : ""))
          .join(""),
      );
      const acknowledged =
        data?.ok === 1 &&
        id(data.uid) === bound.owner.memberId &&
        data.type === "result" &&
        data.schema === 13 &&
        (data.kind === "message" || data.kind === "handle") &&
        data.message_key === "modcp_mod_succeed" &&
        data.alert !== "error";
      const nativeSuccess =
        !bound.structured &&
        !members &&
        scripts.some((script) => /^\s*succeedhandle_mods\('/.test(script));
      if (!acknowledged && !nativeSuccess) {
        if (scripts.some((script) => /^\s*errorhandle_mods\('/.test(script)))
          return { kind: "refused", code: "queue-action-refused" };
        return (
          panelRefusal(reply.response, reply.parsed) ??
          (data?.type === "modcp_moderate"
            ? {
                kind: "redrawn",
                confirmedIds: [],
                remainingIds: [],
                unknownIds: [itemId],
              }
            : { kind: "uncertain" })
        );
      }
      if (!members)
        return {
          kind: "acknowledged",
          id: itemId,
          code: nativeSuccess ? "succeedhandle_mods" : "modcp_mod_succeed",
        };
      for (let number = 1; number <= page.number; number++) {
        const after = await load(
          page.kind,
          page.forumId,
          number,
          bound.owner,
          bound.structured ? "structured" : "html",
        );
        if (after.kind !== "queue") return { kind: "uncertain" };
        if (after.page.items.some((row) => row.id === itemId))
          return assessSelection([itemId], [itemId], true);
        if (!after.page.hasNext || number === page.number)
          return assessSelection([itemId], [], true);
      }
      return { kind: "uncertain" };
    },
  };
}
