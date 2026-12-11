import type { NativeAdminAvatars } from "./native-avatars.js";
import { matchesRestrictionGroup, qualifyRestrictionGroup, readRestrictionGroup, readRestrictionTarget,
  restrictionGroup, restrictionHistoryEntry, type TargetGroup } from "./native-member-others.js";
import { changed, invalid, malformed, panelSuccessReceipt, resolveMemberEditor, stale,
  type NativeAdminPanel, type Scope } from "./native-panel.js";
import { restrictionReceipts, restrictionRefusal, sameRestrictionEditor, whitespace, type RestrictionEditor } from "./native-restriction-form.js";
import type { AdminFailure, AdminMemberLookup, NativeAdminAccess, NativeAdminMemberAvatar, NativeAdminMemberRestriction,
  NativeAdminMemberRestrictionChange, NativeAdminMemberRestrictionResult, NativeAdminMemberRestrictionReview } from "./types.js";

const restrictionUncertain = { kind: "uncertain", operation: "native-restriction-change" } as const;
const avatarUncertain = { kind: "uncertain", operation: "native-restriction-avatar-reset" } as const;

function planChange(page: NativeAdminMemberRestriction, intent: NativeAdminMemberRestrictionChange) {
  if (!intent || typeof intent !== "object" || "clear" in intent) return null;
  const reason = intent.reason ?? "";
  if (typeof reason !== "string" || reason.includes("\0") || !page.choices.some(choice => choice.ban === intent.ban)) return null;
  const removesReplyComments = Boolean(restrictionGroup(intent.ban));
  const reassignsGroup = !removesReplyComments && Boolean(restrictionGroup(page.ban));
  const days = "days" in intent ? intent.days : 0;
  const duration = page.durations.find(candidate => candidate.days === days);
  if (!duration || (days !== 0 && !duration.expectedDate) || (removesReplyComments !== ("days" in intent)) ||
    (removesReplyComments && !("acknowledgeReplyCommentDeletion" in intent && intent.acknowledgeReplyCommentDeletion === true)) ||
    (reassignsGroup && !("acknowledgeGroupReassignment" in intent && intent.acknowledgeGroupReassignment === true))) return null;
  return { requested: intent.ban, days, reason: reason.trim(), mainExpiresOn: duration.expectedDate, removesReplyComments, reassignsGroup,
    acknowledgesRetainedExpiry: "acknowledgeRetainedExpiryTerms" in intent && intent.acknowledgeRetainedExpiryTerms === true };
}

export function createNativeAdminRestrictions(panel: NativeAdminPanel, avatars: NativeAdminAvatars) {
  const reviews = new WeakMap<NativeAdminMemberRestriction, { scope: Scope; editor: RestrictionEditor; group: TargetGroup }>();

  function review(scope: Scope, editor: RestrictionEditor, group: TargetGroup): NativeAdminMemberRestrictionReview {
    const groupTerms = Object.freeze({ groupId: group.groupId, mainExpiresOn: group.mainExpiresOn,
      restorationGroupId: group.restorationGroup, creditGroupIds: Object.freeze([...group.eligibleCreditGroups]),
      extendedDates: Object.freeze({ ...group.extendedDates }) });
    const page = Object.freeze({ ...editor.page, groupTerms });
    reviews.set(page, { scope, editor, group });
    return page;
  }

  async function readNativeAdminMemberRestriction(access: NativeAdminAccess, target: string | AdminMemberLookup):
    Promise<NativeAdminMemberRestrictionReview | AdminFailure> {
    const scope = panel.scopeFor(access);
    if (!scope || scope.dispatch.style !== "x5") return invalid;
    const resolved = await resolveMemberEditor(panel, scope, "ban", target);
    if ("kind" in resolved) return resolved;
    const editor = await readRestrictionTarget(panel, scope, resolved.memberId);
    if ("kind" in editor) return editor;
    if (resolved.username !== undefined && resolved.username !== whitespace(editor.page.username)) return malformed;
    const group = await readRestrictionGroup(panel, scope, editor);
    if ("kind" in group) return group.kind === "stale" ? malformed : group;
    return review(scope, editor, group);
  }

  async function changeNativeAdminMemberRestriction(page: NativeAdminMemberRestriction, intent: NativeAdminMemberRestrictionChange,
    approved: boolean): Promise<NativeAdminMemberRestrictionResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const evidence = reviews.get(page);
    const transition = evidence && planChange(page, intent);
    if (!evidence || !transition) return invalid;
    const { scope, editor, group } = evidence;
    const avatar = intent.avatarReset;
    if (avatar !== undefined) {
      if (!avatar || !avatars.owns(avatar, scope) || avatar.memberId !== page.memberId || avatar.username !== whitespace(page.username) ||
        !page.cleanupOffers.some(offer => offer.value === "avatar")) return invalid;
      if (avatar.state === "default") return { kind: "refused", code: "avatar_already_default" };
    }
    const uncertain = avatar ? avatarUncertain : restrictionUncertain;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    reviews.delete(page);
    if (avatar) avatars.consume(avatar);
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const fresh = await readRestrictionTarget(panel, scope, page.memberId);
      if ("kind" in fresh) return fresh.kind === "refused" || fresh.kind === "session-changed" ? fresh : stale;
      if (!sameRestrictionEditor(editor, fresh, transition.days)) return stale;
      const currentGroup = await readRestrictionGroup(panel, scope, fresh);
      if ("kind" in currentGroup) return currentGroup;
      if (JSON.stringify(group) !== JSON.stringify(currentGroup)) return stale;
      if (!avatar && !transition.removesReplyComments && page.ban === transition.requested) {
        return { kind: "native-admin-restriction-observed", changed: false, page: review(scope, fresh, currentGroup),
          expiryDate: currentGroup.mainExpiresOn };
      }
      const expected = qualifyRestrictionGroup(transition, currentGroup, transition.acknowledgesRetainedExpiry);
      if ("kind" in expected) return expected;
      if (avatar) {
        const active = await avatars.observe(scope, page.memberId);
        if (active.kind !== "native-admin-member-avatar") return active;
        if (!avatars.sameCustom(avatar, active)) return stale;
      }
      const body = new URLSearchParams({ ...fresh.fields, uid: page.memberId, username: fresh.page.username,
        bannew: transition.requested, banexpirynew: String(transition.days), reason: transition.reason,
        ...(avatar && { "clear[avatar]": "avatar" }) });
      const response = await panel.request(fresh.action, scope.session, body.toString());
      if ("kind" in response) return response.kind === "refused" ? response : uncertain;
      const refusal = restrictionRefusal(response.doc, scope, page.memberId);
      if (refusal) return refusal;
      if (!panelSuccessReceipt(response.doc, scope, { action: "members", operation: "ban", uid: page.memberId }, restrictionReceipts) ||
        !await panel.stillAuthorized(scope)) return uncertain;
      const updated = await readRestrictionTarget(panel, scope, page.memberId);
      if ("kind" in updated || updated.page.username !== page.username || updated.page.ban !== transition.requested ||
        !restrictionHistoryEntry(fresh, updated, transition.requested, transition.reason, scope)) return uncertain;
      const observed = await readRestrictionGroup(panel, scope, updated);
      if ("kind" in observed || !matchesRestrictionGroup(observed, currentGroup, { ...transition, ...expected }) ||
        JSON.stringify(observed.extendedDates) !== JSON.stringify(currentGroup.extendedDates)) return uncertain;
      let verifiedAvatar: NativeAdminMemberAvatar | undefined;
      if (avatar) {
        const check = await avatars.observe(scope, page.memberId);
        if (check.kind !== "native-admin-member-avatar" || check.state !== "default" || check.username !== avatar.username) return uncertain;
        verifiedAvatar = check;
      }
      return { kind: "native-admin-restriction-observed", changed: true, page: review(scope, updated, observed), expiryDate: observed.mainExpiresOn,
        ...(verifiedAvatar && { avatar: verifiedAvatar }) };
    } finally {
      panel.endWrite();
    }
  }

  return { readNativeAdminMemberRestriction, changeNativeAdminMemberRestriction };
}
