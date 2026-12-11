import { attr, children, controlDisabled, descendants, element, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import {
  byId, changed, direct, exactAction, hiddenPanelFields, invalid, malformed, memberIdPattern, named, one,
  onlyKnownControls, panelActionRoute, panelSuccessReceipt, samePanelAction, stale, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import type { AdminFailure, AdminReportDecision, AdminReportScope, NativeAdminAccess, NativeAdminReport, NativeAdminReportEffect, NativeAdminReports } from "./types.js";

const pageSize = 20;
const reportQuery = { action: "report" };
const receipts = ["Processed successfully, now returning to list page", "处理成功，现在返回列表页"];
const captions = {
  detail: ["Report Details", "举报详情"], reporter: ["Reporter", "举报人"], operator: ["Handler", "处理人"],
  processed: ["Processing Time", "处理时间"], url: ["Page URL:", "页面地址："], time: ["Report Time:", "举报时间："],
  reason: ["Report Reason:", "举报理由："], preview: ["Report Preview:", "report_newreport_view"],
  result: ["Processing Result:", "处理结果："], none: ["No Reward/Punishment", "不奖惩"],
};

interface ReportEditor {
  page: NativeAdminReports;
  source: URL;
  action: URL;
  fields: Record<string, string>;
  deleteButton: string;
  resolveButton?: string;
}

function scopeQuery(scope: AdminReportScope): Record<string, string> {
  return scope === "resolved" ? { ...reportQuery, operation: "resolved" } : reportQuery;
}

function panelButton(form: Element, name: string) {
  const button = named(form, name);
  return button?.tagName === "input" && attr(button, "type") === "submit" && attr(button, "value") &&
    !controlDisabled(button) && !hiddenInMarkup(button) ? button : null;
}

function lines(nodes: Node[]) {
  return nodes.map((node) => element(node) && node.tagName === "br" ? "\n" : text(node)).join("")
    .replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").trim();
}

function detail(cell: Element, scope: AdminReportScope) {
  const parts = children(cell);
  const labels = parts.flatMap((node, at) => element(node) && node.tagName === "b" ? [{ at, title: visibleLabel(node) }] : []);
  const [url, time] = labels;
  const reason = labels.at(scope === "pending" ? -1 : -2);
  const after = scope === "resolved" ? labels.at(-1) : undefined;
  if (!url || !time || !reason || !captions.url.includes(url.title) || !captions.time.includes(time.title) ||
    !captions.reason.includes(reason.title) || (scope === "pending" ? labels.length < 3 || labels.length > 4 :
      labels.length !== 4 || !after || !captions.result.includes(after.title))) return null;
  const preview = scope === "pending" && labels.length === 4 ? labels[2] : undefined;
  if (preview && !captions.preview.includes(preview.title)) return null;
  const link = one(parts.slice(url.at + 1, time.at).filter(element).filter((node) => node.tagName === "a"));
  const target = link && attr(link, "href");
  const reportedAt = lines(parts.slice(time.at + 1, (preview ?? reason).at));
  if (!link || !target || visibleLabel(link) !== target || !reportedAt || attr(link, "target") !== "_blank") return null;
  const rawReason = lines(parts.slice(reason.at + 1, after?.at));
  const message = scope === "resolved" ? rawReason.replace(/^:\s*/, "") : rawReason;
  const excerpt = preview ? lines(parts.slice(preview.at + 1, reason.at)) : null;
  const result = after ? lines(parts.slice(after.at + 1)) : null;
  return { target, reportedAt, reason: message, excerpt, result };
}

function creditValue(raw: string) {
  return /^-?(?:0|[1-9]\d*)$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}

function decodeReport(row: Element, status: AdminReportScope, source: URL, known: Set<Element>): NativeAdminReport | null {
  const cells = direct(row);
  if (cells.length !== 4 || cells.some((node) => node.tagName !== "td") || hiddenInMarkup(row)) return null;
  const check = named(cells[0]!, "reportids[]");
  const id = check && attr(check, "value");
  if (!check || check.tagName !== "input" || attr(check, "type") !== "checkbox" || controlDisabled(check) || hiddenInMarkup(check) ||
    !id || !memberIdPattern.test(id)) return null;
  known.add(check);
  const descriptive = detail(cells[1]!, status);
  if (!descriptive) return null;
  const { result, ...common } = descriptive;
  if (status === "resolved") {
    const operator = visibleLabel(cells[2]);
    const processedAt = visibleLabel(cells[3]);
    if (!result || !/^\d{2}-\d{2}-\d{2} \d{2}:\d{2}$/.test(processedAt)) return null;
    const matched = /^(.*?)\s+([+-][1-9]\d*)$/.exec(result);
    const value = captions.none.includes(result) ? 0 : matched && creditValue(matched[2]!.replace(/^\+/, ""));
    if (value === null || (value !== 0 && !matched?.[1])) return null;
    const resolution = Object.freeze({ operator, processedAt, value, creditTitle: value ? matched![1]! : null });
    return Object.freeze({ id, ...common, reporter: null, reward: null, resolution });
  }
  const person = one(direct(cells[2]!).filter((node) => node.tagName === "a"));
  const name = visibleLabel(person);
  const reporterURL = person && safeURL(attr(person, "href"), source.href);
  const memberId = reporterURL?.searchParams.get("uid");
  const hidden = named(cells[2]!, `reportuids[${id}]`);
  if (!name || !memberId || !memberIdPattern.test(memberId) || reporterURL?.origin !== source.origin || reporterURL.pathname !== "/home.php" ||
    reporterURL.hash || reporterURL.searchParams.get("mod") !== "space" || reporterURL.searchParams.size !== 2 || !hidden ||
    hidden.tagName !== "input" || attr(hidden, "type") !== "hidden" || attr(hidden, "value") !== memberId || controlDisabled(hidden)) return null;
  known.add(hidden);
  let reward: NativeAdminReport["reward"] = null;
  const select = named(cells[3]!, `creditsvalue[${id}]`);
  const note = named(cells[3]!, `msg[${id}]`);
  if (select || note) {
    if (!select || select.tagName !== "select" || select.attrs.some(({ name }) => name === "multiple") ||
      !note || note.tagName !== "input" || attr(note, "type") !== "text" || attr(note, "value") ||
      [select, note].some((node) => controlDisabled(node) || hiddenInMarkup(node) || node.attrs.some(({ name }) => name === "readonly"))) return null;
    const title = lines(children(cells[3]!).slice(0, children(cells[3]!).indexOf(select))).replace(/[:：]\s*$/, "").trim();
    const values: number[] = [];
    for (const option of direct(select)) {
      const value = creditValue(attr(option, "value"));
      if (option.tagName !== "option" || controlDisabled(option) || value === null || values.includes(value) || !visibleLabel(option)) return null;
      values.push(value);
    }
    if (!title || !values.length) return null;
    known.add(select);
    known.add(note);
    reward = Object.freeze({ title, values: Object.freeze(values) });
  }
  return Object.freeze({ id, ...common, reporter: Object.freeze({ memberId, name }), reward, resolution: null });
}

function reportPager(form: Element, scope: Scope, status: AdminReportScope, page: number, rowCount: number, known: Set<Element>) {
  const pagers = descendants(form, (node) => hasClass(node, "pg") && !hiddenInMarkup(node));
  const pager = one(pagers);
  if (!pager) return !pagers.length && page === 1 && rowCount <= pageSize ? { total: rowCount, pages: 1, nextURL: null } : null;
  const wrapper = pager.parentNode;
  if (!wrapper || !hasClass(wrapper, "cuspages") || !hasClass(wrapper, "right")) return null;
  const totalNode = one(direct(pager).filter((node) => node.tagName === "em"));
  const numberNode = one(direct(pager).filter((node) => node.tagName === "strong"));
  const totalRaw = visibleLabel(totalNode);
  const total = Number(totalRaw);
  const pages = Math.ceil(total / pageSize);
  if (visibleLabel(numberNode) !== String(page) || !/^[1-9]\d*$/.test(totalRaw) || !Number.isSafeInteger(total) ||
    pages <= 1 || page > pages || rowCount !== Math.min(pageSize, total - (page - 1) * pageSize)) return null;
  let nextURL: string | null = null;
  for (const link of direct(pager).filter((node) => node.tagName === "a")) {
    const route = samePanelAction(attr(link, "href"), scope);
    const raw = route?.params.get("page");
    const targetPage = Number(raw);
    if (!route || !raw || !/^[1-9]\d*$/.test(raw) || targetPage > pages || !visibleLabel(link) ||
      !exactAction(route.url.href, scope, { ...scopeQuery(status), lpp: String(pageSize), page: raw })) return null;
    if (hasClass(link, "nxt")) {
      if (nextURL || targetPage !== page + 1) return null;
      nextURL = route.url.href;
    }
  }
  if ((nextURL !== null) !== (page < pages)) return null;
  for (const input of descendants(pager, (node) => node.tagName === "input" && attr(node, "name") === "custompage" && attr(node, "type") === "text")) known.add(input);
  return { total, pages, nextURL };
}

function decodeReportEditor(doc: Node, scope: Scope, status: AdminReportScope, source: URL, requestedPage: number): ReportEditor | null {
  const root = byId(doc, "cpcontainer");
  const tabs = root && one(descendants(root, (node) => node.tagName === "ul" && hasClass(node, "tab1") && !hiddenInMarkup(node)));
  const active = tabs && one(direct(tabs).filter((node) => node.tagName === "li" && hasClass(node, "current")));
  const activeLink = active && one(direct(active).filter((node) => node.tagName === "a"));
  const form = byId(doc, "cpform");
  const formContainer = form?.parentNode;
  if (!root || hiddenInMarkup(root) || !formContainer || !hasClass(formContainer, "cpcontainer") || !activeLink || !visibleLabel(activeLink) || !exactAction(attr(activeLink, "href"), scope, scopeQuery(status)) || !form ||
    form.tagName !== "form" || attr(form, "method") !== "post" || hiddenInMarkup(form) || attr(form, "onsubmit") || attr(form, "target") ||
    attr(form, "enctype") || descendants(doc, (node) => attr(node, "form") === "cpform").length) return null;
  const action = exactAction(attr(form, "action"), scope, { ...reportQuery, operation: status === "pending" ? "newreport" : "resolved" });
  const submission = hiddenPanelFields(form);
  const del = panelButton(form, "delsubmit");
  const resolve = status === "pending" ? panelButton(form, "resolvesubmit") : null;
  const all = named(form, "chkall");
  if (!action || !submission || !del || (status === "pending" && !resolve) || !all || all.tagName !== "input" || attr(all, "type") !== "checkbox") return null;
  const { fields, known } = submission;
  known.add(del);
  known.add(all);
  if (resolve) known.add(resolve);
  const table = one(descendants(form, (node) => node.tagName === "table" && hasClass(node, "tb") && hasClass(node, "tb2") && !hiddenInMarkup(node)));
  const header = table && one(descendants(table, (node) => node.tagName === "tr" && hasClass(node, "header")));
  const columns = header ? direct(header) : [];
  if (!header || !header.parentNode || columns.length !== 4 || columns.some((node) => node.tagName !== "th") ||
    !captions.detail.includes(visibleLabel(columns[1])) || !(status === "pending" ? captions.reporter : captions.operator).includes(visibleLabel(columns[2])) ||
    (status === "resolved" && !captions.processed.includes(visibleLabel(columns[3])))) return null;
  const reports: NativeAdminReport[] = [];
  const ids = new Set<string>();
  for (const row of direct(header.parentNode).filter((node) => node.tagName === "tr" && hasClass(node, "hover"))) {
    const report = decodeReport(row, status, source, known);
    if (!report || ids.has(report.id)) return null;
    ids.add(report.id);
    reports.push(report);
  }
  const pagination = reportPager(form, scope, status, requestedPage, reports.length, known);
  if (!pagination || !onlyKnownControls(form, known)) return null;
  const page = Object.freeze({ kind: "native-admin-reports" as const, scope: status, page: requestedPage, ...pagination, reports: Object.freeze(reports) });
  return { page, source, action, fields, deleteButton: attr(del, "value"), ...(resolve && { resolveButton: attr(resolve, "value") }) };
}

interface Selection {
  row: NativeAdminReport;
  credit: number;
  message: string;
}

type ReportMutation =
  | { operation: "resolve"; decisions: readonly AdminReportDecision[] }
  | { operation: "delete"; ids: readonly string[] };

function selectedReports(page: NativeAdminReports, mutation: ReportMutation): readonly Selection[] | null {
  const resolving = mutation.operation === "resolve";
  const input = resolving ? mutation.decisions : mutation.ids;
  if (!Array.isArray(input) || !input.length || (resolving && page.scope !== "pending")) return null;
  const choices: readonly AdminReportDecision[] = resolving ? mutation.decisions : mutation.ids.map((reportId) => ({ reportId }));
  const picked: Selection[] = [];
  const ids = new Set<string>();
  for (const decision of choices) {
    const id = decision?.reportId;
    if (typeof id !== "string" || ids.has(id)) return null;
    const row = page.reports.find((report) => report.id === id);
    if (!row) return null;
    const credit = decision.reward ?? 0;
    const message = decision.message ?? "";
    if (resolving && (!row.reporter || typeof message !== "string" || message.includes("\0") ||
      (row.reward ? !row.reward.values.includes(credit) : credit !== 0 || message))) return null;
    ids.add(id);
    picked.push({ row, credit, message });
  }
  return picked;
}

export function createNativeAdminReports(panel: NativeAdminPanel): {
  readNativeAdminReports(grant: NativeAdminAccess, status: AdminReportScope): Promise<NativeAdminReports | AdminFailure>;
  openNextNativeAdminReports(page: NativeAdminReports): Promise<NativeAdminReports | AdminFailure>;
  resolveNativeAdminReports(page: NativeAdminReports, decisions: readonly AdminReportDecision[], approved: boolean): Promise<NativeAdminReportEffect>;
  deleteNativeAdminReports(page: NativeAdminReports, ids: readonly string[], approved: boolean): Promise<NativeAdminReportEffect>;
} {
  const pages = new WeakMap<NativeAdminReports, { scope: Scope; editor: ReportEditor }>();

  async function getEditor(scope: Scope, status: AdminReportScope, source = panelActionRoute(scope.dispatch, scopeQuery(status)), page = 1) {
    const reply = await panel.request(source, scope.session);
    return "kind" in reply ? reply : decodeReportEditor(reply.doc, scope, status, source, page) ?? malformed;
  }

  async function readNativeAdminReports(grant: NativeAdminAccess, status: AdminReportScope): Promise<NativeAdminReports | AdminFailure> {
    const scope = panel.scopeFor(grant);
    if (!scope || (status !== "pending" && status !== "resolved")) return invalid;
    const editor = await getEditor(scope, status);
    if ("kind" in editor) return editor;
    pages.set(editor.page, { scope, editor });
    return editor.page;
  }

  async function openNextNativeAdminReports(page: NativeAdminReports): Promise<NativeAdminReports | AdminFailure> {
    const proof = pages.get(page);
    if (!proof || !page.nextURL) return invalid;
    const editor = await getEditor(proof.scope, page.scope, new URL(page.nextURL), page.page + 1);
    if ("kind" in editor) return editor;
    pages.set(editor.page, { scope: proof.scope, editor });
    return editor.page;
  }

  async function scan(scope: Scope, status: AdminReportScope, targetIds: ReadonlySet<string>, countToFind: number) {
    let next: URL | undefined;
    let total: number | undefined;
    const found = new Map<string, NativeAdminReport>();
    const seen = new Set<string>();
    for (let index = 1; ; index++) {
      const reply = await getEditor(scope, status, next, index);
      if ("kind" in reply) return null;
      const { page } = reply;
      if (total !== undefined && total !== page.total) return null;
      total = page.total;
      for (const row of page.reports) {
        if (seen.has(row.id)) return null;
        seen.add(row.id);
        if (targetIds.has(row.id)) found.set(row.id, row);
      }
      if (found.size >= countToFind) return found;
      if (!page.nextURL) return seen.size === total ? found : null;
      next = new URL(page.nextURL);
    }
  }

  async function mutate(page: NativeAdminReports, mutation: ReportMutation, approved: boolean): Promise<NativeAdminReportEffect> {
    if (approved !== true) return { kind: "not-confirmed" };
    const proof = pages.get(page);
    const selected = proof && selectedReports(page, mutation);
    if (!proof || !selected) return invalid;
    const { scope } = proof;
    const { operation } = mutation;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    pages.delete(page);
    const uncertain = { kind: "uncertain", operation: `native-report-${operation}` } as const;
    try {
      if (!await panel.stillAuthorized(scope)) return stale;
      const fresh = await getEditor(scope, page.scope, proof.editor.source, page.page);
      if ("kind" in fresh || fresh.action.href !== proof.editor.action.href || fresh.resolveButton !== proof.editor.resolveButton || fresh.deleteButton !== proof.editor.deleteButton ||
        selected.some(({ row }) => JSON.stringify(row) !== JSON.stringify(fresh.page.reports.find(({ id }) => id === row.id)))) return stale;
      const fields = new URLSearchParams(fresh.fields);
      fields.set(operation === "resolve" ? "resolvesubmit" : "delsubmit", operation === "resolve" ? fresh.resolveButton! : fresh.deleteButton);
      for (const { row, credit, message } of selected) {
        fields.append("reportids[]", row.id);
        if (operation === "resolve") {
          fields.set(`reportuids[${row.id}]`, row.reporter!.memberId);
          if (row.reward) {
            fields.set(`creditsvalue[${row.id}]`, String(credit));
            fields.set(`msg[${row.id}]`, message);
          }
        }
      }
      const post = await panel.request(fresh.action, scope.session, fields.toString());
      if ("kind" in post) return post.kind === "refused" ? post : uncertain;
      const receipt = operation === "resolve" ? panelSuccessReceipt(post.doc, scope, reportQuery, receipts) :
        decodeReportEditor(post.doc, scope, page.scope, fresh.action, 1);
      if (!receipt || !await panel.stillAuthorized(scope)) return uncertain;
      const ids = new Set(selected.map(({ row }) => row.id));
      if (operation === "resolve") {
        const observed = await scan(scope, "resolved", ids, ids.size);
        if (!observed || selected.some(({ row, credit }) => {
          const after = observed.get(row.id);
          return !after || after.target !== row.target || after.reason !== row.reason || after.reportedAt !== row.reportedAt ||
            after.resolution?.operator !== scope.username || after.resolution.value !== credit ||
            after.resolution.creditTitle !== (credit ? row.reward?.title : null);
        })) return uncertain;
      } else {
        const pending = await scan(scope, "pending", ids, 1);
        if (!pending || pending.size) return uncertain;
        const resolved = await scan(scope, "resolved", ids, 1);
        if (!resolved || resolved.size) return uncertain;
      }
      return { kind: "native-reports-observed", operation, reportIds: [...ids] };
    } finally {
      panel.endWrite();
    }
  }

  return {
    readNativeAdminReports, openNextNativeAdminReports,
    resolveNativeAdminReports: (page, decisions, approved) => mutate(page, { operation: "resolve", decisions }, approved),
    deleteNativeAdminReports: (page, ids, approved) => mutate(page, { operation: "delete", ids }, approved),
  };
}
