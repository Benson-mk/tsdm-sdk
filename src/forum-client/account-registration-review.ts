import { nativeIdentity, operationURL } from "./account-forms.js";
import { attr, children, controlDisabled, descendants, documentFrom, element, hasClass, hiddenInMarkup, visibleLabel } from "./html.js";
import type { AccountFailure, RegistrationResubmissionForm, RegistrationResubmissionOpenResult, RegistrationResubmissionResult } from "./account-client.js";
import type { HostResponse } from "./types.js";

const profileQuery = { mod: "spacecp", ac: "profile" };
const reviewQuery = { mod: "regverify" };
const invalid = { kind: "invalid" } as const;
const uncertain = { kind: "uncertain" } as const;

interface Review {
  action: URL;
  formHash: string;
  remark: string;
  messageLabel: string;
  submitLabel: string;
}

function reviewForm(body: string, page: URL, memberId: string): Review | AccountFailure | { kind: "resubmission-unavailable" } {
  if (nativeIdentity(body, page) !== memberId) return invalid;
  const doc = documentFrom(body);
  const [form, duplicate] = descendants(doc, node => node.tagName === "form" && !hiddenInMarkup(node) &&
    descendants(node, control => ["regmessagenew", "verifysubmit"].includes(attr(control, "name"))).length > 0);
  if (!form) return { kind: "resubmission-unavailable" } as const;
  if (duplicate || attr(form, "method").toLowerCase() !== "post" || attr(form, "enctype")) return invalid;
  const action = operationURL(attr(form, "action"), page, "/member.php", reviewQuery);
  if (!action || action.searchParams.size !== 1) return invalid;
  const controls = descendants(form, node => ["input", "textarea", "button", "select"].includes(node.tagName));
  const [hash, message, submit] = ["formhash", "regmessagenew", "verifysubmit"].map(name =>
    controls.find(node => attr(node, "name") === name));
  if (controls.length !== 3 || !hash || !message || !submit || controls.some(node =>
    controlDisabled(node) || node.attrs.some(({ name }) => ["form", "formaction", "formenctype", "formmethod", "readonly"].includes(name))))
    return invalid;
  const formHash = attr(hash, "value");
  if (hash.tagName !== "input" || attr(hash, "type") !== "hidden" || !/^[a-f0-9]{8}$/.test(formHash) ||
      message.tagName !== "input" || attr(message, "type") !== "text" || attr(message, "value") !== "" || hiddenInMarkup(message) ||
      submit.tagName !== "button" || attr(submit, "type") !== "submit" || attr(submit, "value") !== "true" || hiddenInMarkup(submit))
    return invalid;
  const [table, extraTable] = descendants(form, node => node.tagName === "table" && hasClass(node, "tfm") && !hiddenInMarkup(node));
  if (!table || extraTable) return invalid;
  const rows = descendants(table, node => node.tagName === "tr" && !hiddenInMarkup(node));
  const [remarkRow, messageRow, submitRow] = rows;
  if (rows.length !== 3 || !remarkRow || !messageRow || !submitRow ||
      !descendants(messageRow, node => node === message).length || !descendants(submitRow, node => node === submit).length)
    return invalid;
  const [remarkLabel, remarkCell] = children(remarkRow).filter(element);
  const [messageHeading] = children(messageRow).filter(element);
  const messageLabel = visibleLabel(messageHeading);
  const submitLabel = visibleLabel(submit);
  if (remarkLabel?.tagName !== "th" || !visibleLabel(remarkLabel) || remarkCell?.tagName !== "td" || hiddenInMarkup(remarkCell) ||
      messageHeading?.tagName !== "th" || !messageLabel || !submitLabel) return invalid;
  return { action, formHash, remark: visibleLabel(remarkCell), messageLabel, submitLabel };
}

function receipt(response: HostResponse, page: URL, memberId: string): RegistrationResubmissionResult {
  if (response.status !== 200 || !/^text\/html(?:;|$)/i.test(response.contentType) ||
      nativeIdentity(response.body, page) !== memberId) return uncertain;
  const doc = documentFrom(response.body);
  const [box, duplicate] = descendants(doc, node => attr(node, "id") === "messagetext" && !hiddenInMarkup(node));
  if (!box || duplicate || !hasClass(box, "alert_right")) return uncertain;
  const [message, forward] = children(box).filter(element);
  if (message?.tagName !== "p" || visibleLabel(message) !== "Review request submitted successfully, now returning to personal center" ||
      !forward || !hasClass(forward, "alert_btnleft")) return uncertain;
  const [link, extra] = descendants(forward, node => node.tagName === "a" && !hiddenInMarkup(node));
  const next = link && operationURL(attr(link, "href"), page, "/home.php", profileQuery);
  return !extra && next?.searchParams.size === 2 ? { kind: "registration-resubmission-acknowledged" } : uncertain;
}

type Request = (url: URL, expected: string, body?: URLSearchParams, referer?: string) =>
  Promise<AccountFailure | { kind: "response"; response: HostResponse }>;

export function nativeRegistrationReview(base: URL, session: () => string | null, request: Request) {
  const page = new URL("/home.php?mod=spacecp&ac=profile", base);
  const offers = new WeakMap<RegistrationResubmissionForm, { expected: string; review: Review }>();
  const submitting = new Set<string>();

  async function load(memberId: string, expected: string) {
    const result = await request(page, expected);
    if (result.kind !== "response") return result;
    if (result.response.status === 429) return { kind: "rate-limited" } as const;
    if (result.response.status !== 200 || !/^text\/html(?:;|$)/i.test(result.response.contentType))
      return { kind: "unavailable" } as const;
    return reviewForm(result.response.body, page, memberId);
  }

  return {
    async openNativeRegistrationResubmission(memberId: string): Promise<RegistrationResubmissionOpenResult> {
      const expected = session();
      if (!expected || typeof memberId !== "string" || !/^[1-9]\d*$/.test(memberId)) return invalid;
      const review = await load(memberId, expected);
      if ("kind" in review) return review;
      const { remark, messageLabel, submitLabel } = review;
      const form: RegistrationResubmissionForm = Object.freeze({ kind: "registration-resubmission-form", memberId, remark, messageLabel, submitLabel });
      offers.set(form, { expected, review });
      return form;
    },
    async submitNativeRegistrationResubmission(form: RegistrationResubmissionForm, message: string, confirmed: boolean): Promise<RegistrationResubmissionResult> {
      if (confirmed !== true) return { kind: "not-confirmed" };
      const offer = offers.get(form);
      if (!offer || typeof message !== "string" || /[\u0000\r\n]/.test(message)) return invalid;
      const { expected, review } = offer;
      if (session() !== expected) return { kind: "session-changed" };
      offers.delete(form);
      if (submitting.has(expected)) return invalid;
      submitting.add(expected);
      try {
        const fresh = await load(form.memberId, expected);
        if ("kind" in fresh) return fresh.kind === "resubmission-unavailable" ? invalid : fresh;
        if (fresh.action.href !== review.action.href || fresh.formHash !== review.formHash ||
            fresh.remark !== review.remark || fresh.messageLabel !== review.messageLabel || fresh.submitLabel !== review.submitLabel)
          return invalid;
        const body = new URLSearchParams({ formhash: fresh.formHash, regmessagenew: message, verifysubmit: "true" });
        const result = await request(fresh.action, expected, body, page.href);
        return result.kind === "response" ? receipt(result.response, page, form.memberId) : uncertain;
      } finally {
        submitting.delete(expected);
      }
    },
  };
}
