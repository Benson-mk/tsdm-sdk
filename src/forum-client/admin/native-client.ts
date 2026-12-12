import { createNativeAdminAvatars } from "./native-avatars.js";
import { createNativeAdminAuthoredPosts } from "./native-authored-posts.js";
import { createNativeAdminCreditEditor } from "./native-credit-set.js";
import { createNativeAdminMemberDeletion } from "./native-member-deletion.js";
import { createNativeAdminGroups } from "./native-groups.js";
import { createNativeAdminOthers } from "./native-member-others.js";
import { createNativeAdminPanel } from "./native-panel.js";
import { createNativeAdminPostComments } from "./native-post-comments.js";
import { createNativeAdminReports } from "./native-reports.js";
import { createNativeAdminRestrictions } from "./native-restrictions.js";
import { createNativeAdminSessions } from "./native-session.js";
import type { AdminCredentials, AdminFailure, NativeAdminAccess, NativeAdminClientOptions, NativeAdminClosed, NativeAdminLogin,
  NativeAdminMemberDeletion, NativeAdminMemberDeletionResult, NativeAdminOthersCleanup, NativeAdminOthersCleanupResult,
  AdminMemberLookup, NativeAdminGroup, NativeAdminGroupChange, NativeAdminGroupChangeResult, NativeAdminGroupOptions,
  NativeAdminOthersRestrictionCleanup, NativeAdminOthersRestrictionIntent, NativeAdminMemberRestriction,
  NativeAdminMemberAvatar, NativeAdminMemberRestrictionChange, NativeAdminMemberRestrictionResult, NativeAdminMemberRestrictionReview, NativeAdminPostComments,
  NativeAdminPostCommentDeleteResult, NativeAdminAuthoredPosts, NativeAdminAuthoredPostRemovalResult, NativeAdminCredits, NativeAdminCreditSet, NativeAdminCreditSetResult,
  NativeAdminCreditReward, NativeAdminCreditRewardResult, AdminReportDecision, AdminReportScope, NativeAdminReports, NativeAdminReportEffect } from "./types.js";

export function createNativeAdminClient(options: NativeAdminClientOptions): {
  readNativeAdminAccess(url: string): Promise<NativeAdminAccess | AdminFailure>;
  readNativeAdminSession(url: string): Promise<NativeAdminAccess | NativeAdminLogin | AdminFailure>;
  openNativeAdminSession(offer: NativeAdminLogin, credentials: AdminCredentials, approved: boolean): Promise<NativeAdminAccess | AdminFailure | { readonly kind: "stale" }>;
  closeNativeAdminSession(access: NativeAdminAccess, approved: boolean): Promise<NativeAdminClosed | AdminFailure | { readonly kind: "stale" }>;
  prepareNativeAdminMemberDeletion(access: NativeAdminAccess, memberIds: readonly string[]): Promise<NativeAdminMemberDeletion | AdminFailure | { readonly kind: "stale" }>;
  deleteNativeAdminMembers(preview: NativeAdminMemberDeletion, intent: { readonly includeUCenter: boolean },
    approved: boolean): Promise<NativeAdminMemberDeletionResult>;
  prepareNativeAdminOthersCleanup(access: NativeAdminAccess, memberId: string, reason: string):
    Promise<NativeAdminOthersCleanup | AdminFailure | { readonly kind: "stale" }>;
  prepareNativeAdminOthersCleanup(access: NativeAdminAccess, memberId: string, intent: NativeAdminOthersRestrictionIntent):
    Promise<NativeAdminOthersRestrictionCleanup | AdminFailure | { readonly kind: "stale" }>;
  applyNativeAdminOthersCleanup(preview: NativeAdminOthersCleanup | NativeAdminOthersRestrictionCleanup,
    approved: boolean): Promise<NativeAdminOthersCleanupResult>;
  readNativeAdminCredits(access: NativeAdminAccess, target: string | AdminMemberLookup): Promise<NativeAdminCredits | AdminFailure>;
  setNativeAdminCredits(page: NativeAdminCredits, intent: NativeAdminCreditSet, approved: boolean): Promise<NativeAdminCreditSetResult>;
  prepareNativeAdminCreditReward(access: NativeAdminAccess, members: readonly NativeAdminCredits[],
    deltas: Readonly<Record<string, number>>): Promise<NativeAdminCreditReward | AdminFailure>;
  applyNativeAdminCreditReward(plan: NativeAdminCreditReward, approved: boolean): Promise<NativeAdminCreditRewardResult>;
  readNativeAdminReports(access: NativeAdminAccess, scope: AdminReportScope): Promise<NativeAdminReports | AdminFailure>;
  openNextNativeAdminReports(page: NativeAdminReports): Promise<NativeAdminReports | AdminFailure>;
  resolveNativeAdminReports(page: NativeAdminReports, decisions: readonly AdminReportDecision[], approved: boolean): Promise<NativeAdminReportEffect>;
  deleteNativeAdminReports(page: NativeAdminReports, ids: readonly string[], approved: boolean): Promise<NativeAdminReportEffect>;
  readNativeAdminGroup(access: NativeAdminAccess, target: string | AdminMemberLookup, options?: NativeAdminGroupOptions):
    Promise<NativeAdminGroup | AdminFailure>;
  readNativeAdminPostComments(access: NativeAdminAccess, memberId: string): Promise<NativeAdminPostComments | AdminFailure>;
  openNextNativeAdminPostComments(page: NativeAdminPostComments): Promise<NativeAdminPostComments | AdminFailure>;
  deleteNativeAdminPostComments(page: NativeAdminPostComments, ids: readonly string[], approved: boolean): Promise<NativeAdminPostCommentDeleteResult>;
  readNativeAdminAuthoredPosts(access: NativeAdminAccess, memberId: string,
    options: { beforeForumDate: string }): Promise<NativeAdminAuthoredPosts | AdminFailure | { readonly kind: "stale" }>;
  verifyNativeAdminAuthoredPostRemoval(before: NativeAdminAuthoredPosts, removedPostIds: readonly string[]): Promise<NativeAdminAuthoredPostRemovalResult>;
  readNativeAdminMemberAvatar(access: NativeAdminAccess, memberId: string): Promise<NativeAdminMemberAvatar | AdminFailure>;
  readNativeAdminMemberRestriction(access: NativeAdminAccess, target: string | AdminMemberLookup):
    Promise<NativeAdminMemberRestrictionReview | AdminFailure>;
  changeNativeAdminMemberRestriction(page: NativeAdminMemberRestriction, intent: NativeAdminMemberRestrictionChange,
    approved: boolean): Promise<NativeAdminMemberRestrictionResult>;
  changeNativeAdminGroup(page: NativeAdminGroup, intent: NativeAdminGroupChange, approved: boolean): Promise<NativeAdminGroupChangeResult>;
} {
  const panel = createNativeAdminPanel(options);
  const avatars = createNativeAdminAvatars(panel);
  return { readNativeAdminAccess: panel.readNativeAdminAccess, ...createNativeAdminSessions(panel),
    ...createNativeAdminMemberDeletion(panel), ...createNativeAdminOthers(panel), ...createNativeAdminGroups(panel),
    ...createNativeAdminRestrictions(panel, avatars), readNativeAdminMemberAvatar: avatars.readNativeAdminMemberAvatar,
    ...createNativeAdminPostComments(panel), ...createNativeAdminAuthoredPosts(panel, options.now ?? Date.now),
    ...createNativeAdminCreditEditor(panel), ...createNativeAdminReports(panel) };
}
