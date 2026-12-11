import { attr, controlDisabled, descendants, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import { byId, direct, exactAction, malformed, named, one, panelActionRoute, type NativeAdminPanel, type Scope } from "./native-panel.js";
import type { AdminCreditType, NativeAdminCredits } from "./types.js";

const captions = ["Username", "Time", "Type", "Credit Change", "After Change", "Detail", "Related ID"];
const query = { action: "logs", operation: "credit" };
const normalized = (value: string) => value.replace(/\s+/g, " ").trim();
const amounts = (cell: Element) => text(cell).split("\u00a0").map(normalized).filter(Boolean).sort();

interface RewardLogRow {
  readonly date: string;
  readonly update: readonly string[];
  readonly after: readonly string[];
}

function isProfile(link: Element | undefined, scope: Scope, memberId: string, detailed = false) {
  const url = link?.tagName === "a" && !hiddenInMarkup(link) && safeURL(attr(link, "href"), scope.entry.href);
  return url && url.origin === scope.entry.origin && url.pathname === "/home.php" && !url.hash &&
    url.searchParams.size === (detailed ? 3 : 2) && url.searchParams.get("mod") === "space" &&
    url.searchParams.get("uid") === memberId && (!detailed || url.searchParams.get("do") === "profile");
}

function filterText(form: Element, name: string, value: string) {
  const input = named(form, name);
  return input?.tagName === "input" && attr(input, "type") === "text" && !controlDisabled(input) &&
    !hiddenInMarkup(input) && attr(input, "value") === value;
}

function filterChoice(form: Element, name: string, expected: string) {
  const select = named(form, name);
  if (select?.tagName !== "select" || controlDisabled(select) || hiddenInMarkup(select) ||
    select.attrs.some(({ name }) => name === "multiple")) return false;
  const options = direct(select);
  const selected = options.filter((option) => option.attrs.some(({ name }) => name === "selected"));
  const item = selected.length ? one(selected) : options[0];
  return item?.tagName === "option" && !controlDisabled(item) && attr(item, "value") === expected;
}

function ledgerCurrencies(form: Element, creditTypes: readonly AdminCreditType[]) {
  const select = named(form, "exttype");
  if (!select) return false;
  const [, ...options] = direct(select);
  return options.length === creditTypes.length && creditTypes.every(({ id, title }) =>
    options.filter((option) => option.tagName === "option" && attr(option, "value") === id &&
      visibleLabel(option) === title && !controlDisabled(option)).length === 1);
}

function uniqueDeltas(updates: string[], currencies: readonly AdminCreditType[]) {
  const ids = new Set<string>();
  for (const token of updates) {
    const candidates = currencies.filter(({ title, unit }) => {
      const ending = normalized(unit);
      return token.startsWith(title) && token.endsWith(ending) &&
        /^[+-][1-9]\d*$/.test(token.slice(title.length, token.length - ending.length).trim());
    });
    const id = candidates.length === 1 ? candidates[0]?.id : undefined;
    if (!id || ids.has(id)) return false;
    ids.add(id);
  }
  return ids.size > 0;
}

export function creditPanelControl(doc: Node, id: string): Element | undefined {
  const navigation = byId(doc, "cpcontainer");
  const control = byId(doc, id);
  if (!navigation || !control || hiddenInMarkup(navigation)) return undefined;
  if (control.parentNode === navigation) return control;
  // Stock X5 closes the navigation container before rendering the form.
  const siblings = navigation.parentNode ? direct(navigation.parentNode) : [];
  const content = siblings[siblings.indexOf(navigation) + 1];
  return content?.tagName === "div" && control.parentNode === content && hasClass(content, "cpcontainer") ? control : undefined;
}

function decodeLedger(doc: Node, scope: Scope, member: NativeAdminCredits) {
  const form = creditPanelControl(doc, "cpform");
  if (form?.tagName !== "form" || hiddenInMarkup(form) || attr(form, "method") !== "post" ||
    !exactAction(attr(form, "action"), scope, query) ||
    !filterText(form, "srch_uid", member.memberId) || !filterText(form, "perpage", "50") ||
    !["srch_username", "srch_starttime", "srch_endtime", "srch_rid"].every((name) => filterText(form, name, "")) ||
    !filterChoice(form, "srch_operation", "RPR") || !ledgerCurrencies(form, member.creditTypes) ||
    !["srch_rtype", "income", "exttype"].every((name) => filterChoice(form, name, ""))) return null;
  const header = one(descendants(form, (node) => node.tagName === "tr" && hasClass(node, "header") && !hiddenInMarkup(node)));
  if (!header || !header.parentNode || JSON.stringify(direct(header).map(visibleLabel)) !== JSON.stringify(captions)) return null;
  const [first, ...remainder] = direct(header.parentNode);
  const footer = remainder.pop();
  if (first !== header || !footer || remainder.length > 50 ||
    !one(descendants(footer, (node) => hasClass(node, "fixsel"))) ||
    descendants(footer, (node) => hasClass(node, "pg") || hasClass(node, "cuspages") || node.tagName === "a").length) return null;
  const records: RewardLogRow[] = [];
  for (const row of remainder) {
    const [identity, when, operation, update, after, detail, related, ...extra] = direct(row);
    if (row.tagName !== "tr" || hiddenInMarkup(row) || extra.length || !identity || !update || !after || !related ||
      visibleLabel(operation) !== "Backend Credit Reward/Penalty" || visibleLabel(detail) !== "Backend credit reward/penalty operation" ||
      descendants(update, () => true).length || descendants(after, () => true).length) return null;
    const memberLink = one(direct(identity));
    const [relatedLink, same, ...rest] = direct(related);
    const date = visibleLabel(when);
    if (!isProfile(memberLink, scope, member.memberId) || visibleLabel(memberLink) !== member.username ||
      rest.length || !isProfile(relatedLink, scope, member.memberId, true) ||
      same?.tagName !== "a" || !exactAction(attr(same, "href"), scope, { ...query, srch_rtype: "member", srch_rid: member.memberId }) ||
      !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date)) return null;
    const changes = amounts(update);
    if (!uniqueDeltas(changes, member.creditTypes)) return null;
    records.push({ date, update: changes, after: amounts(after) });
  }
  return records.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

export async function readRewardLedger(panel: NativeAdminPanel, scope: Scope, member: NativeAdminCredits) {
  const url = panelActionRoute(scope.dispatch, { ...query, srch_uid: member.memberId, frame: "yes", srch_operation: "RPR" });
  const view = await panel.request(url, scope.session);
  return "kind" in view ? view : decodeLedger(view.doc, scope, member) ?? malformed;
}

export function rewardLedgerMatches(baseline: RewardLogRow[], observed: RewardLogRow[],
  member: NativeAdminCredits, deltas: Readonly<Record<string, number>>) {
  if (observed.length !== baseline.length + 1) return false;
  const remaining = observed.slice();
  for (const before of baseline) {
    const index = remaining.findIndex((after) => JSON.stringify(before) === JSON.stringify(after));
    if (index < 0) return false;
    remaining.splice(index, 1);
  }
  const [row] = remaining;
  if (!row) return false;
  const selected = member.creditTypes.filter(({ id }) => Object.hasOwn(deltas, id));
  const update = selected.map(({ id, title, unit }) => {
    const delta = deltas[id]!;
    return normalized(`${title}${delta > 0 ? "+" : ""}${delta}${unit}`);
  }).sort();
  const balances = selected.map(({ id, title, unit }) => normalized(`${title} ${member.balances[id]}${unit}`)).sort();
  return JSON.stringify(row.update) === JSON.stringify(update) && (selected.every(({ id }) => member.balances[id] === 0)
    ? row.after.length === 0 : JSON.stringify(row.after) === JSON.stringify(balances));
}
