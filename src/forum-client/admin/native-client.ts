import { createNativeAdminPanel } from "./native-panel.js";
import { createNativeAdminSessions } from "./native-session.js";
import type { AdminCredentials, AdminFailure, NativeAdminAccess, NativeAdminClientOptions, NativeAdminClosed, NativeAdminLogin } from "./types.js";

export function createNativeAdminClient(options: NativeAdminClientOptions): {
  readNativeAdminAccess(url: string): Promise<NativeAdminAccess | AdminFailure>;
  readNativeAdminSession(url: string): Promise<NativeAdminAccess | NativeAdminLogin | AdminFailure>;
  openNativeAdminSession(offer: NativeAdminLogin, credentials: AdminCredentials, approved: boolean): Promise<NativeAdminAccess | AdminFailure | { readonly kind: "stale" }>;
  closeNativeAdminSession(access: NativeAdminAccess, approved: boolean): Promise<NativeAdminClosed | AdminFailure | { readonly kind: "stale" }>;
} {
  const panel = createNativeAdminPanel(options);
  return { readNativeAdminAccess: panel.readNativeAdminAccess, ...createNativeAdminSessions(panel) };
}
