import {
  attr,
  children,
  controlDisabled,
  descendants,
  element,
  hasClass,
  hiddenInMarkup,
  label,
  text,
  type Element,
  type Node,
} from "../html.js";
import {
  postChrome,
  qualifiedSpecialEditor,
} from "../posts/native-special-edit.js";
import type { BountyEditFields, BountyEditTarget } from "./types.js";

// Successful stock controls outside this amount-only edit need their own qualification.
const fields = new Set([
  "formhash",
  "posttime",
  "delattachop",
  "wysiwyg",
  "fid",
  "tid",
  "pid",
  "page",
  "special",
  "subject",
  "message",
  "editsubmit",
  "save",
  "typeid",
  "tags",
  "rewardprice",
  "hiddenreplies",
  "ordertype",
  "allownoticeauthor",
  "usesig",
  "htmlon",
  "parseurloff",
  "smileyoff",
  "bbcodeoff",
  "imgcontent",
]);
const attrPresent = (node: Element, name: string) =>
  node.attrs.some((attribute) => attribute.name === name);
const words = (nodes: Node[]) =>
  nodes.map(text).join("").replace(/\s+/g, " ").trim();
const amount = (value: string | undefined) => {
  if (!value || !/^-?(?:0|[1-9]\d*)$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

export function bountyBadge(post: Element) {
  const badges = descendants(
    post,
    (node) => hasClass(node, "rwd") && postChrome(node, post),
  ).flatMap((node) =>
    children(node).filter(
      (child): child is Element =>
        element(child) && (hasClass(child, "rusld") || hasClass(child, "rsld")),
    ),
  );
  const badge = badges[0];
  if (badges.length !== 1 || !badge || hiddenInMarkup(badge)) return null;
  const parts = children(badge);
  const cites = parts.filter(
    (node) => element(node) && node.tagName === "cite",
  );
  const ends = parts.filter((node) => element(node) && node.tagName === "em");
  const price = cites.length === 1 && amount(label(cites[0]));
  if (!price || price < 0 || ends.length !== 1) return null;
  const denomination = parts.slice(
    parts.indexOf(cites[0]!) + 1,
    parts.indexOf(ends[0]!),
  );
  if (denomination.some(element)) return null;
  const title = words(denomination);
  if (!title || hasClass(badge, "rusld") === hasClass(badge, "rsld"))
    return null;
  return { price: hasClass(badge, "rsld") ? -price : price, title };
}

function advertisedTerms(form: Element, current: number) {
  // Read the numeric constants from the stock preview. The script is never executed.
  const scripts = descendants(form, (node) => node.tagName === "script")
    .map((node) =>
      children(node)
        .map((part) => ("value" in part ? part.value : ""))
        .join(""),
    )
    .filter((source) =>
      /^\s*function\s+getrealprice\s*\(price\)\s*\{/.test(source),
    );
  if (scripts.length !== 1) return null;
  const script = scripts[0]!;
  const taxTerms = [
    ...script.matchAll(
      /\bn\s*=\s*Math\.ceil\(parseInt\(price\)\s*\+\s*price\s*\*\s*(\d+(?:\.\d+)?)\)\s*;/g,
    ),
  ];
  const guard = [
    ...script.matchAll(
      /\bprice\s*<\s*(\d+)\s*\|\|\s*\(\s*(\d+)\s*>\s*0\s*&&\s*price\s*>\s*(\d+)\s*\)/g,
    ),
  ];
  const floor = [...script.matchAll(/\bif\s*\(\s*price\s*<\s*(-?\d+)\s*\)/g)];
  if (
    taxTerms.length !== 1 ||
    guard.length !== 1 ||
    floor.length !== 1 ||
    amount(floor[0]?.[1]) !== current
  )
    return null;
  const min = amount(guard[0]?.[1]);
  const max = amount(guard[0]?.[2]);
  const tax = Number(taxTerms[0]?.[1]);
  if (
    min === null ||
    max === null ||
    (max !== 0 && max < min) ||
    max !== amount(guard[0]?.[3]) ||
    !Number.isFinite(tax)
  )
    return null;
  // Recognize the stock pre-submit rule without running JavaScript from the page.
  const blankValidator = [
    "EXTRAFUNC['validator']['special'] = 'validateextra';",
    "function validateextra() {",
    "if($('postform').rewardprice && $('postform').rewardprice.value == '') {",
    "showDialog('Sorry, please enter reward price', 'alert', '', function () { $('postform').rewardprice.focus() });",
    "return false;",
    "}",
    "return true;",
    "}",
  ].join("\n");
  const lines = script.trim().split(/\r?\n/).map((line) => line.trim());
  const rejectsBlankPrice =
    attr(form, "onsubmit").trim() === "return validate(this)" &&
    lines.join("\n").endsWith(`\n${blankValidator}`);
  return { min, max, tax, rejectsBlankPrice };
}

function openCurrency(
  box: Element,
  control: Element,
  title: string,
  min: number,
  max: number,
) {
  const labels = children(box).filter(
    (node) =>
      element(node) &&
      node.tagName === "label" &&
      attr(node, "for") === "rewardprice",
  );
  const previews = children(box).filter(
    (node) => element(node) && attr(node, "id") === "realprice",
  );
  const parts = children(box);
  const preview = previews[0];
  if (
    labels.length !== 1 ||
    label(labels[0]) !== "Reward Price:" ||
    previews.length !== 1 ||
    !preview ||
    words(parts.slice(parts.indexOf(control) + 1, parts.indexOf(preview))) !==
      `${title}, After-tax Addition`
  )
    return null;
  const after = parts.slice(parts.indexOf(preview) + 1);
  const rowIndex = after.findIndex(element);
  const row = after[rowIndex];
  if (
    !row ||
    !element(row) ||
    row.tagName !== "p" ||
    hiddenInMarkup(row)
  )
    return null;
  const limits =
    /^Price cannot be lower than (\d+)(?: ([^,]+?))?(?:\s*,\s*Cannot be higher than (\d+)(?: ([^,]+?))?)?(?:\s*,\s*You have (-?\d+) (.+))?$/.exec(
      label(row),
    );
  if (
    !limits ||
    amount(limits[1]) !== min ||
    (max === 0 ? limits[3] !== undefined : amount(limits[3]) !== max)
  )
    return null;
  const unit = limits[2] ?? "";
  if (
    words(after.slice(0, rowIndex)) !== unit + title ||
    (max !== 0 && (limits[4] ?? "") !== unit)
  )
    return null;
  const have = amount(limits[5]);
  if (limits[5] !== undefined && (have === null || limits[6] !== unit + title))
    return null;
  return { unit, have };
}

export function bountyEditor(
  doc: Node,
  source: string,
  target: BountyEditTarget,
  badge: NonNullable<ReturnType<typeof bountyBadge>>,
  owner: boolean,
) {
  const prepared = qualifiedSpecialEditor(doc, source, target, "3");
  if (!prepared) return null;
  const { form, editor } = prepared;
  const values = new URLSearchParams(editor.fields);
  if (
    owner &&
    badge.price > 0 &&
    editor.fields.some(
      ([name]) => !fields.has(name) || values.getAll(name).length !== 1,
    )
  )
    return null;
  const prices = descendants(
    form,
    (node) => attr(node, "name") === "rewardprice",
  );
  const price = prices[0];
  const terms = advertisedTerms(form, badge.price);
  if (!terms) return null;
  const { rejectsBlankPrice, ...creditLimits } = terms;
  const boxes = descendants(
    form,
    (node) => hasClass(node, "exfm") && !hiddenInMarkup(node),
  );
  const box = price
    ? boxes.find((node) => price.parentNode === node)
    : boxes.find((node) =>
        /^Reward Price: /.test(
          words(children(node).filter((child) => !element(child))),
        ),
      );
  if (!box || prices.length > 1) return null;
  const caption = words(children(box).filter((node) => !element(node)));
  const expiry = children(box)
    .filter((node) => element(node) && node.tagName === "p")
    .map((node) =>
      /^(\d+) days after, if you still have not set the best answer, the moderator has the right to choose for you$/.exec(
        label(node),
      ),
    )
    .filter((match) => match !== null);
  if (expiry.length > 1) return null;
  const base = {
    ...creditLimits,
    price: badge.price,
    expirationDays: amount(expiry[0]?.[1]),
  };
  const credit = { id: null, title: badge.title } as const;
  let bounty: BountyEditFields;
  if (price) {
    if (
      !owner ||
      price.tagName !== "input" ||
      controlDisabled(price) ||
      hiddenInMarkup(price) ||
      attrPresent(price, "readonly") ||
      values.get("rewardprice") !== String(badge.price)
    )
      return null;
    if (
      badge.price < 0 &&
      attr(price, "type").toLowerCase() === "hidden" &&
      caption === "Resolved Rewards"
    ) {
      bounty = {
        ...base,
        state: "resolved",
        credit: Object.freeze({ ...credit, unit: null }),
        have: null,
        rewardprice: Object.freeze({
          type: "hidden",
          value: String(badge.price),
        }),
      };
    } else if (
      badge.price > 0 &&
      ["", "text"].includes(attr(price, "type").toLowerCase()) &&
      attr(price, "id") === "rewardprice" &&
      /^getrealprice\(this\.value\);?$/.test(attr(price, "onkeyup").trim())
    ) {
      const currency = openCurrency(
        box,
        price,
        badge.title,
        terms.min,
        terms.max,
      );
      if (!currency) return null;
      bounty = {
        ...base,
        state: "open",
        credit: Object.freeze({ ...credit, unit: currency.unit }),
        have: currency.have,
        rewardprice: Object.freeze({
          type: "text",
          value: String(badge.price),
        }),
      };
    } else return null;
  } else {
    const prefix = `Reward Price: ${badge.price} `;
    if (
      owner ||
      badge.price <= 0 ||
      !caption.startsWith(prefix) ||
      !caption.endsWith(badge.title)
    )
      return null;
    const denomination = caption.slice(prefix.length);
    const unit = denomination.slice(0, -badge.title.length);
    bounty = {
      ...base,
      state: "readonly",
      credit: Object.freeze({ ...credit, unit }),
      have: null,
    };
  }
  return { editor, bounty: Object.freeze(bounty), rejectsBlankPrice };
}
