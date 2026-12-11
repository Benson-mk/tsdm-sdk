import { nativeIdentity } from "../account-forms.js";
import { attr, controlDisabled, descendants, element, hasClass, hiddenInMarkup, visibleLabel, type Element, type Node } from "../html.js";
import { dayIndex, forumClockFromDocument } from "../forum-clock.js";
import { groupEditorRole, groupOptions as optionsOf, selectedRole } from "./native-member-role.js";
import {
  byId, changed, direct, editorFields, editorTarget, exactAction, invalid, malformed, memberEditorRoute, memberIdPattern, named, one,
  onlyKnownControls, panelActionRoute, resolveMemberEditor, stale, successReceipt, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import type {
  AdminFailure, AdminExtendedGroup, AdminMemberLookup, NativeAdminAccess, NativeAdminGroup, NativeAdminGroupChange,
  NativeAdminGroupChangeResult, NativeAdminGroupChoice, NativeAdminGroupExpiry, NativeAdminGroupOption, NativeAdminGroupOptions, NativeAdminGroupState,
} from "./types.js";

const uncertain = { kind: "uncertain", operation: "native-group-change" } as const;
const receipts = ["User group attributes edited successfully", "用户的用户组属性编辑成功"];
const groupTypes = ["system", "special", "specialadmin", "member"] as const;
const roleIds = [0, 1, 2, 3];
const hasAttribute = (node: Element, name: string) => node.attrs.some((item) => item.name === name);

interface GroupEditor {
  page: NativeAdminGroup;
  action: URL;
  fields: Record<string, string>;
}

function calendarDate(raw: string) {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (!match || dayIndex(raw) === null) return null;
  return `${match[1]}-${match[2]!.padStart(2, "0")}-${match[3]!.padStart(2, "0")}`;
}

function extensionRows(form: Element, known: Set<Element>, choices: readonly NativeAdminGroupChoice[]) {
  const checks = descendants(form, (node) => node.tagName === "input" && attr(node, "name") === "extgroupidsnew[]");
  const extendedChoices: NativeAdminGroupOption[] = [];
  const extendedGroups: AdminExtendedGroup[] = [];
  const ids = new Set<string>();
  for (const check of checks) {
    const id = attr(check, "value");
    const field = named(form, `extgroupexpirynew[${id}]`);
    const caption = one(descendants(form, (node) => node.tagName === "label" && attr(node, "for") === `extgid_${id}`));
    const title = visibleLabel(caption);
    const choice = choices.find((group) => group.id === id);
    if (attr(check, "type") !== "checkbox" || attr(check, "id") !== `extgid_${id}` || controlDisabled(check) || hiddenInMarkup(check) || ids.has(id) ||
      !field || field.tagName !== "input" || attr(field, "type") !== "text" || controlDisabled(field) || hiddenInMarkup(field) || hasAttribute(field, "readonly") ||
      !title || choice?.title !== title || choice.type === "member") return null;
    const raw = attr(field, "value");
    const date = calendarDate(raw);
    const checked = hasAttribute(check, "checked");
    if (raw && (!date || !checked)) return null;
    ids.add(id);
    known.add(check);
    known.add(field);
    extendedChoices.push(Object.freeze({ id, title }));
    if (checked) extendedGroups.push(Object.freeze({ groupId: id, ...(date && { expiresOn: date }) }));
  }
  return { extendedChoices: Object.freeze(extendedChoices), extendedGroups: Object.freeze(extendedGroups) };
}

function decodeGroupEditor(doc: Node, scope: Scope, memberId: string): GroupEditor | null {
  const target = editorTarget(doc, scope, memberId, "group");
  if (!target) return null;
  const { action, form, username } = target;
  const submission = editorFields(form, "editsubmit");
  const primary = optionsOf(named(form, "groupidnew"));
  if (!submission || !primary?.selected || primary.options.some(({ type, id }) =>
    !memberIdPattern.test(id) || !groupTypes.some((candidate) => candidate === type))) return null;
  const groupId = primary.selected;
  const currentRole = groupEditorRole(form, groupId);
  if (!currentRole) return null;
  const { related, role } = currentRole;
  const adminId = role.selected === null ? null : Number(role.selected);
  const currentType = primary.options.find(({ id }) => id === groupId)!.type;
  if (hiddenInMarkup(related) === (currentType === "special")) return null;
  const expiryGroup = optionsOf(named(form, "expgroupidnew"));
  const expiryRole = selectedRole(named(form, "expadminidnew"));
  const dateField = named(form, "expirydatenew");
  if (!expiryGroup || expiryGroup.options[0]?.id !== "0" || !expiryRole || !dateField || dateField.tagName !== "input" ||
    attr(dateField, "type") !== "text" || hasAttribute(dateField, "readonly") ||
    [primary.select, expiryGroup.select, expiryRole.select, dateField].some((node) => controlDisabled(node) || hiddenInMarkup(node))) return null;
  const raw = attr(dateField, "value");
  const date = calendarDate(raw);
  if (raw && !date) return null;
  const after = expiryGroup.selected ?? "0";
  const expiryAdminId = expiryRole.selected === null ? (after === "0" ? 0 : null) : Number(expiryRole.selected);
  const expiry = date ? Object.freeze({ date, groupId: after, adminId: expiryAdminId }) : null;
  const groupChoices: readonly NativeAdminGroupChoice[] = Object.freeze(primary.options.map(({ id, title, type }) =>
    Object.freeze({ id, title, type: type as NativeAdminGroupChoice["type"] })));
  const expiryChoices = Object.freeze(expiryGroup.options.map(({ id, title }) => Object.freeze({ id, title })));
  const { fields, known } = submission;
  [primary.select, role.select, expiryGroup.select, expiryRole.select, dateField].forEach((node) => known.add(node));
  const extensions = extensionRows(form, known, groupChoices);
  if (!extensions || !onlyKnownControls(form, known)) return null;
  const roleChoices = Object.freeze(role.options.map(({ id, title }) => Object.freeze({ id: Number(id), title })));
  const page = Object.freeze({ kind: "native-admin-group" as const, memberId, username, groupId, adminId,
    expiry, groupChoices, expiryChoices, roleChoices, ...extensions });
  return { action, fields, page };
}

function fixedRoleChoices(doc: Node, scope: Scope, choices: readonly NativeAdminGroupChoice[]): readonly NativeAdminGroupChoice[] | null {
  const root = byId(doc, "cpcontainer");
  const form = byId(doc, "cpform");
  const header = form && one(descendants(form, (node) => node.tagName === "tr" && hasClass(node, "header") && !hiddenInMarkup(node)));
  if (!root || !form || form.tagName !== "form" || hiddenInMarkup(form) || attr(form, "method") !== "post" ||
    !exactAction(attr(form, "action"), scope, { action: "admingroup" }) || !header || direct(header).length !== 9) return null;
  const observed: NativeAdminGroupChoice[] = [];
  for (const choice of choices) {
    if (choice.type !== "specialadmin") {
      observed.push(choice);
      continue;
    }
    const controlName = `newradminid[${choice.id}]`;
    const controls = descendants(form, (node) => attr(node, "name") === controlName);
    if (!controls.length) {
      observed.push(choice);
      continue;
    }
    const select = one(controls);
    const cell = select?.parentNode;
    const row = cell && element(cell) && cell.parentNode;
    const cells = row && element(row) && row.tagName === "tr" && hasClass(row, "hover") &&
      row.parentNode === header.parentNode ? direct(row) : [];
    const roles = optionsOf(select);
    if (!select || hiddenInMarkup(select) || cells.length !== 9 || cell !== cells[4] || visibleLabel(cells[1]) !== choice.title ||
      visibleLabel(cells[2]) !== `(groupid:${choice.id})` || !roles?.selected || roles.options.length !== 3 ||
      !roles.options.every(({ id }) => ["1", "2", "3"].includes(id))) return null;
    observed.push(Object.freeze({ ...choice, fixedAdminId: Number(roles.selected) }));
  }
  return Object.freeze(observed);
}

function roleFor(choice: NativeAdminGroupChoice, requested: number) {
  if (choice.type === "member") return requested;
  if (choice.type === "system") return roleIds.slice(1).includes(Number(choice.id)) ? Number(choice.id) : null;
  if (choice.type === "special") return requested || null;
  return choice.fixedAdminId;
}

function expiryPlan(page: NativeAdminGroup, intent: NativeAdminGroupChange) {
  if (intent.expiry === null) return { state: null, targetGroup: "0", targetRole: 0 };
  const expiry = intent.expiry;
  if (!expiry || typeof expiry.date !== "string" || calendarDate(expiry.date) !== expiry.date ||
    expiry.groupId === intent.groupId || !page.expiryChoices.some(({ id }) => id === expiry.groupId) || !roleIds.includes(expiry.adminId ?? 0)) return null;
  const chosen = page.groupChoices.find(({ id }) => id === expiry.groupId);
  const requested = expiry.adminId ?? 0;
  if (!chosen && (expiry.groupId !== "0" || requested !== 0)) return null;
  const role = chosen ? roleFor(chosen, requested) : 0;
  if (role === undefined || (expiry.adminId !== undefined && (role ?? 0) !== requested)) return null;
  return { state: { date: expiry.date, groupId: expiry.groupId, adminId: role }, targetGroup: expiry.groupId, targetRole: requested };
}

function groupPlan(page: NativeAdminGroup, intent: NativeAdminGroupChange) {
  if (!intent || !Array.isArray(intent.extendedGroups) ||
    (intent.reason !== undefined && (typeof intent.reason !== "string" || intent.reason.includes("\0"))) ||
    (intent.notify !== undefined && typeof intent.notify !== "boolean") || (intent.notify && !intent.reason?.trim())) return null;
  const choice = page.groupChoices.find(({ id }) => id === intent.groupId);
  const relatedRole = intent.relatedAdminId;
  if (!choice || (relatedRole !== undefined && (choice.type !== "special" || !roleIds.includes(relatedRole)))) return null;
  const storedRole = page.groupId === choice.id ? page.adminId : undefined;
  const requested = relatedRole ?? (choice.type === "special" ? storedRole ?? 0 : 0);
  const adminId = roleFor(choice, requested);
  const expiry = expiryPlan(page, intent);
  if (adminId === undefined || !expiry) return null;
  const selected = new Map<string, AdminExtendedGroup>();
  for (const extension of intent.extendedGroups) {
    if (!extension || selected.has(extension.groupId) || !page.extendedChoices.some(({ id }) => id === extension.groupId)) return null;
    const date = extension.expiresOn;
    if (date !== undefined && date !== "" && (typeof date !== "string" || calendarDate(date) !== date)) return null;
    if (expiry.state && extension.groupId === choice.id && date !== expiry.state.date) return null;
    selected.set(extension.groupId, { groupId: extension.groupId, ...(date && { expiresOn: date }) });
  }
  const extendedGroups = page.extendedChoices.flatMap(({ id }) => selected.has(id) ? [selected.get(id)!] : []);
  // The installed member column is CHAR(20), even though this handler's own guard permits 30.
  if (extendedGroups.map(({ groupId }) => groupId).join("\t").length > 20) return null;
  const state: NativeAdminGroupState = { groupId: choice.id, adminId, expiry: expiry.state, extendedGroups };
  const fields = {
    groupidnew: choice.id, [`adminidnew[${choice.id}]`]: String(requested),
    expirydatenew: expiry.state?.date ?? "", expgroupidnew: expiry.targetGroup, expadminidnew: String(expiry.targetRole),
    reason: intent.reason ?? "", reasonnotify: intent.notify ? "1" : "0",
  };
  return { state, fields };
}

function sameExpiry(left: NativeAdminGroupExpiry | null, right: NativeAdminGroupExpiry | null) {
  return left && right ? left.date === right.date && left.groupId === right.groupId && left.adminId === right.adminId : left === right;
}

function sameState(left: NativeAdminGroupState, right: NativeAdminGroupState) {
  return left.groupId === right.groupId && left.adminId === right.adminId && sameExpiry(left.expiry, right.expiry) &&
    left.extendedGroups.length === right.extendedGroups.length && left.extendedGroups.every(({ groupId, expiresOn }) =>
      right.extendedGroups.some((other) => other.groupId === groupId && other.expiresOn === expiresOn));
}

export function createNativeAdminGroups(panel: NativeAdminPanel): {
  readNativeAdminGroup(grant: NativeAdminAccess, target: string | AdminMemberLookup, options?: NativeAdminGroupOptions): Promise<NativeAdminGroup | AdminFailure>;
  changeNativeAdminGroup(page: NativeAdminGroup, intent: NativeAdminGroupChange, approved: boolean): Promise<NativeAdminGroupChangeResult>;
} {
  const editors = new WeakMap<NativeAdminGroup, { scope: Scope; editor: GroupEditor; includeFixedRoles: boolean }>();
  async function editorFrom(scope: Scope, memberId: string, includeFixedRoles: boolean, username?: string) {
    const reply = await panel.request(memberEditorRoute(scope.dispatch, "group", memberId), scope.session);
    if ("kind" in reply) return reply;
    const editor = decodeGroupEditor(reply.doc, scope, memberId);
    if (!editor || (username !== undefined && editor.page.username !== username)) return malformed;
    if (!includeFixedRoles || !editor.page.groupChoices.some(({ type }) => type === "specialadmin")) return editor;
    const catalogue = await panel.request(panelActionRoute(scope.dispatch, { action: "admingroup" }), scope.session);
    if ("kind" in catalogue) return catalogue;
    const groupChoices = fixedRoleChoices(catalogue.doc, scope, editor.page.groupChoices);
    return groupChoices ? { ...editor, page: Object.freeze({ ...editor.page, groupChoices }) } : malformed;
  }

  async function readNativeAdminGroup(grant: NativeAdminAccess, target: string | AdminMemberLookup, options?: NativeAdminGroupOptions): Promise<NativeAdminGroup | AdminFailure> {
    const scope = panel.scopeFor(grant);
    if (!scope || (options?.includeFixedRoles !== undefined && typeof options.includeFixedRoles !== "boolean")) return invalid;
    const resolved = await resolveMemberEditor(panel, scope, "group", target);
    if ("kind" in resolved) return resolved;
    const includeFixedRoles = options?.includeFixedRoles === true;
    const editor = await editorFrom(scope, resolved.memberId, includeFixedRoles, resolved.username);
    if ("kind" in editor) return editor;
    editors.set(editor.page, { scope, editor, includeFixedRoles });
    return editor.page;
  }

  async function datesAreFuture(scope: Scope, state: NativeAdminGroupState) {
    const dates = state.extendedGroups.flatMap(({ expiresOn }) => expiresOn ? [expiresOn] : []);
    if (state.expiry) dates.push(state.expiry.date);
    if (!dates.length) return true;
    const url = new URL("/forum.php", scope.entry);
    const view = await panel.request(url, scope.session);
    if ("kind" in view || nativeIdentity(view.body, url) !== scope.session.memberId) return false;
    const clock = forumClockFromDocument(view.doc);
    return !!clock && Number.isInteger(clock.offset) && clock.offset >= -12 && clock.offset <= 14 && dates.every((date) => {
      const day = dayIndex(date)!;
      const timestamp = day * 86400 - clock.offset * 3600;
      return day > clock.day && timestamp <= 4294967295;
    });
  }

  async function changeNativeAdminGroup(page: NativeAdminGroup, intent: NativeAdminGroupChange, approved: boolean): Promise<NativeAdminGroupChangeResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const proof = editors.get(page);
    const plan = proof && groupPlan(page, intent);
    if (!proof || !plan) return invalid;
    const { scope, includeFixedRoles } = proof;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    editors.delete(page);
    try {
      if (!await panel.stillAuthorized(scope)) return stale;
      const fresh = await editorFrom(scope, page.memberId, includeFixedRoles);
      if ("kind" in fresh || fresh.action.href !== proof.editor.action.href || fresh.fields.editsubmit !== proof.editor.fields.editsubmit ||
        JSON.stringify(fresh.page) !== JSON.stringify(page)) return stale;
      if (sameState(plan.state, fresh.page)) {
        editors.set(fresh.page, { scope, editor: fresh, includeFixedRoles });
        return { kind: "native-group-verified", changed: false, page: fresh.page };
      }
      if (!await datesAreFuture(scope, plan.state)) return stale;
      const fields = new URLSearchParams({ ...fresh.fields, ...plan.fields });
      for (const { groupId, expiresOn } of plan.state.extendedGroups) {
        fields.append("extgroupidsnew[]", groupId);
        if (expiresOn) fields.set(`extgroupexpirynew[${groupId}]`, expiresOn);
      }
      const result = await panel.request(fresh.action, scope.session, fields.toString());
      if ("kind" in result) return result.kind === "refused" ? result : uncertain;
      if (!successReceipt(result.doc, scope, page.memberId, "group", receipts) || !await panel.stillAuthorized(scope)) return uncertain;
      const readback = await editorFrom(scope, page.memberId, includeFixedRoles);
      if ("kind" in readback || readback.page.username !== page.username || !sameState(plan.state, readback.page)) return uncertain;
      editors.set(readback.page, { scope, editor: readback, includeFixedRoles });
      return { kind: "native-group-verified", changed: true, page: readback.page };
    } finally {
      panel.endWrite();
    }
  }
  return { readNativeAdminGroup, changeNativeAdminGroup };
}
