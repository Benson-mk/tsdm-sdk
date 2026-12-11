import { attr, controlDisabled, descendants, element, hasClass, hiddenInMarkup, text, visibleLabel, type Element, type Node } from "../html.js";
import { safeURL } from "../routes.js";
import {
  byId, changed, direct, exactAction, hiddenPanelFields, invalid, malformed, named, one, onlyKnownControls,
  panelActionRoute, stale, type NativeAdminPanel, type Scope,
} from "./native-panel.js";
import type { NativeAdminAccess, NativeAdminMemberDeletion, NativeAdminMemberDeletionResult } from "./types.js";

const uncertain = { kind: "uncertain", operation: "native-member-delete" } as const;
const unavailable = { kind: "refused", code: "member_deletion_unavailable" } as const;
const validId = (id: string) => typeof id === "string" && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 4294967295;
const has = (node: Element, attribute: string) => node.attrs.some(({ name }) => name === attribute);
const idControls = (form: Element) => descendants(form, node => attr(node, "name") === "uidarray[]");
const clean = { action: "members", operation: "clean" };

function isInput(control: Element | undefined, type: string, value?: string): control is Element {
  return control?.tagName === "input" && attr(control, "type") === type &&
    (value === undefined || attr(control, "value") === value) && !has(control, "checked");
}

function formAction(doc: Node, form: Element, scope: Scope, query: Record<string, string>) {
  if (attr(form, "method") !== "post" || hiddenInMarkup(form) ||
      ["onsubmit", "target", "enctype"].some(attribute => has(form, attribute)) ||
      descendants(doc, node => node.tagName === "base" || has(node, "form")).length) return null;
  return exactAction(attr(form, "action"), scope, query);
}

function selection(doc: Node, scope: Scope, ids: readonly string[]) {
  const form = byId(doc, "cpform");
  if (form?.tagName !== "form" || attr(form, "name") !== "cpform") return malformed;
  const uid = ids.join(",");
  const action = formAction(doc, form, scope, { ...clean, uid, tablename: "" });
  const submission = hiddenPanelFields(form);
  if (!action || !submission) return malformed;
  const { fields, known } = submission;
  const selectAll = named(form, "chkall");
  const deleteAll = named(form, "deleteall");
  const submit = named(form, "deletesubmit");
  if (!isInput(selectAll, "checkbox") || !isInput(deleteAll, "checkbox") || !isInput(submit, "submit") ||
    !attr(submit, "value") || controlDisabled(submit) || hiddenInMarkup(submit)) return malformed;
  for (const control of [selectAll, deleteAll, submit]) known.add(control);
  const selected = new Map<string, { memberId: string; username: string }>();
  const idsInForm = idControls(form);
  if (idsInForm.length !== ids.length) return unavailable;
  for (const control of idsInForm) {
    const memberId = attr(control, "value");
    const parent = control.parentNode;
    const row = parent && element(parent) ? parent.parentNode : undefined;
    if (!isInput(control, "checkbox") || !ids.includes(memberId) || selected.has(memberId) ||
      !row || !element(row) || row.tagName !== "tr") return malformed;
    if (controlDisabled(control) || hiddenInMarkup(control)) return unavailable;
    const cells = direct(row);
    const profile = new URL("/home.php?mod=space&uid=" + memberId, scope.entry);
    const links = cells.slice(1, 4).map(cell => one(direct(cell)));
    if (links.length !== 3 || links.some(link => link?.tagName !== "a" || hiddenInMarkup(link) ||
      safeURL(attr(link, "href"), action.href)?.href !== profile.href) || visibleLabel(links[0]) !== memberId) return malformed;
    const username = visibleLabel(links[2]);
    if (!username || text(links[2]) !== username) return malformed;
    selected.set(memberId, Object.freeze({ memberId, username }));
    known.add(control);
  }
  if (!onlyKnownControls(form, known)) return malformed;
  const body = new URLSearchParams({ ...fields, deletesubmit: attr(submit, "value") });
  for (const id of ids) body.append("uidarray[]", id);
  return { action, body, members: Object.freeze(ids.map(id => selected.get(id)!)) };
}

function noticeBox(doc: Node) {
  const panel = byId(doc, "cpcontainer");
  return panel && one(descendants(panel, node => hasClass(node, "infobox") && !hiddenInMarkup(node)));
}

function confirmation(doc: Node, scope: Scope, ids: readonly string[]) {
  const box = noticeBox(doc);
  const form = box && one(direct(box).filter(node => node.tagName === "form"));
  if (!form) return malformed;
  const action = formAction(doc, form, scope, { ...clean, submit: "yes", confirmed: "yes" });
  const hash = named(form, "formhash");
  const posts = named(form, "includepost");
  const submit = named(form, "confirmed");
  if (!action || !isInput(hash, "hidden") || !/^[a-f0-9]{8}$/i.test(attr(hash, "value")) ||
    !isInput(posts, "checkbox", "1") || !isInput(submit, "submit") || !attr(submit, "value") ||
    [hash, posts, submit].some(controlDisabled) || [posts, submit].some(hiddenInMarkup)) return malformed;
  const ucenter = named(form, "includeuc");
  if (ucenter && (controlDisabled(ucenter) || !(isInput(ucenter, "hidden", "1") ||
    (isInput(ucenter, "checkbox", "1") && !hiddenInMarkup(ucenter))))) return malformed;
  const uidFields = idControls(form);
  const echoed = new Set(uidFields.map(field => attr(field, "value")));
  if (uidFields.length !== ids.length || !ids.every(id => echoed.has(id)) ||
    uidFields.some(field => !isInput(field, "hidden") || controlDisabled(field))) return malformed;
  const known = new Set([hash, posts, submit, ...uidFields, ...(ucenter ? [ucenter] : [])]);
  const title = one(direct(form).filter(node => node.tagName === "h4" && hasClass(node, "normal")));
  if (visibleLabel(title) !== `This operation cannot be undone. Are you sure you want to delete ${ids.length} eligible users?` ||
    !onlyKnownControls(form, known)) return malformed;
  const body = new URLSearchParams({ formhash: attr(hash, "value"), confirmed: attr(submit, "value") });
  for (const id of ids) body.append("uidarray[]", id);
  const inclusion: NativeAdminMemberDeletion["ucenter"] = !ucenter ? "unavailable" :
    attr(ucenter, "type") === "hidden" ? "required" : "optional";
  return { action, body, inclusion };
}

function success(doc: Node, count: number) {
  const box = noticeBox(doc);
  const title = box && one(direct(box).filter(node => node.tagName === "h4" && hasClass(node, "infotitle2")));
  return !byId(doc, "loadingform") && visibleLabel(title) === `${count} eligible users were successfully deleted`;
}

export function createNativeAdminMemberDeletion(panel: NativeAdminPanel) {
  const previews = new WeakMap<NativeAdminMemberDeletion, Scope>();
  async function offer(scope: Scope, ids: readonly string[]) {
    const search = panelActionRoute(scope.dispatch, { action: "members", operation: "search", submit: "yes", uid: ids.join(",") });
    const found = await panel.request(search, scope.session);
    if ("kind" in found) return found;
    const chosen = selection(found.doc, scope, ids);
    if ("kind" in chosen) return chosen;
    const response = await panel.request(chosen.action, scope.session, chosen.body.toString());
    if ("kind" in response) return response;
    const confirmed = confirmation(response.doc, scope, ids);
    if ("kind" in confirmed) return confirmed;
    return { ...confirmed, members: chosen.members };
  }

  async function prepareNativeAdminMemberDeletion(access: NativeAdminAccess, memberIds: readonly string[]) {
    const scope = panel.scopeFor(access);
    if (!scope || scope.dispatch.style !== "x5" || !Array.isArray(memberIds) ||
      memberIds.length < 1 || memberIds.length > 50) return invalid;
    const ids = [...memberIds];
    if (new Set(ids).size !== ids.length || !ids.every(validId)) return invalid;
    if (ids.includes(scope.session.memberId)) return unavailable;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" } as const;
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const prepared = await offer(scope, ids);
      if ("kind" in prepared) return prepared;
      const preview = Object.freeze({ kind: "native-admin-member-deletion" as const, members: prepared.members, ucenter: prepared.inclusion });
      previews.set(preview, scope);
      return preview;
    } finally {
      panel.endWrite();
    }
  }

  async function deleteNativeAdminMembers(preview: NativeAdminMemberDeletion, intent: { readonly includeUCenter: boolean },
    approved: boolean): Promise<NativeAdminMemberDeletionResult> {
    if (approved !== true) return { kind: "not-confirmed" };
    const scope = previews.get(preview);
    const include = intent?.includeUCenter;
    if (!scope || typeof include !== "boolean" ||
      (preview.ucenter === "required" && !include) || (preview.ucenter === "unavailable" && include)) return invalid;
    if (!panel.current(scope.session)) return changed;
    if (!panel.beginWrite()) return { kind: "in-flight" };
    previews.delete(preview);
    try {
      if (!await panel.stillAuthorized(scope)) return panel.current(scope.session) ? stale : changed;
      const ids = preview.members.map(member => member.memberId);
      const fresh = await offer(scope, ids);
      if ("kind" in fresh) return fresh.kind === "session-changed" ? fresh : stale;
      if (fresh.inclusion !== preview.ucenter || fresh.members.some((member, index) => member.username !== preview.members[index]?.username)) return stale;
      if (include) fresh.body.set("includeuc", "1");
      const response = await panel.request(fresh.action, scope.session, fresh.body.toString());
      if ("kind" in response || !success(response.doc, ids.length) || !await panel.stillAuthorized(scope)) return uncertain;
      for (const uid of ids) {
        const url = panelActionRoute(scope.dispatch, { action: "members", operation: "ban", uid });
        const absent = await panel.request(url, scope.session);
        if (!("kind" in absent) || absent.kind !== "refused" || absent.code !== "member") return uncertain;
      }
      return { kind: "native-admin-members-deleted", memberIds: Object.freeze(ids), ucenter: include ? "requested" : "omitted" };
    } finally {
      panel.endWrite();
    }
  }

  return { prepareNativeAdminMemberDeletion, deleteNativeAdminMembers };
}
