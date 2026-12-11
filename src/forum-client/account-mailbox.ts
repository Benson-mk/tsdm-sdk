import { nativeIdentity, operationURL } from "./account-forms.js";
import { attr, children, descendants, documentFrom, element, hasClass, hiddenInMarkup, text, visibleLabel, type Element } from "./html.js";
import type {
  AccountFailure, MailboxActivationOffer, MailboxActivationResult, MailboxVerificationOffer, MailboxVerificationResult, MailboxVerificationState,
} from "./account-client.js";
import type { HostResponse } from "./types.js";

const accountQuery = { mod: "spacecp", ac: "account" };
const invalid = { kind: "invalid" } as const;
const sessionChanged = { kind: "session-changed" } as const;
const uncertain = { kind: "uncertain" } as const;
const notConfirmed = { kind: "not-confirmed" } as const;
const stockFormHash = /^[a-f0-9]{8}$/;

function mailboxAction(link: Element, base: URL, op: string, method: string) {
  const url = operationURL(attr(link, "href"), base, "/home.php", { ...accountQuery, op, method });
  return url?.searchParams.size === 5 && stockFormHash.test(url.searchParams.get("formhash") ?? "") ? url : null;
}

function mailboxCell(body: string, base: URL, memberId: string) {
  if (nativeIdentity(body, base) !== memberId) return null;
  const doc = documentFrom(body);
  if (descendants(doc, node => hasClass(node, "alert_error") || attr(node, "id") === "messagelogin").length) return null;
  const rows = descendants(doc, node => node.tagName === "table" && hasClass(node, "tfm") && !hiddenInMarkup(node))
    .flatMap(table => descendants(table, node => node.tagName === "tr" && !hiddenInMarkup(node)))
    .filter(row => descendants(row, node => node.tagName === "a" && !hiddenInMarkup(node) &&
      mailboxAction(node, base, "verify", "chgemail") !== null).length === 1);
  if (rows.length !== 1) return null;
  const fields = children(rows[0]!).filter(element);
  const cell = fields[1];
  return fields.length === 3 && cell?.tagName === "td" ? cell : null;
}

function mailboxText(cell: Element) {
  return children(cell).filter(node => node.nodeName === "#text").map(text).join("").trim();
}

export function nativeEmptyMailbox(body: string, base: URL, memberId: string): boolean {
  const cell = mailboxCell(body, base, memberId);
  return cell !== null && mailboxText(cell) === "Not Set" &&
    !descendants(cell, node => (node.tagName === "a" || node.tagName === "span") && !hiddenInMarkup(node)).length;
}

function mailboxRow(body: string, base: URL, memberId: string) {
  const cell = mailboxCell(body, base, memberId);
  if (!cell) return null;
  const maskedEmail = mailboxText(cell);
  if (!/^[^\s@<>]*\*{4}@[^\s@<>]+$/u.test(maskedEmail)) return null;
  const resendLinks = descendants(cell, node => node.tagName === "a" && !hiddenInMarkup(node))
    .map(node => mailboxAction(node, base, "verifyemail", "resend")).filter(url => url !== null);
  const verified = descendants(cell, node => node.tagName === "span" && !hiddenInMarkup(node) && visibleLabel(node) === "(Verified)");
  if (resendLinks.length === 1 && !verified.length) return { maskedEmail, action: resendLinks[0]! };
  if (!resendLinks.length && verified.length === 1) return { maskedEmail, action: null };
  return null;
}

export function nativeVerifiedMailbox(body: string, base: URL, memberId: string): string | null {
  const row = mailboxRow(body, base, memberId);
  return row?.action === null ? row.maskedEmail : null;
}

function activationURL(link: string, base: URL) {
  if (typeof link !== "string" || link.length > 2048 || !/^https:\/\//.test(link) || /[\\\u0000-\u0020\u007f]/u.test(link)) return null;
  const url = operationURL(link, base, "/home.php", { mod: "misc", ac: "emailcheck" });
  return url?.searchParams.size === 3 && /^[a-zA-Z0-9+/]{20,1024}$/.test(url.searchParams.get("hash") ?? "") ? url : null;
}

function mailboxReceipt(response: HostResponse, base: URL, operation: "send"): MailboxVerificationResult;
function mailboxReceipt(response: HostResponse, base: URL, operation: "activate"): MailboxActivationResult;
function mailboxReceipt(response: HostResponse, base: URL, operation: "send" | "activate"): MailboxVerificationResult | MailboxActivationResult {
  if (response.status === 429) return { kind: "rate-limited" } as const;
  if (response.status !== 200 || !/^text\/html(?:;|$)/i.test(response.contentType)) return uncertain;
  const doc = documentFrom(response.body);
  const [box, duplicate] = descendants(doc, node => attr(node, "id") === "messagetext" && !hiddenInMarkup(node));
  if (!box || duplicate) return uncertain;
  const [first, forward] = children(box).filter(element);
  if (first?.tagName !== "p") return uncertain;
  const message = visibleLabel(first);
  const links = forward && hasClass(forward, "alert_btnleft") ? descendants(forward, node => node.tagName === "a" && !hiddenInMarkup(node)) : [];
  const href = links.length === 1 ? attr(links[0]!, "href") : "";
  const next = operationURL(href, base, "/home.php", accountQuery);
  const settings = next?.searchParams.size === 2;
  if (operation === "send") {
    if (settings && hasClass(box, "alert_right") && message === "The email has been sent, it may take a few minutes to receive it")
      return { kind: "mailbox-verification-acknowledged" } as const;
    if (settings && /^Sorry, email sending failed, please wait -?\d+ seconds before trying to resend the verification activation email$/.test(message))
      return { kind: "rate-limited" } as const;
  } else {
    if (settings && hasClass(box, "alert_info") && /^Your email \([^\s()<>]+@[^\s()<>]+\) has been verified and activated successfully$/.test(message))
      return { kind: "mailbox-activation-acknowledged" } as const;
    if (hasClass(box, "alert_info") && operationURL(href, base, "/index.php", {})?.searchParams.size === 0 &&
        message === "Sorry, the email verification link you entered is incorrect. You can re-receive a new email verification link on the profile page.")
      return { kind: "refused" } as const;
  }
  return uncertain;
}

type Request = (url: URL, expected: string, effect: boolean) => Promise<AccountFailure | { kind: "response"; response: HostResponse }>;

export function nativeMailbox(base: URL, session: () => string | null, request: Request) {
  const center = new URL("/home.php?mod=spacecp&ac=account", base);
  const verifications = new WeakMap<MailboxVerificationOffer, { session: string; url: URL }>();
  const activations = new WeakMap<MailboxActivationOffer, { session: string; url: URL }>();

  async function settings(memberId: string, expected: string) {
    const result = await request(center, expected, false);
    if (result.kind !== "response") return result;
    if (result.response.status === 429) return { kind: "rate-limited" } as const;
    if (result.response.status !== 200 || !/^text\/html(?:;|$)/i.test(result.response.contentType)) return { kind: "unavailable" } as const;
    return mailboxRow(result.response.body, base, memberId) ?? invalid;
  }

  return {
    async openNativeMailboxVerification(memberId: string): Promise<MailboxVerificationState | AccountFailure> {
      const expected = session();
      if (!expected || typeof memberId !== "string" || !/^[1-9]\d*$/.test(memberId)) return invalid;
      const state = await settings(memberId, expected);
      if ("kind" in state) return state;
      if (!state.action) return { kind: "mailbox-verified", memberId, maskedEmail: state.maskedEmail };
      const offer: MailboxVerificationOffer = Object.freeze({ kind: "mailbox-verification", memberId, maskedEmail: state.maskedEmail });
      verifications.set(offer, { session: expected, url: state.action });
      return offer;
    },
    async requestNativeMailboxVerification(offer: MailboxVerificationOffer, approved: boolean): Promise<MailboxVerificationResult> {
      if (approved !== true) return notConfirmed;
      const proof = verifications.get(offer);
      if (!proof) return invalid;
      if (session() !== proof.session) return sessionChanged;
      verifications.delete(offer);
      const fresh = await settings(offer.memberId, proof.session);
      if ("kind" in fresh) return fresh;
      if (fresh.action?.href !== proof.url.href || fresh.maskedEmail !== offer.maskedEmail) return invalid;
      const sent = await request(proof.url, proof.session, true);
      return sent.kind === "response" ? mailboxReceipt(sent.response, base, "send") : uncertain;
    },
    prepareNativeMailboxActivation(link: string): MailboxActivationOffer | AccountFailure {
      const expected = session();
      const url = activationURL(link, base);
      if (!expected || !url) return invalid;
      const offer: MailboxActivationOffer = Object.freeze({ kind: "mailbox-activation" });
      activations.set(offer, { session: expected, url });
      return offer;
    },
    async activateNativeMailbox(offer: MailboxActivationOffer, approved: boolean): Promise<MailboxActivationResult> {
      if (approved !== true) return notConfirmed;
      const proof = activations.get(offer);
      if (!proof) return invalid;
      if (session() !== proof.session) return sessionChanged;
      activations.delete(offer);
      const activated = await request(proof.url, proof.session, true);
      return activated.kind === "response" ? mailboxReceipt(activated.response, base, "activate") : uncertain;
    },
  };
}
