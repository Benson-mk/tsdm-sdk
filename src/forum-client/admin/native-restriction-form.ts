import { attr, controlDisabled, descendants, element, hasClass, hiddenInMarkup, label, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import { byId, direct, editorTarget, exactAction, hiddenPanelFields, memberIdPattern, named, one, onlyKnownControls, type Scope } from "./native-panel.js";
import type { AdminBan, AdminFailure, NativeAdminMemberRestriction } from "./types.js";

const captions = [
  {
    current: "Current Status", records: "Violation Records:",
    columns: ["Operation Object", "Operation Action", "Operation Time", "Operation Reason", "Operator"],
    status: new Map<AdminBan, string>([["", "Normal Status"], ["post", "Mute User"], ["visit", "Ban Access"], ["status", "Lock User"]]),
  },
  {
    current: "当前状态", records: "违规记录:", columns: ["操作对象", "操作行为", "操作时间", "操作理由", "操作者"],
    status: new Map<AdminBan, string>([["", "正常状态"], ["post", "禁止发言"], ["visit", "禁止访问"], ["status", "锁定用户"]]),
  },
];
export const restrictionReceipts = ["User profile updated successfully", "用户资料更新成功"];
const cleanupNames = ["post", "follow", "postcomment", "doing", "blog", "album", "share", "avatar", "comment", "others", "profile"];
const contains = (node: Element, attribute: string) => node.attrs.some(({ name }) => name === attribute);
export const whitespace = (text: string) => text.replace(/\s+/g, " ").trim();

export type History = NativeAdminMemberRestriction["history"];
export interface RestrictionEditor {
  readonly page: NativeAdminMemberRestriction;
  readonly action: URL;
  readonly fields: Record<string, string>;
}

function formInput(form: Element, name: string, type: string) {
  const node = named(form, name);
  return node?.tagName === "input" && attr(node, "type") === type && !controlDisabled(node) && !contains(node, "readonly") ? node : null;
}

function profileLink(cell: Element, source: URL) {
  const link = one(direct(cell).filter((node) => node.tagName === "a"));
  const href = link && safeURL(attr(link, "href"), source.href);
  const uid = href?.searchParams.get("uid");
  const name = visibleLabel(link);
  return href && href.origin === source.origin && href.pathname === "/home.php" && !href.hash && href.searchParams.size === 2 &&
    href.searchParams.get("mod") === "space" && uid && memberIdPattern.test(uid) && name ? { uid, name } : null;
}

function readHistory(rows: Element[], text: (typeof captions)[number], source: URL, memberId: string, username: string): History | null {
  if (!rows.length) return Object.freeze([]);
  if (rows.length !== 2 || visibleLabel(one(direct(rows[0]!))) !== text.records) return null;
  const cell = one(direct(rows[1]!));
  const table = cell && one(direct(cell).filter((node) => node.tagName === "table"));
  const body = table && one(direct(table).filter((node) => node.tagName === "tbody"));
  if (!body) return null;
  const [header, ...records] = direct(body);
  const labels = header && direct(header).map((node) => visibleLabel(node));
  if (!header || !hasClass(header, "partition") || !labels || labels.length !== text.columns.length ||
    !labels.every((value, index) => value === text.columns[index]) || !records.length) return null;
  const history = [];
  for (const row of records) {
    const [target, actionCell, when, reasonCell, operatorCell, ...extra] = direct(row);
    if (row.tagName !== "tr" || !hasClass(row, "hover") || hiddenInMarkup(row) || extra.length || !target || !operatorCell) return null;
    const member = profileLink(target, source);
    const actor = profileLink(operatorCell, source);
    const action = visibleLabel(actionCell);
    const displayedAt = visibleLabel(when);
    if (member?.uid !== memberId || member.name !== whitespace(username) || !actor || !action ||
      !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(displayedAt)) return null;
    history.push(Object.freeze({ action, displayedAt, reason: visibleLabel(reasonCell), operatorId: actor.uid, operator: actor.name }));
  }
  return Object.freeze(history);
}

function memberState(form: Element, source: URL, memberId: string, username: string) {
  const section = byId(form, "member_status");
  if (section?.tagName !== "tbody" || hiddenInMarkup(section)) return null;
  const [first, ...rows] = direct(section);
  const statusCell = first && one(direct(first));
  const displayed = statusCell && one(direct(statusCell).filter((node) => node.tagName === "span" && hasClass(node, "normal")));
  const current = visibleLabel(statusCell);
  const selected = visibleLabel(displayed);
  if (!selected.startsWith(": ")) return null;
  const text = captions.find(({ current: header }) => current === `${header}${selected}` || current === `${header} ${selected}`);
  const ban = text && [...text.status].find(([, caption]) => caption === selected.slice(2))?.[0];
  if (!text || ban === undefined) return null;
  const history = readHistory(rows, text, source, memberId, username);
  return history ? { ban, history, text } : null;
}

function choices(form: Element, text: (typeof captions)[number], known: Set<Element>) {
  const result = [];
  const values = new Set<string>();
  for (const node of descendants(form, (child) => attr(child, "name") === "bannew")) {
    const raw = attr(node, "value");
    const ban = [...text.status.keys()].find((key) => key === raw);
    const item = node.parentNode;
    if (!item || !element(item) || item.tagName !== "li") return null;
    const title = visibleLabel(item);
    if (node.tagName !== "input" || attr(node, "type") !== "radio" || !contains(node, "value") || ban === undefined ||
      values.has(ban) || title !== text.status.get(ban)) return null;
    values.add(ban);
    known.add(node);
    if (!controlDisabled(node) && !hiddenInMarkup(node)) result.push(Object.freeze({ ban, label: title }));
  }
  return values.size === text.status.size ? Object.freeze(result) : null;
}

function offeredDate(label: string) {
  const matched = /\((\d{4}-\d{1,2}-\d{1,2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?\)$/.exec(label);
  return matched ? restrictionCalendarDate(matched[1]!) : null;
}

export function restrictionCalendarDate(value: string) {
  const matched = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!matched) return null;
  const date = `${matched[1]}-${matched[2]!.padStart(2, "0")}-${matched[3]!.padStart(2, "0")}`;
  const timestamp = Date.parse(date + "T00:00:00Z");
  return Number(date.slice(0, 4)) >= 100 && Number.isFinite(timestamp) && new Date(timestamp).toISOString().startsWith(date) ? date : null;
}

function durations(form: Element, known: Set<Element>) {
  const section = byId(form, "validity");
  const select = section?.tagName === "tbody" ? named(section, "banexpirynew") : undefined;
  if (select?.tagName !== "select" || contains(select, "multiple") || controlDisabled(select)) return null;
  known.add(select);
  const offered = [];
  const values = new Set<number>();
  for (const option of direct(select)) {
    const raw = attr(option, "value");
    const days = Number(raw);
    const caption = label(option);
    if (option.tagName !== "option" || !/^(?:0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(days) || values.has(days) || !caption) return null;
    values.add(days);
    if (!controlDisabled(option)) offered.push(Object.freeze({ days, label: caption, expectedDate: days ? offeredDate(caption) : null }));
  }
  return offered[0]?.days === 0 ? Object.freeze(offered) : null;
}

function cleanupOffers(form: Element, known: Set<Element>) {
  const selectAll = formInput(form, "chkall", "checkbox");
  if (!selectAll || contains(selectAll, "checked")) return null;
  known.add(selectAll);
  const offers = [];
  for (const value of cleanupNames) {
    const control = named(form, `clear[${value}]`);
    if (!control) continue;
    const item = control.parentNode;
    if (!item || !element(item) || item.tagName !== "li" || !item.parentNode || !hasClass(item.parentNode, "dblist")) return null;
    const caption = visibleLabel(item);
    if (control.tagName !== "input" || attr(control, "type") !== "checkbox" || attr(control, "value") !== value ||
      contains(control, "checked") || !caption) return null;
    known.add(control);
    if (!controlDisabled(control) && !hiddenInMarkup(control)) offers.push(Object.freeze({ value, label: caption }));
  }
  return Object.freeze(offers);
}

export function decodeRestrictionEditor(doc: Node, scope: Scope, memberId: string, source: URL): RestrictionEditor | null {
  const target = editorTarget(doc, scope, memberId, "ban");
  if (!target) return null;
  const { action, form } = target;
  const entry = formInput(form, "username", "text");
  const reason = named(form, "reason");
  const submit = formInput(form, "bansubmit", "submit");
  const lookup = byId(form, "crimebtn");
  const submission = hiddenPanelFields(form);
  if (!entry || attr(entry, "id") !== "banusername" || hiddenInMarkup(entry) || !reason || reason.tagName !== "textarea" ||
    controlDisabled(reason) || hiddenInMarkup(reason) || contains(reason, "readonly") || label(reason) ||
    !submit || hiddenInMarkup(submit) || !attr(submit, "value") || !lookup || lookup.tagName !== "input" ||
    attr(lookup, "type") !== "button" || attr(lookup, "name") || !submission) return null;
  const username = attr(entry, "value");
  if (whitespace(username) !== target.username || /[\0\r\n]/.test(username)) return null;
  const state = memberState(form, source, memberId, username);
  if (!state) return null;
  const { fields, known } = submission;
  [entry, reason, submit, lookup].forEach((node) => known.add(node));
  const offeredChoices = choices(form, state.text, known);
  const offeredDurations = durations(form, known);
  const offeredCleanup = cleanupOffers(form, known);
  if (!offeredChoices || !offeredDurations || !offeredCleanup || !onlyKnownControls(form, known)) return null;
  fields.bansubmit = attr(submit, "value");
  const page = Object.freeze({ kind: "native-admin-member-restriction" as const, memberId, username, ban: state.ban, history: state.history,
    choices: offeredChoices, durations: offeredDurations, cleanupOffers: offeredCleanup });
  return { page, action, fields };
}

export function restrictionRefusal(doc: Node, scope: Scope, memberId: string): AdminFailure | null {
  const root = byId(doc, "cpcontainer");
  const box = root && one(descendants(root, (node) => hasClass(node, "infobox") && !hiddenInMarkup(node)));
  const heading = box && one(direct(box).filter((node) => node.tagName === "h4" && hasClass(node, "infotitle3")));
  const message = visibleLabel(heading);
  if (message === "You did not enter a reason for this change" || message === "您没有输入执行此变更的理由")
    return { kind: "refused", code: "reason_required" };
  if (!heading || (!message.startsWith("You cannot directly ban this user. Please ") && !message.startsWith("您不能直接禁止该用户，请"))) return null;
  const link = one(descendants(heading, (node) => node.tagName === "a" && attr(node, "target") === "_blank"));
  if (!link || !(exactAction(attr(link, "href"), scope, { action: "portalpermission", uid: memberId }) ||
    exactAction(attr(link, "href"), scope, { action: "members", operation: "search", uid: memberId, submit: "yes", frames: "yes" }))) return null;
  return { kind: "refused", code: "protected_member" };
}

export function sameRestrictionEditor(before: RestrictionEditor, after: RestrictionEditor, days: number) {
  const display = (page: NativeAdminMemberRestriction) => ({
    ...page,
    durations: page.durations.map((offer) => ({ days: offer.days, ...(offer.days === days && { expectedDate: offer.expectedDate }) })),
  });
  return before.action.href === after.action.href && before.fields.bansubmit === after.fields.bansubmit &&
    JSON.stringify(display(before.page)) === JSON.stringify(display(after.page));
}
