import { nativeIdentity, operationURL, token, unwrap } from "./account-forms.js";
import {
  attr,
  byId,
  controlDisabled,
  descendants,
  documentFrom,
  element,
  hasClass,
  hiddenInMarkup,
  label,
  type Element,
  type Node,
} from "./html.js";
import { accountFrom } from "./read-thread.js";
import type { IgnoreForm, PrivacyForm } from "./notice-ignore.js";
import type { NoticeIgnoreTarget } from "./notice-links.js";
import type { NoticeFailure } from "./notice-transport.js";
import type { HostResponse } from "./types.js";

type NativeReply = { kind: "page"; doc: Node } | { kind: NoticeFailure };
const invalid = { kind: "invalid-response" } as const;
const refused = { kind: "refused" } as const;
const has = (node: Element, attribute: string) =>
  node.attrs.some(({ name }) => name === attribute);
const override = (node: Element) =>
  ["form", "formaction", "formmethod", "formenctype", "formtarget"].some((name) =>
    has(node, name),
  );

function reply(
  response: HostResponse,
  base: URL,
  memberId: string,
  requireViewer: boolean,
): NativeReply {
  if (response.status === 429) return { kind: "rate-limited" };
  if (response.status === 401 || response.status === 403) return refused;
  if (response.status !== 200 || !/html|xml/i.test(response.contentType))
    return invalid;
  const html = unwrap(response.body);
  const doc = documentFrom(html);
  const viewer = nativeIdentity(html, base);
  if (viewer === "0" || byId(doc, "messagelogin")) return refused;
  if (viewer !== null && viewer !== memberId) return { kind: "session-changed" };
  if (viewer === null && (
    requireViewer || accountFrom(doc, base.href).kind !== "unknown" || /\bdiscuz_uid\s*=/.test(html)
  )) return invalid;
  const result = byId(doc, "messagetext");
  if (result && hasClass(result, "alert_error")) return refused;
  return { kind: "page", doc };
}

function offeredForm(doc: Node, base: URL, scope: Record<string, string>) {
  const matches = descendants(doc, (node) => node.tagName === "form").flatMap((form) => {
    const action = operationURL(attr(form, "action"), base, "/home.php", scope);
    return action ? [{ form, action }] : [];
  });
  const selected = matches.length === 1 ? matches[0] : undefined;
  if (!selected || attr(selected.form, "method").toLowerCase() !== "post" ||
      hiddenInMarkup(selected.form)) return null;
  const enctype = attr(selected.form, "enctype").toLowerCase();
  if (enctype && enctype !== "application/x-www-form-urlencoded") return null;
  const controls = descendants(selected.form, (node) =>
    ["input", "button", "select", "textarea"].includes(node.tagName) &&
    !controlDisabled(node),
  );
  const formId = attr(selected.form, "id");
  if (controls.some(override) || (formId && descendants(doc,
    (node) => attr(node, "form") === formId,
  ).length)) return null;
  return { ...selected, controls };
}

function controlType(node: Element) {
  return node.tagName === "select" || node.tagName === "textarea"
    ? node.tagName
    : attr(node, "type").toLowerCase() || (node.tagName === "button" ? "submit" : "text");
}

function fieldLabel(node: Element, form: Element) {
  const id = attr(node, "id");
  const parent = node.parentNode;
  return (parent && element(parent) && parent.tagName === "label" ? label(parent) : "") ||
    label(id ? descendants(form, (child) => child.tagName === "label" && attr(child, "for") === id)[0] : undefined);
}

const filterName = /^(?:privacy\[filter_(gid|icon|note)\]|filter_(gid|icon|note))\[([^\[\]]+)\]$/;
const ruleKey = /^([a-zA-Z0-9_-]+)\|(0|[1-9]\d*)$/;
const plainField = /^[a-zA-Z_]\w*$/;

export function nativePrivacyView(
  response: HostResponse,
  base: URL,
  memberId: string,
): { kind: "privacy"; form: PrivacyForm } | { kind: NoticeFailure } {
  const read = reply(response, base, memberId, true);
  if (read.kind !== "page") return read;
  if (!/<\/html\s*>/i.test(response.body) || !/<\/form\s*>/i.test(response.body))
    return invalid;
  const scope = { mod: "spacecp", ac: "privacy", op: "filter" };
  const offered = offeredForm(read.doc, base, scope);
  if (!offered || offered.action.searchParams.size !== Object.keys(scope).length)
    return invalid;
  const rules: PrivacyForm["rules"] = [];
  const checkedFields: PrivacyForm["checkedFields"] = [];
  const fixed = new Map<string, string>();
  const seen = new Set<string>();
  const keys = new Set<string>();
  for (const control of offered.controls) {
    const name = attr(control, "name");
    const value = attr(control, "value");
    const type = controlType(control);
    if ((type === "submit" || type === "hidden") && name === "privacy2submit") {
      if (value !== "true" || (fixed.has(name) && fixed.get(name) !== value)) return invalid;
      fixed.set(name, value);
      continue;
    }
    if (seen.has(name) || fixed.has(name)) return invalid;
    seen.add(name);
    if (type === "hidden" && plainField.test(name) && name !== "privacy2submit") {
      fixed.set(name, value);
      continue;
    }
    const match = filterName.exec(name);
    if (type !== "checkbox" || !match || !value) return invalid;
    const key = match[3]!;
    const category = match[1] ?? match[2];
    const scopedKey = `${category}:${key}`;
    if (keys.has(scopedKey)) return invalid;
    keys.add(scopedKey);
    const rule = category === "note" ? ruleKey.exec(key) : null;
    if (category === "note" && !rule) return invalid;
    if (category === "gid" && !/^(?:0|[1-9]\d*)$/.test(key)) return invalid;
    if (!has(control, "checked")) continue;
    checkedFields.push({ name, value });
    if (rule) rules.push({
      type: rule[1]!, authorId: rule[2]!, label: fieldLabel(control, offered.form) || key,
    });
  }
  if (!token(fixed.get("formhash")) || fixed.get("privacy2submit") !== "true" ||
      !keys.size) return invalid;
  return {
    kind: "privacy",
    form: {
      rules,
      checkedFields,
      submit: {
        url: offered.action.href,
        fields: [...fixed].map(([name, value]) => ({ name, value })),
      },
    },
  };
}

export function nativeIgnoreWindow(
  response: HostResponse,
  base: URL,
  memberId: string,
  target: NoticeIgnoreTarget,
  formhash: string,
): { kind: "native"; form: IgnoreForm } | { kind: NoticeFailure } {
  const read = reply(response, base, memberId, false);
  if (read.kind !== "page") return read;
  const scope = { mod: "spacecp", ac: "common", op: "ignore", type: target.type };
  const offered = offeredForm(read.doc, base, scope);
  if (!offered) return invalid;
  const query = offered.action.searchParams;
  if ([...query.keys()].some((key) => !Object.hasOwn(scope, key) && key !== "id") ||
      (query.has("id") && !/^\d+$/.test(query.get("id")!))) return invalid;
  const fields = new Map<string, string>();
  const authors = new Set<string>();
  let selected = "";
  let submits = 0;
  for (const control of offered.controls) {
    const name = attr(control, "name");
    const value = attr(control, "value");
    const type = controlType(control);
    if (type === "radio" && name === "authorid") {
      if (value !== target.authorId && value !== "0") return invalid;
      authors.add(value);
      if (has(control, "checked")) {
        if (selected) return invalid;
        selected = value;
      }
      continue;
    }
    if (fields.has(name)) return invalid;
    if (type === "submit" && ["feedignoresubmit", "ignoresubmitbtn"].includes(name) && value === "true") {
      submits++;
    } else if (type !== "hidden" || !["formhash", "ignoresubmit", "handlekey", "referer"].includes(name)) {
      return invalid;
    }
    fields.set(name, value);
  }
  if (submits !== 1 || !selected || !authors.has("0") || !authors.has(target.authorId) ||
      !formhash || fields.get("formhash") !== formhash || fields.get("ignoresubmit") !== "true" ||
      fields.get("handlekey") !== "noticeignore") return invalid;
  query.set("inajax", "1");
  return {
    kind: "native",
    form: {
      target,
      scopes: target.authorId === "0" ? ["everybody"] : ["author", "everybody"],
      submit: { url: offered.action.href, fields: [...fields].map(([name, value]) => ({ name, value })) },
    },
  };
}

export function nativeIgnoreReceipt(response: HostResponse, base: URL, memberId: string) {
  const read = reply(response, base, memberId, false);
  if (read.kind === "refused" || read.kind === "rate-limited") return "refused";
  if (read.kind !== "page") return "unknown";
  const message = byId(read.doc, "messagetext");
  return message && hasClass(message, "alert_right") && /^(?:操作成功|操作成功。)$/.test(label(message))
    ? "success"
    : "unknown";
}
