import { attr, children, controlDisabled, descendants, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import {
  byId, changed, direct, exactAction, hiddenPanelFields, invalid, malformed, memberIdPattern, named, one, onlyKnownControls,
  panelActionRoute, stale, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import { creditPanelControl, readRewardLedger, rewardLedgerMatches } from "./native-reward-ledger.js";
import type { AdminFailure, NativeAdminAccess, NativeAdminCredits, NativeAdminCreditReward, NativeAdminCreditRewardResult } from "./types.js";

const uncertain = { kind: "uncertain", operation: "native-credit-reward" } as const;
const receipts = ["User credit reward/penalty executed successfully", "用户积分奖惩执行成功"];
const enabledInput = (node: Element | undefined, type: string) => node?.tagName === "input" && attr(node, "type") === type &&
  !controlDisabled(node) && !hiddenInMarkup(node) && !node.attrs.some(({ name }) => name === "readonly");
const checked = (node: Element) => node.attrs.some(({ name }) => name === "checked");
interface CreditSource {
  isInteger(value: unknown): value is number;
  owns(scope: Scope, member: NativeAdminCredits): boolean;
  read(grant: NativeAdminAccess, memberId: string): Promise<NativeAdminCredits | AdminFailure>;
  matches(prior: NativeAdminCredits, current: NativeAdminCredits, expected?: Readonly<Record<string, number>>): boolean;
}

function rewardQuery(members: readonly NativeAdminCredits[]) {
  return { action: "members", operation: "reward", uid: members.map(({ memberId }) => memberId).join(","), tablename: "master" };
}

function qualifiesCount(form: Element, count: number) {
  const row = one(descendants(form, (node) => hasClass(node, "drow") && !hiddenInMarkup(node)));
  if (!row) return false;
  const [label, result, ...extra] = direct(row);
  if (!label || !result || extra.length || !hasClass(label, "dcol") || !hasClass(result, "dcol")) return false;
  const [amount, search, ...rest] = direct(result);
  if (rest.length || amount?.tagName !== "strong" || visibleLabel(amount) !== String(count) ||
    search?.tagName !== "a" || attr(search, "href") !== "###" || !hasClass(search, "act")) return false;
  const counter = children(result).filter((node) => node !== search).map(text).join("").replace(/\s+/g, " ").trim();
  return (visibleLabel(label) === "Reward/Punish Members" && counter === `A total of ${count} eligible users were found`) ||
    (visibleLabel(label) === "奖惩会员" && (counter === `共搜索到 ${count} 名符合条件的用户` || counter === `共搜索到${count}名符合条件的用户`));
}

function rewardCurrencies(form: Element, known: Set<Element>, member: NativeAdminCredits) {
  const header = one(descendants(form, (node) => node.tagName === "tr" && hasClass(node, "header") && !hiddenInMarkup(node)));
  if (!header?.parentNode) return false;
  const rows = direct(header.parentNode);
  const start = rows.indexOf(header);
  const addition = rows[start + 1];
  const reset = rows[start + 2];
  if (!addition || !reset || hiddenInMarkup(addition) || hiddenInMarkup(reset)) return false;
  const titles = direct(header);
  const addCells = direct(addition);
  const resetCells = direct(reset);
  if (titles.length !== 9 || addCells.length !== 9 || resetCells.length !== 9 ||
    !["Credit Name", "积分名称"].includes(visibleLabel(titles[0]))) return false;
  for (const [mode, cell] of [[0, addCells[0]!], [1, resetCells[0]!]] as const) {
    const input = named(cell, "updatecredittype");
    if (!input || !enabledInput(input, "radio") || attr(input, "value") !== String(mode) || checked(input) !== (mode === 0)) return false;
    known.add(input);
  }
  for (let id = 1; id <= 8; id++) {
    const addCell = addCells[id]!;
    const add = one(direct(addCell));
    const clear = one(direct(resetCells[id]!));
    const currency = member.creditTypes.find((item) => item.id === String(id));
    const title = visibleLabel(titles[id]);
    if (add?.tagName !== "input" || attr(add, "type") !== "text" || clear?.tagName !== "input" ||
      attr(clear, "type") !== "checkbox" || !controlDisabled(clear) || checked(clear)) return false;
    known.add(add);
    known.add(clear);
    if (currency) {
      const unit = children(addCell).filter((node) => node !== add).map(text).join("").trim();
      if (!enabledInput(add, "text") || attr(add, "name") !== `addextcredits[${id}]` || attr(add, "value") !== "0" ||
        attr(clear, "name") !== `resetextcredits[${id}]` || attr(clear, "value") !== "1" ||
        title !== currency.title || unit !== currency.unit) return false;
    } else if (title !== `extcredits${id}` || !controlDisabled(add) || attr(add, "name") ||
      attr(add, "value") !== "N/A" || attr(clear, "name")) return false;
  }
  return true;
}

function decodeReward(doc: Node, scope: Scope, members: readonly NativeAdminCredits[]) {
  const section = creditPanelControl(doc, "reward");
  const form = section && byId(section, "cpform");
  if (!section || section.tagName !== "div" || hiddenInMarkup(section) || form?.tagName !== "form" ||
    hiddenInMarkup(form) || attr(form, "method") !== "post" || attr(form, "name") !== "cpform" ||
    attr(form, "onsubmit") || attr(form, "target") || attr(form, "enctype") ||
    descendants(doc, (node) => attr(node, "form") === "cpform").length || !qualifiesCount(form, members.length)) return null;
  const action = exactAction(attr(form, "action"), scope, rewardQuery(members));
  const hidden = hiddenPanelFields(form);
  const submit = named(form, "rewardsubmit");
  const notify = named(form, "notifymember");
  const message = byId(form, "messagebody");
  if (!action || !hidden || !submit || !enabledInput(submit, "submit") || !attr(submit, "value") ||
    !notify || !enabledInput(notify, "checkbox") || attr(notify, "value") !== "1" || checked(notify) ||
    !message || !hiddenInMarkup(message)) return null;
  const { fields, known } = hidden;
  known.add(submit);
  known.add(notify);
  for (const node of descendants(message, (item) => ["input", "textarea"].includes(item.tagName))) {
    const name = attr(node, "name");
    if (!["subject", "message", "notifymembers", "posttype", "system", "pertask"].includes(name)) return null;
    known.add(node);
  }
  if (!rewardCurrencies(form, known, members[0]!) || !onlyKnownControls(form, known)) return null;
  return { action, fields: { ...fields, rewardsubmit: attr(submit, "value"), updatecredittype: "0" } };
}

function rewardReceipt(doc: Node) {
  const root = byId(doc, "cpcontainer");
  const box = root && one(descendants(root, (node) => hasClass(node, "infobox") && !hiddenInMarkup(node)));
  if (!box || byId(doc, "loadingform") || descendants(box, (node) => node.tagName === "form" || node.tagName === "a").length) return false;
  const title = one(direct(box).filter((node) => node.tagName === "h4" && hasClass(node, "infotitle2")));
  return receipts.includes(visibleLabel(title));
}

type Ledger = Exclude<Awaited<ReturnType<typeof readRewardLedger>>, AdminFailure>;

export function createNativeAdminCreditRewards(panel: NativeAdminPanel, source: CreditSource) {
  const plans = new WeakMap<NativeAdminCreditReward, { scope: Scope; grant: NativeAdminAccess; ledgers: Ledger[] }>();

  async function preview(scope: Scope, members: readonly NativeAdminCredits[]) {
    const url = panelActionRoute(scope.dispatch, { ...rewardQuery(members), submit: "yes" });
    const view = await panel.request(url, scope.session);
    return "kind" in view ? view : decodeReward(view.doc, scope, members) ?? malformed;
  }

  async function prepareNativeAdminCreditReward(grant: NativeAdminAccess, members: readonly NativeAdminCredits[],
    deltas: Readonly<Record<string, number>>): Promise<NativeAdminCreditReward | AdminFailure> {
    const scope = panel.scopeFor(grant);
    if (!scope || !Array.isArray(members) || !members.length || members.length > 50 ||
      !deltas || typeof deltas !== "object" || Array.isArray(deltas)) return invalid;
    const supplied: NativeAdminCredits[] = [...members];
    if (!supplied.every((member) => source.owns(scope, member) && memberIdPattern.test(member.memberId)) ||
      new Set(supplied.map(({ memberId }) => memberId)).size !== supplied.length) return invalid;
    const amounts = Object.entries(deltas);
    const first = supplied[0]!;
    if (!amounts.length || !supplied.every((member) =>
      JSON.stringify(member.creditTypes) === JSON.stringify(first.creditTypes) &&
      amounts.every(([id, value]) => Object.hasOwn(member.balances, id) && source.isInteger(value) && value !== 0 &&
        source.isInteger(member.balances[id]! + value)))) return invalid;
    if (new Set(first.creditTypes.map(({ title }) => title)).size !== first.creditTypes.length) return invalid;
    const approvedMembers = Object.freeze(supplied.sort((a, b) =>
      a.memberId.length - b.memberId.length || a.memberId.localeCompare(b.memberId)));
    const approvedDeltas = Object.freeze(Object.fromEntries(amounts));
    const offered = await preview(scope, approvedMembers);
    if ("kind" in offered) return offered;
    const ledgers: Ledger[] = [];
    for (const member of approvedMembers) {
      const ledger = await readRewardLedger(panel, scope, member);
      if ("kind" in ledger) return ledger;
      if (ledger.length >= 50) return malformed;
      ledgers.push(ledger);
    }
    const plan = Object.freeze({ kind: "native-admin-credit-reward" as const, members: approvedMembers, deltas: approvedDeltas });
    plans.set(plan, { scope, grant, ledgers });
    return plan;
  }

  async function applyNativeAdminCreditReward(plan: NativeAdminCreditReward, approved: boolean): Promise<NativeAdminCreditRewardResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const review = plans.get(plan);
    if (!review) return invalid;
    const { scope, grant, ledgers } = review;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    plans.delete(plan);
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const form = await preview(scope, plan.members);
      if ("kind" in form) return form.kind === "session-changed" ? form : stale;
      for (const member of plan.members) {
        const fresh = await source.read(grant, member.memberId);
        if (fresh.kind === "session-changed") return fresh;
        if (fresh.kind !== "native-admin-credits" || !source.matches(member, fresh)) return stale;
      }
      for (const [index, member] of plan.members.entries()) {
        const fresh = await readRewardLedger(panel, scope, member);
        if ("kind" in fresh && fresh.kind === "session-changed") return fresh;
        if (JSON.stringify(fresh) !== JSON.stringify(ledgers[index])) return stale;
      }
      const amounts = Object.entries(plan.deltas);
      const body = new URLSearchParams({ ...form.fields, ...Object.fromEntries(amounts.map(([id, value]) => [`addextcredits[${id}]`, String(value)])) });
      const response = await panel.request(form.action, scope.session, body.toString());
      if ("kind" in response || !rewardReceipt(response.doc) || !await panel.stillAuthorized(scope)) return uncertain;
      const members: NativeAdminCredits[] = [];
      for (const member of plan.members) {
        const after = await source.read(grant, member.memberId);
        const expected = { ...member.balances, ...Object.fromEntries(amounts.map(([id, value]) => [id, member.balances[id]! + value])) };
        if (after.kind !== "native-admin-credits" || !source.matches(member, after, expected)) return uncertain;
        members.push(after);
      }
      for (const [index, member] of members.entries()) {
        const after = await readRewardLedger(panel, scope, member);
        if ("kind" in after || !rewardLedgerMatches(ledgers[index]!, after, member, plan.deltas)) return uncertain;
      }
      return { kind: "native-credit-reward-observed", members: Object.freeze(members), deltas: plan.deltas };
    } finally {
      panel.endWrite();
    }
  }

  return { prepareNativeAdminCreditReward, applyNativeAdminCreditReward };
}
