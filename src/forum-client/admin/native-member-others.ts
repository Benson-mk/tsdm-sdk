import { attr, controlDisabled, descendants, hiddenInMarkup, type Element } from "../html.js";
import { groupEditorRole, groupOptions, selectedRole } from "./native-member-role.js";
import {
  changed, editorTarget, invalid, malformed, memberEditorRoute, memberIdPattern, named, panelSuccessReceipt, stale,
  type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import {
  decodeRestrictionEditor, restrictionCalendarDate, restrictionReceipts, restrictionRefusal, sameRestrictionEditor,
  whitespace, type RestrictionEditor,
} from "./native-restriction-form.js";
import type {
  AdminBan, AdminFailure, NativeAdminAccess, NativeAdminOthersCleanup, NativeAdminOthersCleanupResult,
  NativeAdminOthersRestrictionCleanup, NativeAdminOthersRestrictionIntent,
} from "./types.js";

const uncertain = { kind: "uncertain", operation: "native-member-others-cleanup" } as const;
const unavailable = { kind: "refused", code: "others_cleanup_unavailable" } as const;
const conflictingExpiry = { kind: "refused", code: "conflicting_expiry" } as const;
export const restrictionGroup = (ban: AdminBan) => ban === "post" ? "4" : ban === "visit" ? "5" : null;
type NativePreview = NativeAdminOthersCleanup | NativeAdminOthersRestrictionCleanup;
type PreparationFailure = AdminFailure | { readonly kind: "stale" };
export interface TargetGroup {
  groupId: string;
  role: string | null;
  mainExpiresOn: string | null;
  restorationGroup: string | null;
  restorationRole: string | null;
  eligibleCreditGroups: readonly string[];
  extendedDates: Readonly<Record<string, string>>;
}

async function actorFailure(panel: NativeAdminPanel, scope: Scope): Promise<AdminFailure | null> {
  const memberId = scope.session.memberId;
  const url = memberEditorRoute(scope.dispatch, "group", memberId);
  const response = await panel.request(url, scope.session);
  if ("kind" in response) return response;
  const target = editorTarget(response.doc, scope, memberId, "group");
  if (!target || target.username !== scope.username) return malformed;
  const groupId = groupOptions(named(target.form, "groupidnew"))?.selected;
  if (!groupId || !memberIdPattern.test(groupId)) return malformed;
  const selected = groupEditorRole(target.form, groupId)?.role.selected;
  if (!selected) return malformed;
  return selected === "1" ? null : { kind: "refused", code: "others_cleanup_admin_level" };
}

export async function readRestrictionTarget(panel: NativeAdminPanel, scope: Scope, memberId: string) {
  const url = memberEditorRoute(scope.dispatch, "ban", memberId);
  const response = await panel.request(url, scope.session);
  if ("kind" in response) return response;
  return restrictionRefusal(response.doc, scope, memberId) ?? decodeRestrictionEditor(response.doc, scope, memberId, url) ?? malformed;
}

function expiryDates(form: Element) {
  const dates: Record<string, string> = {};
  const checked = descendants(form, node => node.tagName === "input" && attr(node, "type") === "checkbox" &&
    attr(node, "name") === "extgroupidsnew[]" && node.attrs.some(attribute => attribute.name === "checked"));
  for (const control of checked) {
    const id = attr(control, "value");
    const field = named(form, `extgroupexpirynew[${id}]`);
    if (!memberIdPattern.test(id) || controlDisabled(control) || hiddenInMarkup(control) ||
      field?.tagName !== "input" || attr(field, "type") !== "text" || controlDisabled(field) || hiddenInMarkup(field)) return null;
    const value = attr(field, "value");
    const date = value ? restrictionCalendarDate(value) : null;
    if (value && !date) return null;
    if (date) dates[id] = date;
  }
  return dates;
}

export async function readRestrictionGroup(panel: NativeAdminPanel, scope: Scope, editor: RestrictionEditor): Promise<TargetGroup | PreparationFailure> {
  const { memberId, username, ban } = editor.page;
  const url = memberEditorRoute(scope.dispatch, "group", memberId);
  const response = await panel.request(url, scope.session);
  if ("kind" in response) return response;
  const target = editorTarget(response.doc, scope, memberId, "group");
  if (!target || target.username !== whitespace(username)) return malformed;
  const groups = groupOptions(named(target.form, "groupidnew"));
  const groupId = groups?.selected;
  const expiry = named(target.form, "expirydatenew");
  const restorationGroup = groupOptions(named(target.form, "expgroupidnew"));
  const restorationRole = selectedRole(named(target.form, "expadminidnew"));
  if (!groups || !groupId || !memberIdPattern.test(groupId) || expiry?.tagName !== "input" || attr(expiry, "type") !== "text" ||
    controlDisabled(expiry) || hiddenInMarkup(expiry) || !restorationGroup || !restorationRole) return malformed;
  const role = groupEditorRole(target.form, groupId);
  const extendedDates = expiryDates(target.form);
  if (!role || !extendedDates) return malformed;
  const group = restrictionGroup(ban);
  if (group ? group !== groupId : groupId === "4" || groupId === "5") return stale;
  const raw = attr(expiry, "value");
  const mainExpiresOn = raw ? restrictionCalendarDate(raw) : null;
  if (raw && !mainExpiresOn) return malformed;
  const creditGroups = new Set(restorationGroup.options.map(option => option.id));
  // Stock can append a default group to the primary selector when no credit range matches.
  const eligibleCreditGroups = groups.options.filter(option => option.type === "member" && creditGroups.has(option.id)).map(option => option.id);
  return { groupId, role: role.role.selected, mainExpiresOn, restorationGroup: restorationGroup.selected,
    restorationRole: restorationRole.selected, eligibleCreditGroups, extendedDates };
}

function planRestriction(editor: RestrictionEditor, intent: NativeAdminOthersRestrictionIntent) {
  const choice = editor.page.choices.find(candidate => candidate.ban === intent.ban);
  const current = editor.page.ban;
  const removesReplyComments = Boolean(restrictionGroup(intent.ban));
  const reassignsGroup = !removesReplyComments && Boolean(restrictionGroup(current));
  const discardsRestrictionNotice = intent.ban !== "";
  const days = "days" in intent ? intent.days : 0;
  const duration = editor.page.durations.find(candidate => candidate.days === days);
  if (!choice || !duration || (days !== 0 && !duration.expectedDate) ||
    (removesReplyComments && (!("acknowledgeReplyCommentDeletion" in intent) || intent.acknowledgeReplyCommentDeletion !== true)) ||
    (!removesReplyComments && "days" in intent) ||
    (reassignsGroup && (!("acknowledgeGroupReassignment" in intent) || intent.acknowledgeGroupReassignment !== true)) ||
    (discardsRestrictionNotice && (!("acknowledgeRestrictionNoticeRemoval" in intent) || intent.acknowledgeRestrictionNoticeRemoval !== true))) return null;
  return { current, requested: intent.ban, days, label: choice.label, mainExpiresOn: duration.expectedDate,
    removesReplyComments, reassignsGroup, discardsRestrictionNotice };
}

interface GroupTransition {
  readonly requested: AdminBan;
  readonly days: number;
  readonly mainExpiresOn: string | null;
  readonly removesReplyComments: boolean;
  readonly reassignsGroup: boolean;
}

interface QualifiedGroup {
  readonly mainExpiresOn: string | null;
  readonly retainsExpiryTerms: boolean;
  readonly creditGroupId?: string;
}

export function qualifyRestrictionGroup(plan: GroupTransition, group: TargetGroup, acknowledgesRetainedExpiry: boolean):
  QualifiedGroup | Extract<AdminFailure, { kind: "refused" }> {
  const { mainExpiresOn, restorationGroup, eligibleCreditGroups, extendedDates } = group;
  const retainsMain = plan.reassignsGroup && restorationGroup === "0" && mainExpiresOn !== null;
  const retainedTimedTerms = plan.removesReplyComments && (mainExpiresOn !== null || Object.keys(extendedDates).length > 0);
  if (retainedTimedTerms && (plan.days === 0 || !acknowledgesRetainedExpiry)) return conflictingExpiry;
  let creditGroupId;
  if (plan.reassignsGroup) {
    if (mainExpiresOn !== null && restorationGroup === null)
      return { kind: "refused", code: "unverified_restoration_group" } as const;
    if (eligibleCreditGroups.length !== 1) return { kind: "refused", code: "unverified_credit_group" } as const;
    creditGroupId = eligibleCreditGroups[0]!;
  }
  const reviewedMain = plan.removesReplyComments || (plan.reassignsGroup && !retainsMain) ? plan.mainExpiresOn : mainExpiresOn;
  const retainsExpiryTerms = retainsMain || retainedTimedTerms || Object.keys(extendedDates).length > 0 ||
    (!plan.reassignsGroup && !plan.removesReplyComments && mainExpiresOn !== null);
  return { mainExpiresOn: reviewedMain, retainsExpiryTerms, ...(creditGroupId ? { creditGroupId } : {}) };
}

export function matchesRestrictionGroup(observed: TargetGroup, original: TargetGroup, plan: GroupTransition & QualifiedGroup) {
  const expectedGroup = restrictionGroup(plan.requested) ?? plan.creditGroupId ?? original.groupId;
  const expectedRole = plan.removesReplyComments ? null : plan.reassignsGroup ? "0" : original.role;
  return observed.groupId === expectedGroup && observed.role === expectedRole && observed.mainExpiresOn === plan.mainExpiresOn;
}

export function restrictionHistoryEntry(previous: RestrictionEditor, updated: RestrictionEditor, ban: AdminBan, reason: string, scope: Scope) {
  const action = previous.page.choices.find(choice => choice.ban === ban)?.label;
  const matching = (item: RestrictionEditor["page"]["history"][number]) =>
    item.action === action && item.reason === whitespace(reason) && item.operatorId === scope.session.memberId && item.operator === scope.username;
  const counts = new Map<string, number>();
  for (const { displayedAt } of previous.page.history.filter(matching)) {
    counts.set(displayedAt, (counts.get(displayedAt) ?? 0) + 1);
  }
  const added = [];
  for (const item of updated.page.history.filter(matching)) {
    const count = counts.get(item.displayedAt) ?? 0;
    if (count) counts.set(item.displayedAt, count - 1);
    else added.push(item);
  }
  return added.length === 1 && [...counts.values()].every(count => !count) ? added[0] : undefined;
}

export function createNativeAdminOthers(panel: NativeAdminPanel) {
  const previews = new WeakMap<NativePreview, { scope: Scope; editor: RestrictionEditor; group?: TargetGroup }>();

  async function prepareNativeAdminOthersCleanup(access: NativeAdminAccess, memberId: string, reason: string):
    Promise<NativeAdminOthersCleanup | PreparationFailure>;
  async function prepareNativeAdminOthersCleanup(access: NativeAdminAccess, memberId: string, intent: NativeAdminOthersRestrictionIntent):
    Promise<NativeAdminOthersRestrictionCleanup | PreparationFailure>;
  async function prepareNativeAdminOthersCleanup(access: NativeAdminAccess, memberId: string, intent: string | NativeAdminOthersRestrictionIntent) {
    const scope = panel.scopeFor(access);
    const reason = typeof intent === "string" ? intent : intent?.reason;
    if (!scope || scope.dispatch.style !== "x5" || typeof memberId !== "string" ||
      !memberIdPattern.test(memberId) || memberId === scope.session.memberId ||
      typeof reason !== "string" || !reason.trim() || reason.includes("\0")) return invalid;
    if (!panel.current(scope.session)) return changed;
    if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
    const refusal = await actorFailure(panel, scope);
    if (refusal) return refusal;
    const editor = await readRestrictionTarget(panel, scope, memberId);
    if ("kind" in editor) return editor;
    const cleanup = editor.page.cleanupOffers.find(offer => offer.value === "others");
    if (!cleanup) return unavailable;
    const details = { kind: "native-admin-others-cleanup" as const, memberId, username: editor.page.username,
      reason: reason.trim(), cleanupLabel: cleanup.label };
    if (typeof intent === "string") {
      if (editor.page.ban !== "" || !editor.page.choices.some(choice => choice.ban === "")) return unavailable;
      const preview = Object.freeze({ ...details, recordsNormalStatus: true as const });
      previews.set(preview, { scope, editor });
      return preview;
    }
    const plan = planRestriction(editor, intent);
    if (!plan) return invalid;
    const group = await readRestrictionGroup(panel, scope, editor);
    if ("kind" in group) return group;
    const qualified = qualifyRestrictionGroup(plan, group,
      "acknowledgeRetainedExpiryTerms" in intent && intent.acknowledgeRetainedExpiryTerms === true);
    if ("kind" in qualified) return qualified.code === "unverified_credit_group" ? unavailable : qualified;
    const restriction = Object.freeze({ ...plan, ...qualified });
    const preview = Object.freeze({ ...details, recordsNormalStatus: restriction.requested === "", restriction });
    previews.set(preview, { scope, editor, group });
    return preview;
  }

  async function applyNativeAdminOthersCleanup(preview: NativePreview, approved: boolean): Promise<NativeAdminOthersCleanupResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const prepared = previews.get(preview);
    if (!prepared) return invalid;
    const { scope, editor } = prepared;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    previews.delete(preview);
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const current = await readRestrictionTarget(panel, scope, preview.memberId);
      if ("kind" in current) return current.kind === "session-changed" ? current : stale;
      const restriction = "restriction" in preview ? preview.restriction : undefined;
      const ban = restriction?.requested ?? "";
      const days = restriction?.days ?? 0;
      if (!sameRestrictionEditor(editor, current, days)) return stale;
      if (restriction) {
        const group = await readRestrictionGroup(panel, scope, current);
        if ("kind" in group) return group.kind === "session-changed" ? group : stale;
        if (JSON.stringify(group) !== JSON.stringify(prepared.group)) return stale;
      }
      const refusal = await actorFailure(panel, scope);
      if (refusal) return refusal;
      const body = new URLSearchParams({ ...current.fields, uid: preview.memberId, username: current.page.username,
        bannew: ban, banexpirynew: String(days), reason: preview.reason, "clear[others]": "others" });
      const response = await panel.request(current.action, scope.session, body.toString());
      const request = { action: "members", operation: "ban", uid: preview.memberId };
      if ("kind" in response || !panelSuccessReceipt(response.doc, scope, request, restrictionReceipts) ||
        !await panel.stillAuthorized(scope)) return uncertain;
      const updated = await readRestrictionTarget(panel, scope, preview.memberId);
      if ("kind" in updated || updated.page.username !== preview.username || updated.page.ban !== ban) return uncertain;
      const history = restrictionHistoryEntry(current, updated, ban, preview.reason, scope);
      if (!history) return uncertain;
      const result = { kind: "native-admin-others-submitted" as const, memberId: preview.memberId, historyEntry: history };
      if (!restriction) return result;
      const group = await readRestrictionGroup(panel, scope, updated);
      if ("kind" in group || !prepared.group || !matchesRestrictionGroup(group, prepared.group, restriction)) return uncertain;
      return { ...result, restriction: { ban, mainExpiresOn: group.mainExpiresOn } };
    } finally {
      panel.endWrite();
    }
  }

  return { prepareNativeAdminOthersCleanup, applyNativeAdminOthersCleanup };
}
