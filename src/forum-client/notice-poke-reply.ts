import { nativeIdentity, operationURL, unwrap } from "./account-forms.js";
import {
  attr, byId, children, controlDisabled, descendants, documentFrom, element,
  hasClass, hiddenInMarkup, label, safeURL, type Element,
} from "./html.js";
import type {
  NativeNoticePage, NativePokeReplyIntent, NativePokeReplyPreparation, NativePokeReplyResult, PreparedNativePokeReply,
} from "./native-notices.js";
import type { NoticeHost, NoticeSession } from "./notice-transport.js";
import { accountFrom } from "./read-thread.js";
import { nativePokeReceipt } from "./spaces/native-poke-receipt.js";
import type { HostResponse } from "./types.js";

const xhr = Object.freeze({ "X-Requested-With": "XMLHttpRequest" });
const denied = { kind: "not-dispatched" } as const;
const noticeCategory = { mod: "space", do: "notice", view: "interactive", type: "poke" };
const replyRoute = (uid: string) => ({ mod: "spacecp", ac: "poke", op: "reply", uid });

function exactHome(raw: string, base: URL, query: Record<string, string>) {
  const url = operationURL(raw, base, "/home.php", query);
  return url?.searchParams.size === Object.keys(query).length ? url : null;
}

export function isPokeNoticeCategory(url: URL): boolean {
  const scoped = operationURL(url.href, url, "/home.php", noticeCategory);
  return Boolean(scoped && [...scoped.searchParams.keys()].every(key =>
    Object.hasOwn(noticeCategory, key) || key === "page" || key === "isread"));
}

export function pokeNoticeSender(row: Element): string | undefined {
  return /^pokeQuery_([1-9]\d*)$/.exec(attr(row, "id"))?.[1];
}

function exactDeleteId(id: string): boolean {
  // The stock delete handler converts its parameter with PHP intval().
  return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
}

export function pokeReplyOffer(row: Element, base: URL, uid: string): { memberId: string } | undefined {
  if (!exactDeleteId(attr(row, "notice"))) return;
  const cells = children(row).filter(element).filter(cell => cell.tagName === "dd");
  const bodies = cells.filter(cell => hasClass(cell, "ntc_body"));
  const avatars = cells.filter(cell => hasClass(cell, "avt"));
  if (bodies.length !== 1 || avatars.length !== 1) return;
  const authors = descendants(avatars[0]!, node => node.tagName === "a");
  const links = descendants(bodies[0]!, node => node.tagName === "a" && attr(node, "id") === `a_p_r_${uid}`);
  const link = links[0];
  if (authors.length !== 1 || !exactHome(attr(authors[0]!, "href"), base, { mod: "space", uid }) ||
    links.length !== 1 || !link || hiddenInMarkup(link) || controlDisabled(link) ||
    attr(link, "aria-disabled").toLowerCase() === "true" ||
    !exactHome(attr(link, "href"), base, { ...replyRoute(uid), from: "notice" })) return;
  return { memberId: uid };
}

function xmlDocument(response: HostResponse) {
  if (response.status !== 200 || !/^(?:text|application)\/xml\b/i.test(response.contentType)) return;
  const html = unwrap(response.body);
  if (html !== response.body) return { html, doc: documentFrom(html) };
}

function windowForm(response: HostResponse, base: URL, session: NoticeSession, uid: string, icon: string, note: string) {
  if (response.status === 429) return { kind: "rate-limited" } as const;
  if (response.status === 401 || response.status === 403) return { kind: "refused" } as const;
  const parsed = xmlDocument(response);
  const invalid = { kind: "invalid-response" } as const;
  if (!parsed) return invalid;
  const { doc, html } = parsed;
  const viewer = nativeIdentity(html, base);
  if (viewer === "0" || byId(doc, "messagelogin")) return { kind: "refused" } as const;
  if (viewer !== null && viewer !== session.memberId) return { kind: "session-changed" } as const;
  if (viewer === null && (accountFrom(doc, base.href).kind !== "unknown" || /\bdiscuz_uid\s*=/.test(html))) return invalid;
  const forms = descendants(doc, control => control.tagName === "form");
  const [form] = forms;
  if (forms.length !== 1 || !form || attr(form, "id") !== `pokeform_${uid}` ||
      attr(form, "method").toLowerCase() !== "post" || hiddenInMarkup(form) ||
      !["", "application/x-www-form-urlencoded"].includes(attr(form, "enctype").toLowerCase())) return invalid;
  const action = exactHome(attr(form, "action"), base, replyRoute(uid));
  const controls = descendants(form, node => ["input", "button", "select", "textarea"].includes(node.tagName));
  if (!action || descendants(doc, node => attr(node, "form") === attr(form, "id")).length ||
      controls.some(node => node.attrs.some(({ name }) => ["form", "formaction", "formmethod", "formenctype", "formtarget"].includes(name)))) return invalid;
  const current = controls.filter(node => !controlDisabled(node));
  function input(name: string, type: string, tag = "input") {
    const matches = current.filter(node => attr(node, "name") === name);
    const first = matches[0];
    return matches.length === 1 && first?.tagName === tag && attr(first, "type") === type ? first : undefined;
  }
  const key = `a_p_r_${uid}`;
  function hiddenValue(name: string) {
    const control = input(name, "hidden");
    return control ? attr(control, "value") : "";
  }
  const hash = hiddenValue("formhash");
  const referer = safeURL(hiddenValue("referer"), base.href);
  const noteInput = input("note", "text");
  const button = input("pokesubmit_btn", "submit", "button");
  const offered = current.filter(node => attr(node, "name") === "iconid" && attr(node, "value") === icon);
  const [radio] = offered;
  if (!/^[a-f0-9]{8}$/i.test(hash) || !referer || new URL(referer).origin !== base.origin ||
      hiddenValue("from") !== "notice" ||
      hiddenValue("pokesubmit") !== "true" ||
      hiddenValue("handlekey") !== key ||
      !noteInput || hiddenInMarkup(noteInput) || noteInput.attrs.some(a => a.name === "readonly") ||
      !button || hiddenInMarkup(button) || attr(button, "value") !== "true" ||
      offered.length !== 1 || radio?.tagName !== "input" || attr(radio, "type") !== "radio" || hiddenInMarkup(radio)) return invalid;
  action.searchParams.set("inajax", "1");
  action.searchParams.set("infloat", "yes");
  const body = new URLSearchParams({ referer, formhash: hash, handlekey: key, from: "notice", pokesubmit: "true", iconid: icon, note });
  return { kind: "form", action, body: body.toString(), key } as const;
}

function cleanupAcknowledged(response: HostResponse) {
  const parsed = xmlDocument(response);
  if (!parsed || byId(parsed.doc, "messagelogin")) return false;
  // Stock showmessage uses the no-forward dialog for do_success on this route.
  const messages = descendants(parsed.doc, node => node.tagName === "div" && hasClass(node, "alert_error"));
  return messages.length === 1 && /^(?:Operation successful|操作成功)[。.]?$/.test(label(messages[0]));
}

export function noticePokeReply(host: NoticeHost, beginEffect: () => (() => void) | null) {
  type Offer = { memberId: string; used: boolean };
  type Form = Extract<ReturnType<typeof windowForm>, { kind: "form" }>;
  const offers = new WeakMap<NativeNoticePage, { session: NoticeSession; rows: Map<string, Offer> }>();
  const forms = new WeakMap<PreparedNativePokeReply, { form: Form; session: NoticeSession; row: Offer; id: string }>();

  function rememberPage(page: NativeNoticePage, session: NoticeSession) {
    const rows = new Map<string, Offer>();
    for (const { id, pokeReply } of page.entries) {
      if (pokeReply) rows.set(id, { memberId: pokeReply.memberId, used: false });
    }
    if (rows.size) offers.set(page, { session, rows });
  }

  async function prepareNativePokeReply(page: NativeNoticePage, { noticeId, iconId, note }: NativePokeReplyIntent): Promise<NativePokeReplyPreparation> {
    const source = offers.get(page);
    const row = source?.rows.get(noticeId);
    const message = typeof note === "string" ? note.trim() : null;
    if (!source || !row || row.used || !host.current(source.session) ||
      typeof iconId !== "string" || !/^(0|[1-9]\d*)$/.test(iconId) || message === null || [...message].length > 50) return denied;
    const { memberId } = row;
    const key = `a_p_r_${memberId}`;
    const url = new URL("/home.php", host.origin);
    url.search = new URLSearchParams({ ...replyRoute(memberId), from: "notice", inajax: "1", infloat: "yes", handlekey: key }).toString();
    const received = await host.request(url.href, source.session, undefined, undefined, xhr);
    if (received.kind !== "response") return { ...denied, reason: received.kind };
    if (row.used) return denied;
    const form = windowForm(received.response, url, source.session, memberId, iconId, message);
    if (form.kind !== "form") return { ...denied, reason: form.kind };
    const prepared = Object.freeze({ kind: "prepared", noticeId, memberId, iconId, note: message,
      warning: `Send a Poke reply to member ${memberId} and clear any pending greeting from that member. After confirmation, remove notice ${noticeId}, including any refresh under that same ID.` } as const);
    forms.set(prepared, { form, session: source.session, row, id: noticeId });
    return prepared;
  }

  async function submitNativePokeReply(prepared: NativePokeReplyPreparation, { deliberate }: { deliberate: boolean }): Promise<NativePokeReplyResult> {
    const plan = prepared.kind === "prepared" && forms.get(prepared);
    if (deliberate !== true || !plan || plan.row.used || !host.current(plan.session)) return denied;
    const finish = beginEffect();
    if (!finish) return denied;
    forms.delete(prepared as PreparedNativePokeReply);
    plan.row.used = true;
    try {
      const { form, row, session } = plan;
      const reply = await host.request(form.action.href, session, form.body, undefined, xhr);
      if (reply.kind === "session-changed" && "dispatched" in reply) return denied;
      const doc = reply.kind === "response" && xmlDocument(reply.response)?.doc;
      if (!doc || reply.kind !== "response" || !nativePokeReceipt(reply.response, doc, form.action, {
        key: form.key, uid: row.memberId, from: "notice", ignore: false,
      })) return { kind: "uncertain" };
      const path = `/home.php?mod=misc&ac=ajax&op=delnotice&inajax=1&id=${plan.id}`;
      const cleanup = await host.request(new URL(path, host.origin).href, session, undefined, true, xhr);
      return { kind: "confirmed", cleanup: cleanup.kind === "session-changed" && "dispatched" in cleanup
        ? "not-dispatched" : cleanup.kind === "response" && cleanupAcknowledged(cleanup.response) ? "acknowledged" : "uncertain" };
    } finally {
      finish();
    }
  }
  return { rememberPage, prepareNativePokeReply, submitNativePokeReply };
}
