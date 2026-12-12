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
export interface SpecialThreadEditTarget {
  readonly threadType: "debate";
  readonly boardId: string;
  readonly threadId: string;
  readonly postId: string;
}
export interface SpecialThreadEditForm {
  readonly target: SpecialThreadEditTarget;
  readonly debate: DebateEditFields;
}
export type SpecialThreadEditPreparation =
  | { kind: "post-form"; form: SpecialThreadEditForm }
  | Exclude<PostOpenResult, { kind: "post-form" }>;
export type SpecialThreadEditInput = Partial<DebateEditFields>;
export type SpecialThreadEditResult =
  | { kind: "edited"; post: WrittenPost }
  | { kind: "refused"; reason?: "debate_endtime_invalid" }
  | { kind: "invalid-input" | "session-changed" | "conflict" | "uncertain" };
