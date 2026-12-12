import type { PostOpenResult, WrittenPost } from "../posts/client.js";

export type SpecialThreadSettings =
  | {
      kind: "poll";
      choices: readonly string[];
      maxChoices?: number;
      expiresAfterDays?: number;
      resultsAfterVote?: boolean;
      publicVotes?: boolean;
    }
  | { kind: "bounty"; price: number }
  | {
      kind: "activity";
      startsAt: string;
      endsAt?: string;
      place: string;
      category: string;
      city?: string;
      capacity?: number;
      cost?: number;
      credit?: number;
      gender?: string;
      expiresAt?: string;
      requiredProfileFields?: readonly string[];
      extraFields?: readonly string[];
    }
  | {
      kind: "debate";
      affirmative: string;
      negative: string;
      endsAt?: string;
      umpire?: string;
    }
  | {
      kind: "red-packet";
      total: number;
      shares: number;
      split?: "lucky" | "even";
      requireReply?: boolean;
      password?: string;
      recipients?: string;
      expiresAfterHours?: string;
      blessing?: string;
    };
export type SpecialThreadKind = SpecialThreadSettings["kind"];

export interface DebateEditFields {
  readonly affirmpoint: string;
  readonly negapoint: string;
  readonly endtime: string;
  readonly umpire: string;
}
export interface SpecialThreadEditTarget<
  Kind extends "debate" | "poll" | "activity" | "bounty" = "debate" | "poll" | "activity" | "bounty",
> {
  readonly threadType: Kind;
  readonly boardId: string;
  readonly threadId: string;
  readonly postId: string;
}
export interface DebateEditForm {
  readonly target: SpecialThreadEditTarget<"debate">;
  readonly debate: DebateEditFields;
}
export interface PollEditControl<Value> {
  readonly value: Value;
  readonly writable: boolean;
}
export interface PollEditOption {
  readonly id: string;
  readonly label?: PollEditControl<string>;
  readonly displayOrder?: PollEditControl<string>;
}
export interface PollEditFields {
  readonly options: readonly PollEditOption[];
  /** Review-only raw stock value, which may be rounded days or a localized state. */
  readonly expiration?: { readonly value: string; readonly writable: false };
  readonly maxChoices?: PollEditControl<string>;
  readonly resultsAfterVoting?: PollEditControl<boolean>;
  readonly publicVoters?: PollEditControl<boolean>;
}
export interface PollEditForm {
  readonly target: SpecialThreadEditTarget<"poll">;
  readonly poll: PollEditFields;
}
export type SpecialThreadEditForm = DebateEditForm | PollEditForm | ActivityEditForm | BountyEditForm;
export type SpecialThreadEditPreparation<Form extends SpecialThreadEditForm = SpecialThreadEditForm> =
  | { kind: "post-form"; form: Form }
  | Exclude<PostOpenResult, { kind: "post-form" }>;
export type DebateEditInput = Partial<DebateEditFields>;
export interface PollEditInput {
  readonly options?: readonly { readonly id: string; readonly label?: string; readonly displayOrder?: string }[];
  readonly maxChoices?: string;
  readonly resultsAfterVoting?: boolean;
  readonly publicVoters?: boolean;
}
export type SpecialThreadEditInput = DebateEditInput | PollEditInput | ActivityEditInput | BountyEditInput;
export type SpecialThreadEditResult =
  | { kind: "edited"; post: WrittenPost; bounty?: BountyEditFields }
  | {
      kind: "refused";
      reason?:
        | "debate_endtime_invalid"
        | "activity_sort_please"
        | "reward_credits_fall"
        | "reward_credits_invalid"
        | "reward_credits_between"
        | "reward_credits_shortage";
    }
  | {
      kind: "unsupported";
      reason: "unqualified-expiration" | "unqualified-poll-fields" | "unqualified-activity-fields";
    }
  | { kind: "invalid-input"; reason?: "reward_credits_please" }
  | { kind: "session-changed" | "conflict" | "uncertain" };

export interface ActivityEditControl {
  readonly value: string;
  readonly disabled: boolean;
}
export type ActivityEditImage =
  | { readonly state: "omitted" }
  | { readonly state: "blank"; readonly activityaid: "" }
  | { readonly state: "unverified"; readonly activityaid: string | null }
  | {
      readonly state: "verified";
      readonly activityaid: string;
      readonly url: string;
    };
export interface ActivityEditFields {
  readonly time: Readonly<{
    mode: "single" | "range";
    modeDisabled: boolean;
    singleStart: ActivityEditControl | null;
    rangeStart: ActivityEditControl | null;
    rangeEnd: ActivityEditControl | null;
  }>;
  readonly category: ActivityEditControl | null;
  readonly categories: readonly string[];
  readonly place: ActivityEditControl | null;
  readonly capacity: ActivityEditControl | null;
  readonly gender: ActivityEditControl | null;
  readonly cost: ActivityEditControl | null;
  readonly expiresAt: ActivityEditControl | null;
  readonly profileFields: readonly Readonly<{
    value: string;
    label: string;
    checked: boolean;
    disabled: boolean;
  }>[];
  readonly extraFields: ActivityEditControl | null;
  readonly credit: Readonly<{
    amount: ActivityEditControl;
    title: string | null;
    id: null;
    unit: null;
    min: number | null;
    max: number | null;
  }> | null;
  readonly image: ActivityEditImage;
  readonly canSubmit: boolean;
}
export interface ActivityEditForm {
  readonly target: SpecialThreadEditTarget<"activity">;
  readonly activity: ActivityEditFields;
}
export interface ActivityEditInput {
  readonly time?:
    | { mode: "single"; startsAt: string }
    | { mode: "range"; startsAt: string; endsAt: string };
  readonly place?: string;
  readonly category?: string;
  readonly capacity?: number;
  readonly gender?: "0" | "1" | "2";
  readonly cost?: number;
  readonly expiresAt?: string;
  readonly requiredProfileFields?: readonly string[];
  readonly credit?: number;
}

export type BountyEditTarget = SpecialThreadEditTarget<"bounty">;
interface BountyEditTerms {
  readonly price: number;
  readonly credit: Readonly<{
    id: number | null;
    title: string;
    unit: string | null;
  }>;
  readonly min: number;
  readonly max: number;
  readonly tax: number;
  readonly have: number | null;
  readonly expirationDays: number | null;
}
export type BountyEditFields = BountyEditTerms &
  (
    | {
        readonly state: "open";
        readonly rewardprice: Readonly<{ type: "text"; value: string }>;
      }
    | { readonly state: "readonly" }
    | {
        readonly state: "resolved";
        readonly rewardprice: Readonly<{ type: "hidden"; value: string }>;
      }
  );
export interface BountyEditForm {
  readonly target: BountyEditTarget;
  readonly bounty: BountyEditFields;
}
export interface BountyEditInput {
  readonly rewardprice: number | "";
}
