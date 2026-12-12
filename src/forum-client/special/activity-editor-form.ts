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
import { positive, sameOrigin } from "../posts/forms.js";
import { qualifiedSpecialEditor } from "../posts/native-special-edit.js";
import type {
  ActivityEditControl,
  ActivityEditFields,
  ActivityEditImage,
  SpecialThreadEditTarget,
} from "./types.js";

export const singleStart = "starttimefrom[0]";
export const rangeStart = "starttimefrom[1]";
export const rangeEnd = "starttimeto";
export const profileField = "userfield[]";
const modeHandler =
  "if(this.checked){$('certainstarttime').style.display='none';$('uncertainstarttime').style.display='';}else{$('certainstarttime').style.display='';$('uncertainstarttime').style.display='none';}";
const knownFields = new Set([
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
  "hiddenreplies",
  "ordertype",
  "allownoticeauthor",
  "usesig",
  "htmlon",
  "parseurloff",
  "smileyoff",
  "bbcodeoff",
  "imgcontent",
  singleStart,
  rangeStart,
  rangeEnd,
  profileField,
  "activitytime",
  "activityclass",
  "activityplace",
  "activitynumber",
  "gender",
  "cost",
  "activityexpiration",
  "activitycredit",
  "extfield",
  "activityaid",
  "activityaid_url",
]);
const has = (node: Element, name: string) =>
  node.attrs.some((a) => a.name === name);
const unavailable = (node: Element) =>
  controlDisabled(node) || has(node, "readonly");
const typed = (node: Element, type: string) =>
  node.tagName === "input" &&
  (attr(node, "type").toLowerCase() || "text") === type;
function unique(doc: Node, match: (node: Element) => boolean) {
  const nodes = descendants(doc, match);
  return nodes.length === 1 ? nodes[0]! : null;
}

function assetURL(raw: string, source: string) {
  const url = sameOrigin(raw, source);
  if (!url || url.search || url.hash) return null;
  // Stock post_activity adds a slash to an attachment base ending in one.
  if (url.pathname.startsWith("/data/attachment//forum/"))
    url.pathname = url.pathname.replace("/attachment//forum/", "/attachment/forum/");
  return /^\/data\/attachment\/forum\/(?:[\w-]+\/)*[\w.-]+\.(?:jpe?g|png|gif|webp|bmp)$/i.test(
      url.pathname,
    )
    ? url.href
    : null;
}
function samePreview(src: string, full: string, source: string) {
  const preview = assetURL(src, source);
  return preview === full || preview === `${full}.thumb.jpg`;
}
function threadPhoto(thread: Node, source: string, postId: string) {
  const post = unique(thread, (node) => attr(node, "id") === `post_${postId}`);
  if (!post) return null;
  const boxes = descendants(post, (node) => {
    if (!hasClass(node, "act") || hiddenInMarkup(node)) return false;
    for (let parent = node.parentNode; parent && element(parent) && parent !== post; parent = parent.parentNode) {
      if (/^(?:postmessage_|post_)/.test(attr(parent, "id")))
        return false;
    }
    return true;
  });
  const box = boxes.length === 1 && boxes[0];
  if (!box) return null;
  const preview = children(box).find(
    (n) => element(n) && hasClass(n, "spvimg"),
  );
  if (!preview) return null;
  const photo = unique(
    preview,
    (node) => node.tagName === "img" && !hiddenInMarkup(node),
  );
  if (!photo) return null;
  const zoom = /^zoom\(this,\s*'([^']+)'\);?$/.exec(
    attr(photo, "onclick").trim(),
  );
  const full = zoom && assetURL(zoom[1]!, source);
  return full && samePreview(attr(photo, "src"), full, source) ? full : null;
}

function imageField(
  form: Element,
  source: string,
  thread: Node,
  threadURL: string,
  postId: string,
): ActivityEditImage {
  const aids = descendants(
    form,
    (node) => attr(node, "name") === "activityaid",
  );
  if (aids.length === 0) return { state: "omitted" };
  const control = aids[0]!;
  const activityaid = attr(control, "value");
  if (aids.length !== 1 || !typed(control, "hidden") || unavailable(control))
    return { state: "unverified", activityaid: null };
  if (activityaid === "") return { state: "blank", activityaid };
  const unverified = { state: "unverified", activityaid } as const;
  const urlControl = unique(
    form,
    (node) => attr(node, "name") === "activityaid_url",
  );
  if (
    !positive(activityaid) ||
    Number(activityaid) > 0xffffffff ||
    !urlControl ||
    !typed(urlControl, "hidden") ||
    unavailable(urlControl) ||
    attr(urlControl, "value")
  )
    return unverified;
  const container = unique(
    form,
    (node) => attr(node, "id") === "activityattach_image",
  );
  if (!container) return unverified;
  const photo = unique(
    container,
    (node) =>
      node.tagName === "img" &&
      hasClass(node, "spimg") &&
      !hiddenInMarkup(node),
  );
  const anchor = photo?.parentNode;
  const url =
    anchor &&
    element(anchor) &&
    anchor.tagName === "a" &&
    assetURL(attr(anchor, "href"), source);
  return photo &&
    url &&
    samePreview(attr(photo, "src"), url, source) &&
    url === threadPhoto(thread, threadURL, postId)
    ? { state: "verified", activityaid, url }
    : unverified;
}

function limit(node: Element, key: "min" | "max") {
  const raw = attr(node, key);
  return /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
    ? Number(raw)
    : null;
}

export function activityEditor(
  doc: Node,
  source: string,
  target: SpecialThreadEditTarget<"activity">,
  thread: Node,
  threadURL: string,
) {
  const qualified = qualifiedSpecialEditor(doc, source, target, "4");
  if (!qualified) return null;
  const { form, editor } = qualified;
  const named = (name: string) =>
    descendants(form, (node) => attr(node, "name") === name);
  const nodeFor = (name: string) =>
    unique(form, (node) => attr(node, "name") === name);
  function field(
    node: Element | null,
    kind = "text",
  ): ActivityEditControl | null {
    if (!node || !typed(node, kind)) return null;
    return Object.freeze({
      value: attr(node, "value"),
      disabled: unavailable(node),
    });
  }
  const mode = nodeFor("activitytime");
  if (
    !mode ||
    !typed(mode, "checkbox") ||
    attr(mode, "id") !== "activitytime" ||
    attr(mode, "value") !== "1" ||
    attr(mode, "onclick").replace(/\s/g, "") !== modeHandler ||
    hiddenInMarkup(mode)
  )
    return null;
  const range = has(mode, "checked");
  const single = nodeFor(singleStart),
    from = nodeFor(rangeStart),
    end = nodeFor(rangeEnd);
  const time = Object.freeze({
    mode: range ? ("range" as const) : ("single" as const),
    modeDisabled: unavailable(mode),
    singleStart: field(single),
    rangeStart: field(from),
    rangeEnd: field(end),
  });
  const group = (
    id: string,
    hidden: boolean,
    ...controls: (Element | null)[]
  ) => {
    const container = unique(form, (node) => attr(node, "id") === id);
    return Boolean(
      container &&
      hiddenInMarkup(container) === hidden &&
      controls.every(
        (node) =>
          !node ||
          descendants(container, (child) => child === node).length === 1,
      ),
    );
  };
  if (
    !group("certainstarttime", range, single) ||
    !group("uncertainstarttime", !range, from, end)
  )
    return null;
  const profileFields = named(profileField).map((node) => ({
    node,
    value: attr(node, "value"),
  }));
  if (
    new Set(profileFields.map(({ value }) => value)).size !==
      profileFields.length ||
    profileFields.some(
      ({ node, value }) =>
        !typed(node, "checkbox") || !/^[a-z][a-z0-9_]*$/i.test(value),
    )
  )
    return null;
  const profiles = profileFields.map(({ node, value }) =>
    Object.freeze({
      value,
      label: label(node.parentNode ?? node),
      checked: has(node, "checked"),
      disabled: unavailable(node) || hiddenInMarkup(node),
    }),
  );
  const categoryList = unique(
    form,
    (node) => attr(node, "id") === "activitytypelist",
  );
  const categories = categoryList
    ? children(categoryList)
        .filter((node) => element(node) && node.tagName === "li")
        .map(label)
    : [];
  const category = field(nodeFor("activityclass")),
    place = field(nodeFor("activityplace")),
    capacity = field(nodeFor("activitynumber"));
  const cost = field(nodeFor("cost")),
    expiresAt = field(nodeFor("activityexpiration"));
  const genderNode = nodeFor("gender");
  const genderOptions =
    genderNode?.tagName === "select" && !has(genderNode, "multiple")
      ? descendants(
          genderNode,
          (node) => node.tagName === "option" && !controlDisabled(node),
        )
      : [];
  const genders = genderOptions.map((node) => attr(node, "value"));
  const gender =
    genderNode && genders.length
      ? Object.freeze({
          value: attr(
            genderOptions.find((node) => has(node, "selected")) ??
              genderOptions[0]!,
            "value",
          ),
          disabled: unavailable(genderNode),
        })
      : null;
  const ext = nodeFor("extfield");
  const extraFields =
    ext?.tagName === "textarea"
      ? Object.freeze({ value: text(ext), disabled: unavailable(ext) })
      : null;
  const creditNode = nodeFor("activitycredit");
  const creditValue = field(creditNode);
  const siblings = creditNode?.parentNode
    ? children(creditNode.parentNode)
    : [];
  const creditTitle =
    creditNode &&
    siblings
      .slice(siblings.indexOf(creditNode) + 1)
      .find((node) => node.nodeName === "#text");
  const title = creditTitle ? label(creditTitle) || null : null;
  const credit =
    creditNode && creditValue
      ? Object.freeze({
          amount: creditValue,
          title,
          id: null,
          unit: null,
          min: limit(creditNode, "min"),
          max: limit(creditNode, "max"),
        })
      : null;
  const image = Object.freeze(
    imageField(form, source, thread, threadURL, target.postId),
  );
  const successful = new URLSearchParams(editor.fields);
  const safe = editor.fields.every(
    ([name]) =>
      knownFields.has(name) &&
      (name === profileField || successful.getAll(name).length === 1),
  );
  const carried = [
    category,
    place,
    capacity,
    cost,
    expiresAt,
    gender,
    credit?.amount,
    time.singleStart,
    time.rangeStart,
    time.rangeEnd,
  ];
  const activeValues = [
    category?.value,
    place?.value,
    range ? time.rangeStart?.value : time.singleStart?.value,
    ...(range ? [time.rangeEnd?.value] : []),
  ];
  const activity: ActivityEditFields = Object.freeze({
    time,
    category,
    categories: Object.freeze(categories),
    place,
    capacity,
    cost,
    expiresAt,
    gender,
    profileFields: Object.freeze(profiles),
    extraFields,
    credit,
    image,
    canSubmit:
      image.state === "verified" &&
      safe &&
      successful.get("activityaid") === image.activityaid &&
      successful.get("activityaid_url") === "" &&
      !time.modeDisabled &&
      carried.every((value) => value && !value.disabled) &&
      activeValues.every(Boolean) &&
      title !== null &&
      profiles.length > 0 &&
      !profiles.some((value) => value.checked && value.disabled) &&
      (!extraFields || !extraFields.disabled),
  });
  return { editor, activity, genders };
}
