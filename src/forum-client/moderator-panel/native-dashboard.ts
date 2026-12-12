import { attr, controlDisabled, descendants, element, hasClass, hiddenInMarkup, visibleLabel, type Element, type Node } from "../html.js";
import { formhash, hidden, pageNumber, panelDestination, positive, type PanelFields } from "./protocol.js";
import type { ModeratorDashboard } from "./types.js";

function visible(root: Node, matches: (node: Element) => boolean) {
  return descendants(root, (node) => !hiddenInMarkup(node) && matches(node));
}
function one(nodes: Element[]) {
  return nodes.length === 1 ? nodes[0]! : null;
}

const navigationOperations: Readonly<Record<string, readonly string[]>> = {
  home: [""], moderate: ["threads", "replies", "members"], member: ["ban", "ipban", "edit"],
  forumaccess: [""], thread: ["thread", "post"], forum: ["recommend", "editforum", "member"],
  announcement: [""], log: [""], report: [""],
};
const navigationKeys = new Set(["mod", "action", "op", "fid", "show"]);

function dashboardLink(link: Element, source: URL) {
  const raw = attr(link, "href");
  for (const [action, operations] of Object.entries(navigationOperations)) {
    const url = panelDestination(raw, source, action);
    if (!url) continue;
    const fid = url.searchParams.get("fid");
    const label = visibleLabel(link);
    const operation = url.searchParams.get("op") ?? "";
    const show = url.searchParams.get("show");
    if (!label || (fid !== null && !positive(fid)) || !operations.includes(operation) ||
      (show !== null && (operation !== "recommend" || show !== "all")) ||
      [...url.searchParams.keys()].some((key) => !navigationKeys.has(key))) return null;
    return { action, url: url.href, label };
  }
  return null;
}

function count(text: string) {
  const value = Number(text);
  return /^(0|[1-9]\d*)$/.test(text) && Number.isSafeInteger(value) ? value : null;
}

function noteForm(root: Node, selector: string, operation: string, source: URL) {
  const form = one(visible(root, (node) => attr(node, "id") === selector));
  if (!form || form.tagName !== "form" || attr(form, "method").toLowerCase() !== "post") return null;
  const url = panelDestination(attr(form, "action"), source, "home");
  const fields = hidden(form, ["formhash", "op", "notlistsubmit"]);
  return url?.searchParams.size === 2 && fields?.op === operation && formhash(fields.formhash)
    ? { form, fields, url } : null;
}

function nativeNote(row: Element) {
  const paragraphs = row.childNodes.filter(element).filter((node) => node.tagName === "p");
  if (paragraphs.length !== 2 || !hasClass(paragraphs[0]!, "pbn")) return null;
  const info = paragraphs[0]!;
  const control = one(visible(info, (node) => node.tagName === "input" &&
    attr(node, "type") === "checkbox" && attr(node, "name") === "delete[]"));
  if (!control) return null;
  const canDelete = !controlDisabled(control);
  const noteId = canDelete ? attr(control, "value") : null;
  const admin = visibleLabel(one(visible(info, (node) => hasClass(node, "xi2"))) ?? undefined);
  const dateline = visibleLabel(one(visible(info, (node) => hasClass(node, "xg1"))) ?? undefined);
  const validity = visibleLabel(one(visible(info, (node) => hasClass(node, "y"))) ?? undefined);
  const days = /^\(Validity Period:\s*(\d+) Days\)$/.exec(validity)?.[1] ??
    /^\(有效期[:：]\s*(\d+)\s*天\)$/.exec(validity)?.[1];
  const expiration = Number(days);
  const message = visibleLabel(paragraphs[1]);
  if ((canDelete && !positive(noteId)) || !admin || !dateline || !message || !pageNumber(expiration)) return null;
  return Object.freeze({ id: noteId, admin, dateline, expiration, message, can_delete: canDelete });
}

interface DashboardNote {
  id: string | null;
  admin: string;
  dateline: string;
  expiration: number;
  message: string;
  can_delete: boolean;
}
interface DashboardNoteForm {
  form: Element;
  url: URL;
  fields: PanelFields;
}
export interface NativeDashboardView {
  dashboard: ModeratorDashboard;
  add: DashboardNoteForm;
  remove: DashboardNoteForm | null;
  notes: readonly { value: DashboardNote; markup: Element }[];
}

export function nativeDashboardView(doc: Node, source: URL): NativeDashboardView | null {
  const content = one(visible(doc, (node) => attr(node, "id") === "ct"));
  const dashboard = content && one(visible(content, (node) => hasClass(node, "mdcp")));
  const sidebar = content && one(visible(content, (node) => hasClass(node, "tbn")));
  if (!dashboard || !sidebar) return null;
  const form = noteForm(dashboard, "list_adminnote", "addnote", source);
  if (!form || !one(visible(form.form, (node) => node.tagName === "textarea" && attr(node, "name") === "newmessage"))) return null;
  const noteCount: Record<string, number | null> = {};
  const navigation: { action: string; url: string; label: string }[] = [];
  for (const item of visible(sidebar, (node) => node.tagName === "li")) {
    const link = one(visible(item, (node) => node.tagName === "a"));
    const destination = link && dashboardLink(link, source);
    if (!destination) continue;
    navigation.push(Object.freeze(destination));
    if (destination.action !== "home" && destination.action !== "moderate") continue;
    const key = destination.action === "home" ? "notes" : "moderate";
    if (Object.hasOwn(noteCount, key) || (key === "notes" && !hasClass(item, "a"))) return null;
    const badge = one(visible(item, (node) => node.tagName === "span" && hasClass(node, "mtn")));
    if (!badge) return null;
    noteCount[key] = count(visibleLabel(badge));
  }
  if (noteCount.notes === null || noteCount.notes === undefined) return null;
  const notes: { value: DashboardNote; markup: Element }[] = [];
  const empty = visible(dashboard, (node) => node.tagName === "p" && hasClass(node, "emp") && ["No messages currently", "当前没有人留言", "目前沒有人留言", "當前沒有人留言"].includes(visibleLabel(node)));
  const list = noteForm(dashboard, "notelist", "delete", source);
  if (descendants(dashboard, (node) => attr(node, "id") === "notelist").length !== (list ? 1 : 0)) return null;
  if (list) {
    if (list.fields.notlistsubmit !== "yes" || empty.length) return null;
    const rows = visible(list.form, (node) => node.tagName === "div" && hasClass(node, "um") && !hasClass(node, "bw0"));
    const seen = new Set<string>();
    for (const row of rows) {
      const note = nativeNote(row);
      if (!note || (note.id !== null && seen.has(note.id))) return null;
      if (note.id !== null) seen.add(note.id);
      notes.push({ value: note, markup: row });
    }
  } else if (empty.length !== 1) return null;
  if (noteCount.notes !== notes.length) return null;
  const view = Object.freeze({
    counts: Object.freeze(noteCount), notes: Object.freeze(notes.map(({ value }) => Object.freeze({ ...value }))), forums: Object.freeze([]),
    isModerator: false,
    native: Object.freeze({ forumCoverage: "not-listed" as const, navigation: Object.freeze(navigation) }),
  });
  return { dashboard: view, add: form, remove: list, notes };
}

export function nativeDashboard(doc: Node, source: URL): ModeratorDashboard | null {
  return nativeDashboardView(doc, source)?.dashboard ?? null;
}
