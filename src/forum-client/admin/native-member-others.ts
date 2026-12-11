import { groupEditorRole, groupOptions } from "./native-member-role.js";
import {
  changed, editorTarget, invalid, malformed, memberEditorRoute, memberIdPattern, named, panelSuccessReceipt, stale,
  type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import {
  decodeRestrictionEditor, restrictionReceipts, restrictionRefusal, sameRestrictionEditor, whitespace, type RestrictionEditor,
} from "./native-restriction-form.js";
import type { AdminFailure, NativeAdminAccess, NativeAdminOthersCleanup, NativeAdminOthersCleanupResult } from "./types.js";

const uncertain = { kind: "uncertain", operation: "native-member-others-cleanup" } as const;
const unavailable = { kind: "refused", code: "others_cleanup_unavailable" } as const;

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

async function readTarget(panel: NativeAdminPanel, scope: Scope, memberId: string) {
  const url = memberEditorRoute(scope.dispatch, "ban", memberId);
  const response = await panel.request(url, scope.session);
  if ("kind" in response) return response;
  return restrictionRefusal(response.doc, scope, memberId) ?? decodeRestrictionEditor(response.doc, scope, memberId, url) ?? malformed;
}

function historyEntry(previous: RestrictionEditor, updated: RestrictionEditor, reason: string, scope: Scope) {
  const action = previous.page.choices.find(choice => choice.ban === "")?.label;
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
  const previews = new WeakMap<NativeAdminOthersCleanup, { scope: Scope; editor: RestrictionEditor }>();

  async function prepareNativeAdminOthersCleanup(access: NativeAdminAccess, memberId: string, reason: string) {
    const scope = panel.scopeFor(access);
    if (!scope || scope.dispatch.style !== "x5" || typeof memberId !== "string" ||
      !memberIdPattern.test(memberId) || memberId === scope.session.memberId ||
      typeof reason !== "string" || !reason.trim() || reason.includes("\0")) return invalid;
    if (!panel.current(scope.session)) return changed;
    if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
    const refusal = await actorFailure(panel, scope);
    if (refusal) return refusal;
    const editor = await readTarget(panel, scope, memberId);
    if ("kind" in editor) return editor;
    const cleanup = editor.page.cleanupOffers.find(offer => offer.value === "others");
    if (!cleanup || editor.page.ban !== "" || !editor.page.choices.some(choice => choice.ban === "")) return unavailable;
    const preview = Object.freeze({ kind: "native-admin-others-cleanup" as const, memberId, username: editor.page.username,
      reason: reason.trim(), cleanupLabel: cleanup.label, recordsNormalStatus: true as const });
    previews.set(preview, { scope, editor });
    return preview;
  }

  async function applyNativeAdminOthersCleanup(preview: NativeAdminOthersCleanup, approved: boolean): Promise<NativeAdminOthersCleanupResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const prepared = previews.get(preview);
    if (!prepared) return invalid;
    const { scope, editor } = prepared;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    previews.delete(preview);
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const current = await readTarget(panel, scope, preview.memberId);
      if ("kind" in current) return current.kind === "session-changed" ? current : stale;
      if (!sameRestrictionEditor(editor, current, 0)) return stale;
      const refusal = await actorFailure(panel, scope);
      if (refusal) return refusal;
      const body = new URLSearchParams({ ...current.fields, uid: preview.memberId, username: current.page.username,
        bannew: "", banexpirynew: "0", reason: preview.reason, "clear[others]": "others" });
      const response = await panel.request(current.action, scope.session, body.toString());
      const request = { action: "members", operation: "ban", uid: preview.memberId };
      if ("kind" in response || !panelSuccessReceipt(response.doc, scope, request, restrictionReceipts) ||
        !await panel.stillAuthorized(scope)) return uncertain;
      const updated = await readTarget(panel, scope, preview.memberId);
      if ("kind" in updated || updated.page.username !== preview.username || updated.page.ban !== "") return uncertain;
      const history = historyEntry(current, updated, preview.reason, scope);
      return history ? { kind: "native-admin-others-submitted", memberId: preview.memberId, historyEntry: history } : uncertain;
    } finally {
      panel.endWrite();
    }
  }

  return { prepareNativeAdminOthersCleanup, applyNativeAdminOthersCleanup };
}
