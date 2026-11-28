import {
  invalid,
  positive,
  refused,
  sessionChanged,
  unknown,
  type MediaHost,
} from "./host.js";
import { paidQuoteURL, readQuote } from "./paid-attachment.js";
import {
  paymentFields,
  purchaseAcknowledgement,
  readPurchaseAccess,
} from "./paid-attachment-wire.js";
import type {
  MediaSession,
  PaidAttachmentPurchaseApproval,
  PaidAttachmentPurchaseAttempt,
  PaidAttachmentPurchaseCheck,
  PaidAttachmentPurchasePreparation,
  PaidAttachmentPurchaseResult,
  PaidAttachmentPurchaseReview,
  PaidAttachmentTarget,
} from "./types.js";

type Slot =
  | {
      kind: "ready";
      review: PaidAttachmentPurchaseReview;
      owner: MediaSession;
      filename: string;
    }
  | { kind: "preparing" | "rechecking" | "attempted" };

function approved(
  review: PaidAttachmentPurchaseReview,
  approval: PaidAttachmentPurchaseApproval,
) {
  return (
    approval?.approved === true &&
    approval.review === review &&
    approval.attachment?.attachmentId === review.attachment.attachmentId &&
    approval.attachment?.threadId === review.attachment.threadId &&
    approval.amount === review.amount &&
    approval.creditType === review.creditType
  );
}

function accessOutcome(access: Awaited<ReturnType<typeof readPurchaseAccess>>) {
  if (access.kind === "accessible") return "verified";
  return access.kind === "session-changed" ? "session-changed" : "not-verified";
}

export function createPaidAttachmentPurchase(host: MediaHost) {
  const slots = new Map<string, Slot>();
  const reviewKeys = new WeakMap<PaidAttachmentPurchaseReview, string>();
  const attempts = new WeakMap<PaidAttachmentPurchaseAttempt | PaidAttachmentPurchaseReview, string>();
  const blocked = () =>
    invalid("This client is already checking or has attempted this attachment purchase for this member.");
  const unsupportedForm = () =>
    unknown("The forum did not expose a supported single-attachment payment form.");

  async function observe(target: PaidAttachmentTarget, owner: MediaSession) {
    const access = await readPurchaseAccess(host, target, owner);
    if (access.kind === "accessible")
      return { kind: "already-accessible", attachment: target } as const;
    if (access.kind !== "locked") return access;
    const url = paidQuoteURL(host.origin, target);
    const result = await host.request(url, owner);
    if (result.kind !== "response") return result;
    const quote = readQuote(result.response, url, target, owner);
    if (quote.kind !== "offer") return quote;
    return { kind: "quoted", quote, filename: access.filename } as const;
  }

  return {
    async preparePaidAttachmentPurchase(
      target: PaidAttachmentTarget,
    ): Promise<PaidAttachmentPurchasePreparation> {
      const threadId = target?.threadId;
      const attachmentId = target?.attachmentId;
      if (
        typeof threadId !== "string" || !positive(threadId) ||
        typeof attachmentId !== "string" || !positive(attachmentId)
      )
        return invalid("Select one attachment and its thread.");
      const owner = host.session();
      if (!owner || owner.memberId === "0")
        return refused("Sign in to review the attachment purchase.", "login");
      const attachment = Object.freeze({ threadId, attachmentId });
      const key = `${owner.memberId}:${attachmentId}`;
      const slot = slots.get(key);
      if (slot && slot.kind !== "ready") return blocked();
      slots.set(key, { kind: "preparing" });
      try {
        const observation = await observe(attachment, owner);
        if (!host.current(owner)) return sessionChanged;
        if (observation.kind !== "quoted") return observation;
        if (!paymentFields(observation.quote)) return unsupportedForm();
        const { amount, creditType } = observation.quote;
        const review = Object.freeze({ attachment, amount, creditType }) as PaidAttachmentPurchaseReview;
        reviewKeys.set(review, key);
        slots.set(key, {
          kind: "ready", review, owner, filename: observation.filename,
        });
        return { kind: "purchase-ready", review };
      } finally {
        if (slots.get(key)?.kind === "preparing") slots.delete(key);
      }
    },
    async purchasePaidAttachment(
      review: PaidAttachmentPurchaseReview,
      approval: PaidAttachmentPurchaseApproval,
    ): Promise<PaidAttachmentPurchaseResult> {
      const key = reviewKeys.get(review);
      const slot = key === undefined ? undefined : slots.get(key);
      if (
        key === undefined || slot?.kind !== "ready" || slot.review !== review ||
        !approved(review, approval) || slots.get(key) !== slot
      )
        return invalid("Approve the exact terms of an unused purchase review from this client.");
      const { owner } = slot;
      const { attachment } = review;
      slots.set(key, { kind: "rechecking" });
      try {
        if (!host.current(owner)) return sessionChanged;
        const observation = await observe(attachment, owner);
        if (!host.current(owner)) return sessionChanged;
        if (observation.kind !== "quoted") return observation;
        const { quote, filename } = observation;
        if (filename !== slot.filename)
          return unknown("The selected attachment changed since the review.");
        if (quote.amount !== review.amount || quote.creditType !== review.creditType)
          return {
            kind: "terms-changed", attachment,
            terms: { amount: quote.amount, creditType: quote.creditType },
          };
        const fields = paymentFields(quote);
        if (!fields) return unsupportedForm();
        slots.set(key, { kind: "attempted" });
        attempts.set(review, owner.memberId);
        const result = await host.request(quote.action, owner, {
          method: "POST", effect: true, form: fields,
        });
        if (result.kind === "session-changed") {
          attempts.delete(review);
          slots.delete(key);
          return result;
        }
        const attempt = Object.freeze({ attachment }) as PaidAttachmentPurchaseAttempt;
        attempts.set(attempt, owner.memberId);
        const acknowledgement = result.kind === "response"
          ? purchaseAcknowledgement(result.response, quote.action, attachment, owner, filename)
          : "ambiguous";
        const verified = await readPurchaseAccess(host, attachment, owner);
        return {
          kind: "purchase-attempted", attachment, attempt, acknowledgement, debit: "unverified",
          access: host.current(owner) ? accessOutcome(verified) : "session-changed",
        };
      } finally {
        if (slots.get(key)?.kind === "rechecking") slots.delete(key);
      }
    },
    async checkPaidAttachmentPurchase(
      handle: PaidAttachmentPurchaseAttempt | PaidAttachmentPurchaseReview,
    ): Promise<PaidAttachmentPurchaseCheck> {
      const memberId = attempts.get(handle);
      if (!memberId) return invalid("Select a dispatched purchase from this client.");
      const owner = host.session();
      if (!owner || owner.memberId !== memberId) return sessionChanged;
      const observed = await readPurchaseAccess(host, handle.attachment, owner);
      if (!host.current(owner) || observed.kind === "session-changed") return sessionChanged;
      return {
        kind: "purchase-checked", attachment: handle.attachment, debit: "unverified",
        access: observed.kind === "accessible" ? "verified" : "not-verified",
      };
    },
  };
}
