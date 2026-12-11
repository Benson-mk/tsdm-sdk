import { createNativeAdminMemberDeletion } from "./native-member-deletion.js";
import { createNativeAdminGroups } from "./native-groups.js";
import { createNativeAdminOthers } from "./native-member-others.js";
import { createNativeAdminPanel } from "./native-panel.js";
import { createNativeAdminRestrictions } from "./native-restrictions.js";
import { createNativeAdminSessions } from "./native-session.js";
import type { AdminCredentials, AdminFailure, NativeAdminAccess, NativeAdminClientOptions, NativeAdminClosed, NativeAdminLogin,
  NativeAdminMemberDeletion, NativeAdminMemberDeletionResult, NativeAdminOthersCleanup, NativeAdminOthersCleanupResult,
  AdminMemberLookup, NativeAdminGroup, NativeAdminGroupChange, NativeAdminGroupChangeResult, NativeAdminGroupOptions,
  NativeAdminOthersRestrictionCleanup, NativeAdminOthersRestrictionIntent, NativeAdminMemberRestriction,
  NativeAdminMemberRestrictionChange, NativeAdminMemberRestrictionResult, NativeAdminMemberRestrictionReview } from "./types.js";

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
  readNativeAdminGroup(access: NativeAdminAccess, target: string | AdminMemberLookup, options?: NativeAdminGroupOptions):
    Promise<NativeAdminGroup | AdminFailure>;
  readNativeAdminMemberRestriction(access: NativeAdminAccess, target: string | AdminMemberLookup):
    Promise<NativeAdminMemberRestrictionReview | AdminFailure>;
  changeNativeAdminMemberRestriction(page: NativeAdminMemberRestriction, intent: NativeAdminMemberRestrictionChange,
    approved: boolean): Promise<NativeAdminMemberRestrictionResult>;
  changeNativeAdminGroup(page: NativeAdminGroup, intent: NativeAdminGroupChange, approved: boolean): Promise<NativeAdminGroupChangeResult>;
} {
  const panel = createNativeAdminPanel(options);
  return { readNativeAdminAccess: panel.readNativeAdminAccess, ...createNativeAdminSessions(panel),
    ...createNativeAdminMemberDeletion(panel), ...createNativeAdminOthers(panel), ...createNativeAdminGroups(panel),
    ...createNativeAdminRestrictions(panel) };
}
