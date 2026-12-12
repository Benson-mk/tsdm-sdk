import type { NoticeSession } from "../notice-transport.js";
import type { HostResponse } from "../types.js";

export type AdminRequest = {
  readonly fresh: true;
  readonly session: NoticeSession;
  readonly headers: Readonly<Record<string, string>>;
} & (
  | { readonly method: "GET"; readonly effect: false; readonly body?: never }
  | { readonly method: "POST"; readonly effect: true; readonly body: string }
);
export interface AdminClientOptions {
  origin: string;
  session(): NoticeSession | null;
  now?(): number;
  transport: {
    request(
      url: string,
      request: AdminRequest,
    ): Promise<HostResponse & { redirect: "none" | "opaque" | "followed" }>;
  };
}
/** Native ACP distinguishes effectful navigation from read-only form submissions. */
export type NativeAdminRequest = AdminRequest | (Omit<AdminRequest, "method" | "effect" | "body"> & (
  | { readonly method: "GET"; readonly effect: true; readonly body?: never }
  | { readonly method: "POST"; readonly effect: false; readonly body: string }
));
export interface NativeAdminClientOptions extends Omit<AdminClientOptions, "transport"> {
  /** The current jar has no separate ACP cookie, or one issued to the same member. */
  separateAdminCookieBound(session: NoticeSession): boolean;
  transport: {
    request(url: string, request: NativeAdminRequest): ReturnType<AdminClientOptions["transport"]["request"]>;
  };
}
export type AdminAction =
  "admincredit" | "admingroup" | "adminban" | "adminreport";
export interface AdminLoginState {
  readonly locked: boolean;
  readonly retryAfter: number;
  readonly triesLeft: number;
  readonly securityQuestion: boolean;
}
export interface AdminAccess {
  readonly kind: "admin-access";
  readonly enabled: boolean;
  readonly eligible: boolean;
  readonly founder: boolean;
  readonly why?: string;
  readonly capabilities: Readonly<
    Partial<
      Record<AdminAction, { readonly read: boolean; readonly write: boolean }>
    >
  >;
  readonly login: AdminLoginState | null;
  readonly sessionActive: boolean;
}
export interface AdminCredentials {
  readonly password: string;
  readonly question?: { readonly id: number; readonly answer: string };
}
export type AdminFailure =
  | {
      readonly kind:
        | "invalid-input"
        | "invalid-response"
        | "network"
        | "session-changed"
        | "not-confirmed"
        | "in-flight";
    }
  | {
      readonly kind: "refused";
      readonly code: string;
      readonly why?: string;
      readonly retryAfter?: number;
      readonly login?: AdminLoginState;
      readonly action?: AdminAction;
    }
  | {
      readonly kind: "uncertain";
      readonly operation: string;
      readonly operationId?: string;
    };
export type AdminSessionResult =
  AdminFailure | { readonly kind: "admin-opened" | "admin-closed" };

export interface AdminMember {
  readonly memberId: string;
  readonly username: string;
  readonly groupId: string | null;
  readonly group: string;
  readonly adminId: number;
  readonly locked: boolean;
  readonly self: boolean;
  readonly founder: boolean;
}
export interface AdminCreditType {
  readonly id: string;
  readonly title: string;
  readonly unit: string;
}
export interface AdminCreditMember {
  readonly member: AdminMember;
  readonly balances: Readonly<Record<string, number>>;
}
export interface AdminCreditLookup {
  readonly memberIds?: readonly string[];
  readonly usernames?: readonly string[];
}
export interface AdminCredits {
  readonly kind: "admin-credits";
  readonly members: readonly AdminCreditMember[];
  readonly creditTypes: readonly AdminCreditType[];
  readonly missing: readonly string[];
  readonly limits: {
    readonly users: number;
    readonly delta: number;
    readonly reason: number;
  };
  readonly reasonRequired: boolean;
}
export interface AdminWriteIntent {
  readonly operationId: string;
  readonly reason?: string;
  readonly notify?: boolean;
}
export interface NativeAdminAccess {
  readonly kind: "native-admin-access";
  readonly memberId: string;
  readonly username: string;
}
export interface NativeAdminLogin {
  readonly kind: "native-admin-login";
  readonly memberId: string;
  readonly username: string;
  readonly securityQuestion: "optional" | "required" | "unknown";
  readonly questions: readonly { readonly id: number; readonly label: string }[];
}
export interface NativeAdminClosed {
  readonly kind: "native-admin-closed";
  readonly memberId: string;
}
export interface AdminCreditAdjustment extends AdminWriteIntent {
  readonly memberIds: readonly string[];
  readonly deltas: Readonly<Record<string, number>>;
}
export interface NativeAdminReport {
  readonly id: string;
  /** The target displayed by the forum, which can refer to an external site. */
  readonly target: string;
  readonly reportedAt: string;
  readonly reason: string;
  readonly excerpt: string | null;
  readonly reporter: { readonly memberId: string; readonly name: string } | null;
  readonly reward: { readonly title: string; readonly values: readonly number[] } | null;
  readonly resolution: { readonly operator: string; readonly processedAt: string; readonly value: number; readonly creditTitle: string | null } | null;
}
export interface NativeAdminReports {
  readonly kind: "native-admin-reports";
  readonly scope: AdminReportScope;
  readonly page: number;
  readonly pages: number;
  readonly total: number;
  readonly nextURL: string | null;
  readonly reports: readonly NativeAdminReport[];
}
export type NativeAdminReportEffect = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-reports-observed";
  readonly operation: "resolve" | "delete";
  readonly reportIds: readonly string[];
};

export interface AdminDuplicate {
  readonly kind: "duplicate";
  readonly operation: string;
  readonly operationId: string;
}
export interface AdminCreditsAdjusted {
  readonly kind: "credits-adjusted";
  readonly operationId: string;
  readonly changed: Readonly<Record<string, number>>;
  readonly notified: number;
  readonly members: readonly AdminCreditMember[];
}

export type AdminMemberLookup =
  { readonly memberId: string } | { readonly username: string };
export interface AdminGroupChoice {
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly adminId: number;
  readonly relatedAdmin: boolean;
  readonly allowed: boolean;
}
export interface AdminGroupExpiry {
  readonly date: string;
  readonly groupId: string;
  readonly adminId?: number;
}
export interface AdminExtendedGroup {
  readonly groupId: string;
  readonly expiresOn?: string;
}
export interface AdminGroup {
  readonly kind: "admin-group";
  readonly member: AdminMember;
  readonly credits: number;
  readonly expiry: AdminGroupExpiry | null;
  readonly extendedGroups: readonly AdminExtendedGroup[];
  readonly groups: readonly AdminGroupChoice[];
  readonly extensionChoices: readonly AdminGroupChoice[];
  readonly expiryChoices: readonly AdminGroupChoice[];
  readonly adminIds: readonly number[];
  readonly canChange: boolean;
  readonly adminGrant: boolean;
  readonly why?: string;
  readonly maxExtensionLength: number;
  readonly maxReason: number;
  readonly reasonRequired: boolean;
}
export interface AdminGroupChange extends AdminWriteIntent {
  readonly groupId: string;
  readonly adminId?: number;
  readonly expiry?: AdminGroupExpiry | null;
  readonly extendedGroups: readonly AdminExtendedGroup[];
}
export interface AdminGroupAcknowledged {
  readonly kind: "group-acknowledged";
  readonly memberId: string;
  readonly operationId: string;
}

export type AdminReportScope = "pending" | "resolved";
export interface AdminReportResolution {
  readonly operatorId: string | null;
  readonly operator: string;
  readonly time: number;
  readonly value: number;
  readonly creditTitle: string;
}
export interface AdminReport {
  readonly id: string;
  readonly reporterId: string | null;
  readonly reporter: string;
  readonly message: string;
  readonly excerpt: string;
  readonly time: number;
  readonly count: number;
  readonly forum: string;
  readonly forumId: string | null;
  readonly threadId: string | null;
  readonly postId: string | null;
  readonly destination: string | null;
  readonly resolution: AdminReportResolution | null;
}
export interface AdminReportReward {
  readonly credit: AdminCreditType;
  readonly min: number;
  readonly max: number;
  readonly options: readonly number[];
}
export interface AdminReports {
  readonly kind: "admin-reports";
  readonly scope: AdminReportScope;
  readonly page: number;
  readonly pages: number;
  readonly count: number;
  readonly reports: readonly AdminReport[];
  readonly reward: AdminReportReward | null;
  readonly maxMessage: number;
}
export interface AdminReportDecision {
  readonly reportId: string;
  readonly reward?: number;
  readonly message?: string;
}
export type AdminReportEffect =
  | {
      readonly kind: "reports-resolved";
      readonly operationId: string;
      readonly resolved: readonly string[];
      readonly skipped: readonly string[];
      readonly unreported: readonly string[];
    }
  | {
      readonly kind: "reports-deleted";
      readonly operationId: string;
      readonly deleted: readonly string[];
      readonly unreported: readonly string[];
    };

export type AdminBan = "" | "post" | "visit" | "status";
export type AdminCleanup = "post" | "postcomment" | "avatar" | "profile";
export interface AdminCrime {
  readonly action: string;
  readonly text: string;
  readonly time: number;
  readonly reason: string;
  readonly operator: string;
}
export interface AdminMemberState {
  readonly kind: "admin-member-state";
  readonly member: AdminMember;
  readonly banned: AdminBan;
  readonly banExpiry: number;
  readonly posts: number;
  readonly threads: number;
  readonly postRows: number;
  readonly postLeft: number | null;
  readonly clearPending: boolean;
  readonly canChange: boolean;
  readonly why?: string;
  readonly bans: readonly AdminBan[];
  readonly days: readonly number[];
  readonly cleanupChoices: readonly AdminCleanup[];
  readonly batchSize: number;
  readonly maxDays: number;
  readonly maxReason: number;
  readonly reasonRequired: boolean;
  readonly crimes: readonly AdminCrime[];
}
export interface AdminBanChange extends Omit<AdminWriteIntent, "notify"> {
  readonly ban: AdminBan;
  readonly days?: number;
  readonly clear?: readonly AdminCleanup[];
}
export interface AdminCleanupCheckpoint {
  readonly kind: "cleanup-checkpoint";
  readonly memberId: string;
  readonly cursor: string;
  readonly remaining: number;
}
export interface AdminBanAcknowledged {
  readonly kind: "ban-acknowledged";
  readonly memberId: string;
  readonly operationId: string;
  readonly cleared: readonly AdminCleanup[];
  readonly cleanup: AdminCleanupCheckpoint | null;
}
export type AdminCleanupEffect = {
  readonly memberId: string;
  readonly posts: number;
  readonly threads: number;
} & (
  | { readonly kind: "cleanup-complete"; readonly remaining: 0 }
  | {
      readonly kind: "cleanup-progress";
      readonly remaining: number;
      readonly next: AdminCleanupCheckpoint;
    }
);
export interface NativeAdminMemberDeletion {
  readonly kind: "native-admin-member-deletion";
  readonly members: readonly { readonly memberId: string; readonly username: string }[];
  readonly ucenter: "required" | "optional" | "unavailable";
}

export type NativeAdminMemberDeletionResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-admin-members-deleted";
  readonly memberIds: readonly string[];
  readonly ucenter: "requested" | "omitted";
};

export interface NativeAdminMemberRestriction {
  readonly kind: "native-admin-member-restriction";
  readonly memberId: string;
  readonly username: string;
  readonly ban: AdminBan;
  readonly choices: readonly { readonly ban: AdminBan; readonly label: string }[];
  readonly durations: readonly { readonly days: number; readonly label: string; readonly expectedDate: string | null }[];
  readonly cleanupOffers: readonly { readonly value: string; readonly label: string }[];
  readonly history: readonly {
    readonly action: string;
    readonly displayedAt: string;
    readonly reason: string;
    readonly operatorId: string;
    readonly operator: string;
  }[];
}

export interface NativeAdminMemberRestrictionReview extends NativeAdminMemberRestriction {
  readonly groupTerms: {
    readonly groupId: string;
    readonly mainExpiresOn: string | null;
    readonly restorationGroupId: string | null;
    readonly creditGroupIds: readonly string[];
    readonly extendedDates: Readonly<Record<string, string>>;
  };
}

export interface NativeAdminMemberAvatar {
  readonly kind: "native-admin-member-avatar";
  readonly memberId: string;
  readonly username: string;
  readonly state: "custom" | "default";
  readonly url: string;
}

export type NativeAdminMemberRestrictionChange = { readonly reason?: string; readonly avatarReset?: NativeAdminMemberAvatar } & (
  | { readonly ban: "post" | "visit"; readonly days: number; readonly acknowledgeReplyCommentDeletion: true;
      readonly acknowledgeRetainedExpiryTerms?: true }
  | { readonly ban: "" | "status"; readonly acknowledgeGroupReassignment?: true }
);

export type NativeAdminMemberRestrictionResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-admin-restriction-observed";
  readonly changed: boolean;
  readonly page: NativeAdminMemberRestrictionReview;
  readonly avatar?: NativeAdminMemberAvatar;
  /** Main expiry visible in the group editor, at its calendar-day precision. */
  readonly expiryDate: string | null;
};

export interface NativeAdminPostComment {
  readonly id: string;
  readonly username: string;
  readonly threadId: string;
  readonly postId: string;
  readonly text: string;
  readonly displayedAt: string;
}
export interface NativeAdminPostComments {
  readonly kind: "native-admin-post-comments";
  readonly memberId: string;
  readonly page: number;
  readonly pages: number;
  readonly total: number;
  readonly comments: readonly NativeAdminPostComment[];
}
export type NativeAdminPostCommentDeleteResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-admin-post-comment-delete-observed";
  readonly removed: readonly string[];
  readonly page: NativeAdminPostComments;
};

export interface NativeAdminOthersCleanup {
  readonly kind: "native-admin-others-cleanup";
  readonly memberId: string;
  readonly username: string;
  readonly reason: string;
  readonly cleanupLabel: string;
  readonly recordsNormalStatus: true;
}

export type NativeAdminOthersRestrictionIntent = { readonly reason: string } & (
  | { readonly ban: "post" | "visit"; readonly days: number; readonly acknowledgeReplyCommentDeletion: true;
      readonly acknowledgeRestrictionNoticeRemoval: true; readonly acknowledgeRetainedExpiryTerms?: true }
  | { readonly ban: "status"; readonly acknowledgeRestrictionNoticeRemoval: true; readonly acknowledgeGroupReassignment?: true }
  | { readonly ban: ""; readonly acknowledgeGroupReassignment?: true }
);

export interface NativeAdminOthersRestrictionCleanup extends Omit<NativeAdminOthersCleanup, "recordsNormalStatus"> {
  readonly recordsNormalStatus: boolean;
  readonly restriction: {
    readonly current: AdminBan;
    readonly requested: AdminBan;
    readonly days: number;
    readonly label: string;
    readonly mainExpiresOn: string | null;
    readonly creditGroupId?: string;
    readonly retainsExpiryTerms: boolean;
    readonly removesReplyComments: boolean;
    readonly reassignsGroup: boolean;
    readonly discardsRestrictionNotice: boolean;
  };
}

export type NativeAdminOthersCleanupResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-admin-others-submitted";
  readonly memberId: string;
  readonly historyEntry: NativeAdminMemberRestriction["history"][number];
  /** Restriction and main calendar-day expiry observed for an explicit intent. */
  readonly restriction?: { readonly ban: AdminBan; readonly mainExpiresOn: string | null };
};

export interface NativeAdminAuthoredPost {
  readonly postId: string;
  readonly threadId: string;
  readonly forumId: string;
  readonly subject: string;
  readonly preview: string;
  readonly displayedAt: string;
}
export interface NativeAdminAuthoredPosts {
  readonly kind: "native-admin-authored-posts";
  readonly memberId: string;
  readonly username: string;
  readonly beforeForumDate: string;
  readonly tables: readonly {
    readonly tableId: string;
    readonly posts: readonly NativeAdminAuthoredPost[];
  }[];
}
export type NativeAdminAuthoredPostRemovalResult = AdminFailure | {
  readonly kind: "native-admin-authored-post-removal-observed";
  readonly removed: readonly string[];
  readonly remaining: NativeAdminAuthoredPosts;
};
export interface NativeAdminCredits {
  readonly kind: "native-admin-credits";
  readonly memberId: string;
  readonly username: string;
  readonly balances: Readonly<Record<string, number>>;
  readonly creditTypes: readonly AdminCreditType[];
}
export interface NativeAdminCreditSet {
  /** Absolute target balances for the selected displayed currencies. */
  readonly balances: Readonly<Record<string, number>>;
  readonly reason?: string;
  readonly notify?: boolean;
}
export type NativeAdminCreditSetResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-credits-verified";
  readonly changed: readonly string[];
  readonly page: NativeAdminCredits;
};

export interface NativeAdminCreditReward {
  readonly kind: "native-admin-credit-reward";
  readonly members: readonly NativeAdminCredits[];
  readonly deltas: Readonly<Record<string, number>>;
}
export type NativeAdminCreditRewardResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-credit-reward-observed";
  readonly members: readonly NativeAdminCredits[];
  readonly deltas: Readonly<Record<string, number>>;
};

export interface NativeAdminGroupOption {
  readonly id: string;
  readonly title: string;
}
export interface NativeAdminGroupChoice extends NativeAdminGroupOption {
  readonly type: "system" | "special" | "specialadmin" | "member";
  /** The fixed administrator role observed in the separate ACP catalogue. */
  readonly fixedAdminId?: number;
}
export interface NativeAdminGroupOptions {
  readonly includeFixedRoles?: boolean;
}
export interface NativeAdminGroupExpiry {
  readonly date: string;
  readonly groupId: string;
  readonly adminId: number | null;
}
export interface NativeAdminGroupState {
  readonly groupId: string;
  readonly adminId: number | null;
  readonly expiry: NativeAdminGroupExpiry | null;
  readonly extendedGroups: readonly AdminExtendedGroup[];
}
export interface NativeAdminGroup extends NativeAdminGroupState {
  readonly kind: "native-admin-group";
  readonly memberId: string;
  readonly username: string;
  readonly groupChoices: readonly NativeAdminGroupChoice[];
  readonly expiryChoices: readonly NativeAdminGroupOption[];
  readonly roleChoices: readonly { readonly id: number; readonly title: string }[];
  readonly extendedChoices: readonly NativeAdminGroupOption[];
}
export interface NativeAdminGroupChange {
  readonly groupId: string;
  readonly relatedAdminId?: number;
  readonly expiry: { readonly date: string; readonly groupId: string; readonly adminId?: number } | null;
  /** Supply the full replacement for the member's extended group set. */
  readonly extendedGroups: readonly AdminExtendedGroup[];
  readonly reason?: string;
  readonly notify?: boolean;
}
export type NativeAdminGroupChangeResult = AdminFailure | { readonly kind: "stale" } | {
  readonly kind: "native-group-verified";
  readonly changed: boolean;
  readonly page: NativeAdminGroup;
};
