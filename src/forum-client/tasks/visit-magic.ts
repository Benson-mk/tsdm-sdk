import { answer } from "../activity-protocol.js";
import { attr, controlDisabled, descendants, element, hiddenInMarkup, label, type Element, type Node } from "../html.js";
import type { NoticeSession } from "../notice-transport.js";
import { query } from "../posts/forms.js";
import { contextualMagicReceipt, magicUseAction, magicWindowParams, readContextualMagicCard } from "./contextual-magic.js";
import { handoff, home, homeRoute, type taskMagicHost } from "./protocol.js";
import type { PreparedVisitMagic, VisitMagicChoice, VisitMagicOption, VisitMagicPreparation, VisitMagicResult } from "./types.js";

const methods = ["visit", "poke", "comment"] as const;
const stockHeadings = ["Visited the following friend spaces", "Greeted the following friends", "Left messages on the following friend spaces"];
const stockNoFriends = "Sorry, this magic item is only effective for your friends";
const invalid = { kind: "invalid-response" } as const;
const xml = /^(?:application|text)\/xml(?:\s*;|$)/i;
const hasAttr = (node: Element, field: string) => node.attrs.some(({ name }) => name === field);

function radioOptions(controls: Element[], name: string) {
  const radios = controls.filter((node) => attr(node, "name") === name && attr(node, "type") === "radio");
  const selected = radios.filter((node) => hasAttr(node, "checked"));
  if (selected.length !== 1) return null;
  const options = radios.map((radio) => Object.freeze({
    value: attr(radio, "value"),
    label: radio.parentNode && element(radio.parentNode) && radio.parentNode.tagName === "label" &&
      attr(radio.parentNode, "for") === attr(radio, "id") ? label(radio.parentNode) : "",
  }));
  if (new Set(options.map(({ value }) => value)).size !== options.length ||
      options.some(({ value, label: caption }) => !value || !caption || /[\u0000-\u001f\u007f]/.test(value))) return null;
  return { options: Object.freeze(options), defaultValue: attr(selected[0]!, "value") };
}

function visitForm(doc: Node, source: string, magicId: string) {
  const [form, ...others] = descendants(doc, (node) => node.tagName === "form" && attr(node, "id") === "magicform");
  if (!form) return "browser" as const;
  const action = homeRoute(attr(form, "action"), source, magicUseAction);
  if (others.length || !action || attr(form, "method").toLowerCase() !== "post" || hiddenInMarkup(form) ||
      attr(form, "onsubmit") !== "ajaxpost('magicform', 'return_magics', 'return_magics', 'onerror');return false;") return "invalid" as const;
  const all = descendants(form, (node) => ["input", "select", "textarea", "button"].includes(node.tagName));
  if (all.some((node) => controlDisabled(node) || ["form", "formaction", "formmethod", "formenctype"].some((field) => hasAttr(node, field)))) return "invalid" as const;
  const inputs = all.filter((node) => node.tagName === "input");
  const [button] = all.filter((node) => node.tagName === "button");
  if (all.length !== inputs.length + 1 || !button || attr(button, "type") !== "submit" ||
      attr(button, "id") !== "usesubmit" || attr(button, "name") !== "usesubmit" || hiddenInMarkup(button)) return "browser" as const;

  const hidden = inputs.filter((node) => attr(node, "type") === "hidden");
  const hash = hidden[0] ? attr(hidden[0], "value") : "";
  const fixed = [["formhash", hash], ["handlekey", "magics"], ["operation", "use"], ["magicid", magicId],
    ["usesubmit", "yes"], ["operation", "use"], ["magicid", magicId]] as const;
  if (!/^[a-f0-9]{8}$/i.test(hash) || hidden.length !== fixed.length ||
      fixed.some(([name, value], i) => attr(hidden[i]!, "name") !== name || attr(hidden[i]!, "value") !== value)) return "invalid" as const;

  const methodOptions = radioOptions(inputs, "visitway");
  const messages = radioOptions(inputs, "visitmsg");
  const icons = radioOptions(inputs, "visitpoke");
  if (!methodOptions || !messages || !icons || methodOptions.options.length !== methods.length ||
      !methods.every((method) => methodOptions.options.some(({ value }) => value === method)) ||
      !icons.options.length || icons.options.some(({ value }) => !/^(?:[1-9]|1[0-3])$/.test(value)) ||
      !messages.options.length || messages.options.some(({ value }) => value.length > 255) ||
      inputs.length !== fixed.length + methodOptions.options.length + messages.options.length + icons.options.length) return "browser" as const;
  return { url: query(action.href, { inajax: "1" }), fixed, methods: methodOptions.options,
    messages: messages.options, defaultMessage: messages.defaultValue, icons: icons.options, defaultIcon: icons.defaultValue };
}

const offered = (options: readonly VisitMagicOption[], value: string) => options.some((option) => option.value === value);

export function visitMagicClient(host: ReturnType<typeof taskMagicHost>) {
  const prepared = new WeakMap<PreparedVisitMagic, {
    owner: NoticeSession;
    wire: Exclude<ReturnType<typeof visitForm>, string>;
  }>();
  let writing = false;

  async function prepareVisitMagic(): Promise<VisitMagicPreparation> {
    const owner = host.session();
    if (!owner) return { kind: "refused", code: "login" };
    const stored = await readContextualMagicCard(host, owner, "visit");
    if (stored.kind !== "inventory") return stored;
    const card = stored.item;
    if (!card?.id || !card.count) return { kind: "refused", code: "visit-not-owned" };
    const homeURL = home(host.origin, { mod: "space", uid: owner.memberId, do: "home" });
    const memberHome = await host.read(homeURL, owner);
    if (memberHome.kind !== "page") return memberHome;
    if (!memberHome.identified || memberHome.page.data) return invalid;
    const [offer, ...others] = descendants(memberHome.page.doc, (node) => attr(node, "id") === "a_magic_visit");
    if (!offer || hiddenInMarkup(offer)) return { kind: "refused", code: "visit-not-offered" };
    if (others.length || offer.tagName !== "a" ||
        !homeRoute(attr(offer, "href"), homeURL, { mod: "magic", mid: "visit" })) return invalid;
    // The named shortcut can acquire stock. The numeric form only opens the owned card.
    const window = home(host.origin, { mod: "magic", action: "mybox", operation: "use", magicid: card.id, ...magicWindowParams });
    const loaded = await host.read(window, owner);
    if (loaded.kind !== "page") return loaded;
    if (loaded.page.data) return invalid;
    const wire = visitForm(loaded.page.doc, window, card.id);
    if (wire === "invalid") return invalid;
    if (wire === "browser") return handoff(homeURL);
    const form: PreparedVisitMagic = Object.freeze({ magicId: card.id, name: card.name, count: card.count, homeURL,
      methods: wire.methods, pokeIcons: wire.icons, messages: wire.messages });
    prepared.set(form, { owner, wire });
    return { kind: "visit-magic-form", form };
  }

  async function confirmVisitMagic(form: PreparedVisitMagic, choice: VisitMagicChoice, approved: boolean): Promise<VisitMagicResult> {
    const preparation = prepared.get(form);
    if (!preparation || writing) return { kind: "invalid-input" };
    if (approved !== true) return { kind: "not-confirmed" };
    const { owner, wire } = preparation;
    if (!host.current(owner)) return { kind: "session-changed" };
    if (!choice || !offered(wire.methods, choice.method)) return { kind: "invalid-input" };
    const { method } = choice;
    const icon = choice.method === "poke" ? choice.icon : wire.defaultIcon;
    const message = choice.method === "comment" ? choice.message : wire.defaultMessage;
    if (!offered(wire.icons, icon) || !offered(wire.messages, message)) return { kind: "invalid-input" };
    writing = true;
    prepared.delete(form);
    try {
      const before = await readContextualMagicCard(host, owner, "visit");
      if (before.kind !== "inventory") return before;
      if (before.item?.id !== form.magicId || before.item.count !== form.count) return { kind: "refused", code: "visit-offer-changed" };
      const body = new URLSearchParams([
        ...wire.fixed.slice(0, 4).map(([key, value]): [string, string] => [key, value]),
        ["visitway", method], ["visitmsg", message], ["visitpoke", icon],
        ...wire.fixed.slice(4).map(([key, value]): [string, string] => [key, value]),
      ]);
      const sent = await host.exchange(wire.url, owner, true, body.toString());
      const decoded = sent.kind === "response" && sent.response.status === 200 && xml.test(sent.response.contentType)
        ? answer(sent.response) : null;
      const after = await readContextualMagicCard(host, owner, "visit");
      const remainingCount = after.kind !== "inventory" ? null : !after.item ? 0
        : after.item.id === form.magicId ? after.item.count : null;
      if (decoded && remainingCount === form.count &&
          (decoded.failure === stockNoFriends || /\berrorhandle_magics\(\s*'Sorry, this magic item is only effective for your friends'/.test(decoded.html))) {
        return { kind: "refused", code: "visit-no-friends" };
      }
      const receipt = decoded && !decoded.failure && contextualMagicReceipt(decoded.doc, wire.url, 50);
      const reportedMethod = receipt ? methods[stockHeadings.indexOf(receipt.heading)] : undefined;
      const recipients = receipt && receipt.heading && (!reportedMethod || reportedMethod === method) &&
        ![...receipt.recipients.values()].some((entry) => entry.memberId === owner.memberId)
        ? [...receipt.recipients.values()] : null;
      if (recipients && remainingCount === form.count - 1) {
        return { kind: "used", magicId: form.magicId, method, remainingCount, recipients };
      }
      return { kind: "uncertain", magicId: form.magicId, method, remainingCount, recipients };
    } finally {
      writing = false;
    }
  }

  return { prepareVisitMagic, confirmVisitMagic };
}
