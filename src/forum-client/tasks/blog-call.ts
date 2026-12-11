import { answer, id } from "../activity-protocol.js";
import {
  attr,
  byId,
  children,
  controlDisabled,
  descendants,
  element,
  type Node,
} from "../html.js";
import type { NoticeSession } from "../notice-transport.js";
import { query } from "../posts/forms.js";
import { accountFrom } from "../read-thread.js";
import { nativePage } from "../spaces/native.js";
import { spaceRoute } from "../spaces/routes.js";
import { contextualMagicReceipt, magicUseAction, magicWindowParams, readContextualMagicCard } from "./contextual-magic.js";
import { handoff, home, homeRoute, type taskMagicHost } from "./protocol.js";
import type {
  BlogCallPreparation,
  BlogCallRecipient,
  BlogCallResult,
  PreparedBlogCall,
} from "./types.js";

function offeredForm(
  doc: Node,
  source: string,
  blogId: string,
  magicId: string,
) {
  const [form, ...others] = descendants(
    doc,
    (node) => node.tagName === "form" && attr(node, "id") === "magicform",
  );
  if (!form) return "browser" as const;
  const action = homeRoute(attr(form, "action"), source, magicUseAction);
  if (
    others.length ||
    !action ||
    attr(form, "method").toLowerCase() !== "post" ||
    attr(form, "onsubmit") !==
      "ajaxpost('magicform', 'return_magics', 'return_magics', 'onerror');return false;"
  )
    return "invalid" as const;
  const entry = byId(form, "friendinput");
  const friends = byId(form, "friendscall");
  const submit = byId(form, "usesubmit");
  if (
    !entry ||
    entry.tagName !== "input" ||
    attr(entry, "type") !== "text" ||
    attr(entry, "name") ||
    controlDisabled(entry) ||
    !friends ||
    friends.tagName !== "div" ||
    children(friends).some(element) ||
    !submit ||
    submit.tagName !== "button" ||
    attr(submit, "type") !== "submit" ||
    attr(submit, "name") !== "usesubmit" ||
    controlDisabled(submit)
  )
    return "browser" as const;
  const controls = descendants(
    form,
    (node) =>
      ["input", "select", "textarea", "button"].includes(node.tagName) &&
      node !== submit &&
      node !== entry &&
      Boolean(attr(node, "name")),
  );
  if (
    controls.some(
      (node) =>
        node.tagName !== "input" ||
        attr(node, "type") !== "hidden" ||
        attr(node, "form") ||
        controlDisabled(node),
    )
  )
    return "invalid" as const;
  const pairs = controls.map<[string, string]>((node) => [
    attr(node, "name"),
    attr(node, "value"),
  ]);
  // The uncorrected template emits literal PHP concatenation tokens in its first target pair.
  // The effective target is always the last, canonical pair served by the form.
  const hash = pairs[0]?.[1] ?? "";
  const known = [
    ["formhash", hash],
    ["handlekey", "magics"],
    ["operation", "use"],
    ["magicid", magicId],
    ["id", `'.${blogId}.'`],
    ["idtype", "'.blogid.'"],
    ["usesubmit", "yes"],
    ["operation", "use"],
    ["magicid", magicId],
    ["idtype", "blogid"],
    ["id", blogId],
  ];
  if (
    !/^[a-f0-9]{8}$/i.test(hash) ||
    pairs.length !== known.length ||
    pairs.some(([name, value], i) => {
      const [expectedName, expectedValue] = known[i]!;
      return (
        name !== expectedName ||
        (value !== expectedValue &&
          !(i === 4 && value === blogId) &&
          !(i === 5 && value === "blogid"))
      );
    })
  )
    return "invalid" as const;
  return {
    url: query(action.href, { inajax: "1" }),
    beforeRecipients: pairs.slice(0, 6),
    afterRecipients: pairs.slice(6),
  };
}

function receiptRecipients(doc: Node, source: string, expected: readonly string[]): BlogCallRecipient[] | null {
  const receipt = contextualMagicReceipt(doc, source, expected.length);
  if (!receipt || [...receipt.recipients.keys()].some((username) => !expected.includes(username))) return null;
  return expected.flatMap((username) => {
    const recipient = receipt.recipients.get(username);
    return recipient ? [recipient] : [];
  });
}

function recipientNames(usernames: readonly string[]): string[] | null {
  if (
    !Array.isArray(usernames) ||
    usernames.length === 0 ||
    usernames.length > 10
  )
    return null;
  const names = [...usernames];
  if (
    new Set(names).size !== names.length ||
    names.some(
      (name) =>
        typeof name !== "string" ||
        !name ||
        name !== name.trim() ||
        name.length > 64 ||
        /[\u0000-\u001f\u007f]/.test(name),
    )
  )
    return null;
  return names;
}

export function blogCallClient(host: ReturnType<typeof taskMagicHost>) {
  const prepared = new WeakMap<
    PreparedBlogCall,
    {
      owner: NoticeSession;
      wire: Exclude<ReturnType<typeof offeredForm>, string>;
    }
  >();

  async function prepareBlogCall(blogId: string): Promise<BlogCallPreparation> {
    if (typeof blogId !== "string" || !id(blogId))
      return { kind: "invalid-input" };
    const owner = host.session();
    if (!owner) return { kind: "refused", code: "login" };
    const blogURL = home(host.origin, {
      mod: "space",
      uid: owner.memberId,
      do: "blog",
      id: blogId,
    });
    const article = await host.read(blogURL, owner);
    if (article.kind !== "page") return article;
    const route = spaceRoute(blogURL, host.origin);
    const articlePage =
      article.identified &&
      !article.page.data &&
      route &&
      nativePage(
        article.page.doc,
        route,
        accountFrom(article.page.doc, blogURL),
        article.page.html,
        true,
      );
    const selected = articlePage && articlePage.entries[0];
    if (
      !selected ||
      selected.id !== blogId ||
      selected.author?.id !== owner.memberId
    )
      return { kind: "invalid-response" };
    const menu = byId(article.page.doc, "usemagic_menu");
    const link = menu && byId(menu, "a_magic_call");
    if (!link) return { kind: "refused", code: "call-not-offered" };
    const action =
      link.tagName === "a" &&
      homeRoute(attr(link, "href"), blogURL, {
        mod: "magic",
        mid: "call",
        idtype: "blogid",
        id: blogId,
      });
    if (!action) return { kind: "invalid-response" };
    const stored = await readContextualMagicCard(host, owner, "call");
    if (stored.kind !== "inventory") return stored;
    const card = stored.item;
    if (!card?.id || !card.count)
      return { kind: "refused", code: "call-not-owned" };
    const window = query(action.href, magicWindowParams);
    const loaded = await host.read(window, owner);
    if (loaded.kind !== "page") return loaded;
    if (loaded.page.data) return { kind: "invalid-response" };
    const wire = offeredForm(loaded.page.doc, window, blogId, card.id);
    if (wire === "invalid") return { kind: "invalid-response" };
    if (wire === "browser") return handoff(blogURL);
    const form = Object.freeze({
      blogId,
      blogURL,
      magicId: card.id,
      name: card.name,
      count: card.count,
    });
    prepared.set(form, { owner, wire });
    return { kind: "blog-call-form", form };
  }

  async function confirmBlogCall(
    form: PreparedBlogCall,
    usernames: readonly string[],
    approved: boolean,
  ): Promise<BlogCallResult> {
    const offer = prepared.get(form);
    if (!offer) return { kind: "invalid-input" };
    if (approved !== true) return { kind: "not-confirmed" };
    if (!host.current(offer.owner)) return { kind: "session-changed" };
    const names = recipientNames(usernames);
    if (!names) return { kind: "invalid-input" };
    const { wire, owner } = offer;
    const body = new URLSearchParams([
      ...wire.beforeRecipients,
      ...names.map<[string, string]>((name) => ["fusername[]", name]),
      ...wire.afterRecipients,
    ]);
    prepared.delete(form);
    const sent = await host.exchange(wire.url, owner, true, body.toString());
    const decoded =
      sent.kind === "response" &&
      sent.response.status === 200 &&
      answer(sent.response);
    const recipients =
      decoded && !decoded.data && !decoded.failure
        ? receiptRecipients(decoded.doc, wire.url, names)
        : null;
    const after = await readContextualMagicCard(host, owner, "call");
    const remainingCount =
      after.kind !== "inventory"
        ? null
        : !after.item
          ? 0
          : after.item.id === form.magicId
            ? after.item.count
            : null;
    const kind =
      recipients && remainingCount === form.count - 1
        ? recipients.length === names.length
          ? "used"
          : "partially-used"
        : "uncertain";
    return {
      kind,
      blogId: form.blogId,
      magicId: form.magicId,
      recipients,
      remainingCount,
    };
  }

  return { prepareBlogCall, confirmBlogCall };
}
