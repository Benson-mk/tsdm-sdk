import { attr, children, controlDisabled, descendants, hasClass, hiddenInMarkup, text, visibleLabel, type Node } from "../html.js";
import {
  changed, direct, editorFields, editorTarget, exactAction, invalid, malformed,
  memberEditorRoute, named, one, onlyKnownControls, resolveMemberEditor, stale, successReceipt, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import { createNativeAdminCreditRewards } from "./native-rewards.js";
import type { AdminCreditType, AdminFailure, AdminMemberLookup, NativeAdminAccess, NativeAdminCredits,
  NativeAdminCreditSet, NativeAdminCreditSetResult } from "./types.js";

const uncertain = { kind: "uncertain", operation: "native-credit-set" } as const;
const receipts = ["User credits edited successfully", "用户积分编辑成功"];
const nativeCreditInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;

interface Editor {
  page: NativeAdminCredits;
  action: URL;
  fields: Record<string, string>;
}

function decodeCreditEditor(doc: Node, scope: Scope, memberId: string): Editor | null {
  const target = editorTarget(doc, scope, memberId, "credit");
  if (!target) return null;
  const { action, form, username } = target;
  const logs = one(descendants(form, (node) => node.tagName === "a" && attr(node, "target") === "_blank" && !!visibleLabel(node) &&
    !!exactAction(attr(node, "href"), scope, { action: "logs", operation: "credit", srch_uid: memberId, frame: "yes" })));
  if (!logs) return null;
  const header = one(descendants(form, (node) => node.tagName === "tr" && hasClass(node, "header") && !hiddenInMarkup(node)));
  const data = header?.parentNode && direct(header.parentNode)[1];
  if (!header || !data || data.tagName !== "tr" || !hasClass(data, "hover") || hiddenInMarkup(data)) return null;
  const captions = direct(header);
  const cells = direct(data);
  if (captions.length !== 10 || cells.length !== 10 || captions.some((cell) => cell.tagName !== "th") || cells.some((cell) => cell.tagName !== "td")) return null;
  const submission = editorFields(form, "creditsubmit");
  if (!submission) return null;
  const { fields, known } = submission;
  const total = named(cells[1]!, "jscredits");
  if (!total || total.tagName !== "input" || !controlDisabled(total) || attr(total, "type") !== "text") return null;
  known.add(total);
  const creditTypes: AdminCreditType[] = [];
  const balances: Record<string, number> = {};
  for (const [index, cell] of cells.slice(2).entries()) {
    const id = String(index + 1);
    const field = one(direct(cell).filter((node) => node.tagName === "input"));
    if (!field || attr(field, "type") !== "text" || hiddenInMarkup(cell)) return null;
    known.add(field);
    const title = visibleLabel(captions[index + 2]);
    const value = attr(field, "value");
    if (controlDisabled(field)) {
      if (attr(field, "name") || value !== "N/A" || title !== `extcredits${id}`) return null;
      continue;
    }
    if (attr(field, "name") !== `extcreditsnew[${id}]` || attr(field, "id") !== attr(field, "name") ||
      field.attrs.some(({ name }) => name === "readonly") || !title || !/^-?(?:0|[1-9]\d*)$/.test(value) || !nativeCreditInteger(Number(value))) return null;
    const unit = children(cell).filter((node) => node !== field).map(text).join("").trim();
    creditTypes.push(Object.freeze({ id, title, unit }));
    balances[id] = Number(value);
  }
  if (!creditTypes.length) return null;
  if (!onlyKnownControls(form, known)) return null;
  const page = Object.freeze({ kind: "native-admin-credits" as const, memberId, username, balances: Object.freeze(balances), creditTypes: Object.freeze(creditTypes) });
  return { page, action, fields };
}

function sameCreditEditor(prior: NativeAdminCredits, current: NativeAdminCredits, expected = prior.balances) {
  return prior.memberId === current.memberId && prior.username === current.username &&
    prior.creditTypes.length === current.creditTypes.length && prior.creditTypes.every(({ id, title, unit }, index) => {
      const credit = current.creditTypes[index];
      return credit?.id === id && credit.title === title && credit.unit === unit && expected[id] === current.balances[id];
    });
}

export function createNativeAdminCreditEditor(panel: NativeAdminPanel) {
  const { request, stillAuthorized, current } = panel;
  const editors = new WeakMap<NativeAdminCredits, { scope: Scope; editor: Editor }>();

  async function editorFrom(scope: Scope, memberId: string) {
    const view = await request(memberEditorRoute(scope.dispatch, "credit", memberId), scope.session);
    if ("kind" in view) return view;
    return decodeCreditEditor(view.doc, scope, memberId) ?? malformed;
  }

  async function readNativeAdminCredits(grant: NativeAdminAccess, target: string | AdminMemberLookup): Promise<NativeAdminCredits | AdminFailure> {
    const scope = panel.scopeFor(grant);
    if (!scope) return invalid;
    const resolved = await resolveMemberEditor(panel, scope, "credit", target);
    if ("kind" in resolved) return resolved;
    const editor = await editorFrom(scope, resolved.memberId);
    if ("kind" in editor) return editor;
    if (resolved.username !== undefined && editor.page.username !== resolved.username) return malformed;
    editors.set(editor.page, { scope, editor });
    return editor.page;
  }

  async function setNativeAdminCredits(page: NativeAdminCredits, intent: NativeAdminCreditSet, approved: boolean): Promise<NativeAdminCreditSetResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const proof = editors.get(page);
    if (!proof || !intent?.balances || typeof intent.balances !== "object" || Array.isArray(intent.balances) ||
      (intent.reason !== undefined && (typeof intent.reason !== "string" || intent.reason.includes("\0"))) ||
      (intent.notify !== undefined && typeof intent.notify !== "boolean")) return invalid;
    const entries = Object.entries(intent.balances);
    if (!entries.length || entries.some(([id, value]) => !Object.hasOwn(page.balances, id) || !nativeCreditInteger(value))) return invalid;
    const values = entries.filter(([id, value]) => page.balances[id] !== value);
    const reason = intent.reason ?? "";
    const notify = intent.notify === true;
    const { scope } = proof;
    if (!current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    editors.delete(page);
    try {
      if (!await stillAuthorized(scope)) return stale;
      const fresh = await editorFrom(scope, page.memberId);
      if ("kind" in fresh || !sameCreditEditor(page, fresh.page) || fresh.action.href !== proof.editor.action.href ||
        fresh.fields.creditsubmit !== proof.editor.fields.creditsubmit) return stale;
      if (!values.length) {
        editors.set(fresh.page, { scope, editor: fresh });
        return { kind: "native-credits-verified", changed: [], page: fresh.page };
      }
      const fields = { ...fresh.fields, ...Object.fromEntries(values.map(([id, value]) => [`extcreditsnew[${id}]`, String(value)])), reason, reasonnotify: notify ? "1" : "0" };
      const result = await request(fresh.action, scope.session, new URLSearchParams(fields).toString());
      if ("kind" in result) return result.kind === "refused" ? result : uncertain;
      if (!successReceipt(result.doc, scope, page.memberId, "credit", receipts) || !await stillAuthorized(scope)) return uncertain;
      const readback = await editorFrom(scope, page.memberId);
      if ("kind" in readback || !sameCreditEditor(page, readback.page, { ...page.balances, ...Object.fromEntries(values) })) return uncertain;
      editors.set(readback.page, { scope, editor: readback });
      return { kind: "native-credits-verified", changed: values.map(([id]) => id), page: readback.page };
    } finally {
      panel.endWrite();
    }
  }

  const rewards = createNativeAdminCreditRewards(panel, {
    isInteger: nativeCreditInteger,
    owns: (scope, member) => editors.get(member)?.scope === scope,
    read: readNativeAdminCredits,
    matches: sameCreditEditor,
  });
  return { readNativeAdminCredits, setNativeAdminCredits, ...rewards };
}
