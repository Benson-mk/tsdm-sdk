import { attr, children, controlDisabled, descendants, hiddenInMarkup, text, type Element, type Node } from "../html.js";
import { addQuery, formhash, hidden, panelDestination } from "./protocol.js";
import type { ModeratorQueueAction, ModeratorQueueKind } from "./types.js";

interface Selection {
  kind: ModeratorQueueKind;
  forumId: string;
  id: string;
  decision: ModeratorQueueAction;
  postTableId?: string;
}

const has = (node: Element, name: string) => node.attrs.some((item) => item.name === name);
const suppliedKeys = (url: URL, allowed: readonly string[]) =>
  [...url.searchParams.keys()].every((key) => ["mod", "action", "op", ...allowed].includes(key));

export function offeredQueueDialog(link: Element, source: URL, selected: Selection): URL | null {
  const { kind, forumId, id, decision } = selected;
  if (hiddenInMarkup(link) || !/^\s*showWindow\('mods',\s*this\.href\)\s*;?\s*$/.test(attr(link, "onclick"))) return null;
  const target = panelDestination(attr(link, "href"), source, "moderate", kind);
  if (!target || !suppliedKeys(target, ["fid", "posttableid", "moderate[]", "modact", "filter", "dosubmit"])) return null;
  const args = target.searchParams;
  const table = args.get("posttableid") || "0";
  const expectedTable = selected.postTableId ?? "0";
  if (args.get("moderate[]") !== id || args.get("modact") !== decision || args.get("filter") !== "0" ||
    args.get("dosubmit") !== "1" || (args.get("fid") ?? forumId) !== forumId || table !== expectedTable) return null;
  return addQuery(target, {
    ...(kind !== "members" && { fid: forumId }),
    infloat: "yes", handlekey: "mods", inajax: "1", ajaxtarget: "fwin_content_mods",
  });
}

function offeredFields(form: Element, selected: Selection) {
  const fields = hidden(form, ["formhash", "filter", "modact", "modsubmit", "handlekey", "moderate[]", "posttableid"]);
  if (!fields || !formhash(fields.formhash) || fields.filter !== "0" || fields.modact !== selected.decision ||
    fields.modsubmit !== "1" || fields.handlekey !== "mods" || fields["moderate[]"] !== selected.id ||
    (selected.kind === "replies" ? fields.posttableid !== (selected.postTableId ?? "0") : fields.posttableid !== undefined)) return null;
  const optional = selected.kind === "members"
    ? ["sendemail"]
    : selected.decision === "delete" ? ["banuser", "userdelpost", "crimerecord"] : [];
  const controls = descendants(form, (node) => ["input", "textarea", "button", "select"].includes(node.tagName) &&
    Boolean(attr(node, "name")) && !controlDisabled(node));
  const seen = new Set<string>();
  let button = false;
  for (const control of controls) {
    const name = attr(control, "name");
    const type = attr(control, "type");
    if (["form", "formaction", "formmethod", "formenctype", "formtarget"].some((attribute) => has(control, attribute))) return null;
    if (control.tagName === "button" && type === "submit" && name === "modsubmit" && attr(control, "value") === "true") {
      if (button || hiddenInMarkup(control)) return null;
      button = true;
      continue;
    }
    if (seen.has(name)) return null;
    seen.add(name);
    if (control.tagName === "input" && type === "hidden" && Object.hasOwn(fields, name)) continue;
    if (control.tagName === "textarea" && name === "reason" && !hiddenInMarkup(control) && !text(control).trim()) continue;
    if (control.tagName === "input" && type === "checkbox" && optional.includes(name) && !has(control, "checked")) continue;
    return null;
  }
  return button && seen.has("reason") ? fields : null;
}

export function nativeQueueConfirmation(doc: Node, source: URL, selected: Selection, reason: string) {
  const forms = descendants(doc, (node) => attr(node, "id") === "moderateform");
  const form = forms[0];
  if (forms.length !== 1 || form?.tagName !== "form" || hiddenInMarkup(form) ||
    attr(form, "method").toLowerCase() !== "post" ||
    !["", "application/x-www-form-urlencoded"].includes(attr(form, "enctype").toLowerCase()) ||
    descendants(doc, (node) => attr(node, "form") === "moderateform").length) return null;
  const target = panelDestination(attr(form, "action"), source, "moderate", selected.kind);
  if (!target || !suppliedKeys(target, ["infloat", "fid"]) || target.searchParams.get("infloat") !== "yes" ||
    (target.searchParams.get("fid") ?? selected.forumId) !== selected.forumId) return null;
  const fields = offeredFields(form, selected);
  if (!fields) return null;
  return {
    url: addQuery(target, { ...(selected.kind !== "members" && { fid: selected.forumId }), inajax: "1" }),
    fields: new URLSearchParams({ ...fields, reason }),
  };
}

export function nativeQueueAcknowledged(doc: Node, source: URL, selected: Selection) {
  const scripts = descendants(doc, (node) => node.tagName === "script" &&
    children(node).some((part) => /(?:succeed|error)handle_mods/.test(text(part))));
  const callback = scripts[0];
  if (scripts.length !== 1 || !callback || has(callback, "src") || attr(callback, "type") !== "text/javascript" ||
    attr(callback, "reload") !== "1") return false;
  const code = children(callback).map(text).join("");
  const message = /^\s*if\(typeof succeedhandle_mods=='function'\) \{succeedhandle_mods\('([^'\\]+)', '(?:Moderation processing completed|审核处理完毕)', \{\}\);\}\s*$/.exec(code);
  const destination = message && panelDestination(message[1]!, source, "moderate", selected.kind);
  return Boolean(destination && suppliedKeys(destination, ["fid", "filter"]) &&
    destination.searchParams.get("filter") === "0" &&
    (destination.searchParams.get("fid") ?? "0") === selected.forumId);
}
