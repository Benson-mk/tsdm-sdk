import {
  attr,
  descendants,
  element,
  hasClass,
  hiddenInMarkup,
  type Element,
  type Node,
} from "../html.js";
import {
  editorURL,
  positive,
  sameOrigin,
  type Editor,
  type Pair,
} from "./forms.js";
import {
  canonical,
  nativeEditor,
  nativeNeedsBrowser,
  resultThread,
} from "./native.js";

type Opening = { boardId: string; threadId: string; postId: string };

function only(url: URL, names: readonly string[]) {
  return [...url.searchParams.keys()].every(
    (name) =>
      names.includes(name) && url.searchParams.getAll(name).length === 1,
  );
}

export function postChrome(node: Element, post: Element) {
  for (
    let parent: Node | null = node;
    parent && element(parent);
    parent = parent.parentNode
  ) {
    if (parent === post) return true;
    if (/^(?:postmessage_|post_|postlist$)/.test(attr(parent, "id")))
      return false;
  }
  return false;
}

export function openingPost(
  doc: Node,
  source: string,
  target: Opening,
): { post: Element; authorId: string; editURL: string | null } | null {
  if (resultThread(sameOrigin(canonical(doc), source)) !== target.threadId)
    return null;
  const lists = descendants(doc, (node) => attr(node, "id") === "postlist");
  if (lists.length !== 1) return null;
  const posts = descendants(
    lists[0]!,
    (node) => attr(node, "id") === `post_${target.postId}`,
  );
  const post = posts[0];
  if (posts.length !== 1 || !post || hiddenInMarkup(post)) return null;

  // Discuz uses the thread permalink on the opening floor and findpost on replies.
  const numbers = descendants(
    post,
    (node) =>
      node.tagName === "a" &&
      attr(node, "id") === `postnum${target.postId}` &&
      postChrome(node, post),
  );
  const permalink =
    numbers.length === 1 && sameOrigin(attr(numbers[0]!, "href"), source);
  if (
    !permalink ||
    permalink.hash ||
    resultThread(permalink) !== target.threadId
  )
    return null;

  const authors = descendants(
    post,
    (node) => hasClass(node, "authi") && postChrome(node, post),
  ).flatMap((block) =>
    descendants(
      block,
      (node) =>
        node.tagName === "a" &&
        (hasClass(node, "xw1") || hasClass(node, "xi2")) &&
        !hasClass(node, "avt") &&
        !hiddenInMarkup(node),
    ),
  );
  const author =
    authors.length === 1 && sameOrigin(attr(authors[0]!, "href"), source);
  if (
    !author ||
    author.pathname !== "/home.php" ||
    !only(author, ["mod", "uid"]) ||
    author.searchParams.get("mod") !== "space"
  )
    return null;
  const authorId = positive(author.searchParams.get("uid"));
  if (!authorId) return null;
  return { post, authorId, editURL: openingEditorURL(post, source, target) };
}

function openingEditorURL(post: Element, source: string, target: Opening) {
  const links = descendants(
    post,
    (node) =>
      node.tagName === "a" &&
      hasClass(node, "editp") &&
      postChrome(node, post) &&
      !hiddenInMarkup(node),
  );
  const url = links.length === 1 && sameOrigin(attr(links[0]!, "href"), source);
  if (
    !url ||
    url.pathname !== "/forum.php" ||
    url.hash ||
    !only(url, ["mod", "action", "fid", "tid", "pid", "page"])
  )
    return null;
  const required = new URL(editorURL(url.origin, target)).searchParams;
  if (
    [...required].some(
      ([name, value]) => url.searchParams.get(name) !== value,
    ) ||
    (url.searchParams.has("page") && url.searchParams.get("page") !== "1")
  )
    return null;
  return url.href;
}

export function qualifiedSpecialEditor(
  doc: Node,
  source: string,
  target: Opening,
  special: string,
): { form: Element; editor: Editor } | null {
  const forms = descendants(doc, (node) => attr(node, "id") === "postform");
  const form = forms[0];
  if (
    forms.length !== 1 ||
    !form ||
    form.tagName !== "form" ||
    hiddenInMarkup(form) ||
    attr(form, "target") ||
    attr(form, "enctype").toLowerCase() !== "multipart/form-data" ||
    !/^return\s+validate\(this\);?$/.test(attr(form, "onsubmit").trim()) ||
    nativeNeedsBrowser(doc, special) ||
    descendants(doc, (node) => attr(node, "form") === "postform").length
  )
    return null;
  const stockPoll = special === "1";
  const editor = nativeEditor(doc, source, target, stockPoll);
  if (
    !editor?.subject ||
    editor.scheduledDate !== undefined ||
    !only(new URL(editor.url), [
      "mod",
      "action",
      "fid",
      "tid",
      "pid",
      "extra",
      "editsubmit",
    ])
  )
    return null;
  const fields = new URLSearchParams(editor.fields);
  const identity = {
    fid: target.boardId,
    tid: target.threadId,
    pid: target.postId,
    special,
  };
  for (const [name, value] of Object.entries(identity)) {
    const matches = descendants(form, (node) => attr(node, "name") === name);
    const successful = fields.getAll(name);
    const expected = stockPoll && name === "fid" && matches.length === 2 ? 2 : 1;
    if (
      matches.length !== expected ||
      matches.some((control) => control.tagName !== "input" || attr(control, "type").toLowerCase() !== "hidden") ||
      successful.length !== expected ||
      successful.some((item) => item !== value)
    )
      return null;
  }
  if (
    ![null, "0"].includes(fields.get("delattachop")) ||
    fields.get("editsubmit") !== "true" ||
    (fields.get("page") && fields.get("page") !== "1")
  )
    return null;
  return { form, editor };
}

export function multipartEdit(fields: readonly Pair[]) {
  // Qualified control names are fixed by the editor adapter.
  const boundary = `tsdm-sdk-${crypto.randomUUID()}`;
  const sections = fields.map(
    ([name, value]) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value.replace(/\r\n?|\n/g, "\r\n")}\r\n`,
  );
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: sections.join("") + `--${boundary}--\r\n`,
  };
}
