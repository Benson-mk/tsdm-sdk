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
export interface SpecialThreadEditTarget<Kind extends "debate" | "poll" = "debate" | "poll"> {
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
export type SpecialThreadEditForm = DebateEditForm | PollEditForm;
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
export type SpecialThreadEditInput = DebateEditInput | PollEditInput;
export type SpecialThreadEditResult =
  | { kind: "edited"; post: WrittenPost }
  | { kind: "refused"; reason?: "debate_endtime_invalid" }
  | { kind: "unsupported"; reason: "unqualified-expiration" | "unqualified-poll-fields" }
  | { kind: "invalid-input" | "session-changed" | "conflict" | "uncertain" };
