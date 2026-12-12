import { nativeIdentity } from "../account-forms.js";
import {
  attr,
  controlDisabled,
  descendants,
  element,
  hasClass,
  hiddenInMarkup,
  label,
  type Node,
} from "../html.js";
import { noticeHost, type NoticeSession } from "../notice-transport.js";
import type { PostClientOptions } from "../posts/client.js";
import {
  editorURL,
  positive,
  query,
  validText,
  type Editor,
  type Pair,
} from "../posts/forms.js";
import { documentBody } from "../posts/native.js";
import {
  multipartEdit,
  openingPost,
  qualifiedSpecialEditor,
} from "../posts/native-special-edit.js";
import { writeOutcome } from "../posts/results.js";

import type {
  DebateEditForm,
  DebateEditInput,
  SpecialThreadEditPreparation,
  SpecialThreadEditResult,
  SpecialThreadEditTarget,
} from "./types.js";

const debateControls = {
  affirmpoint: "textarea",
  negapoint: "textarea",
  endtime: "text",
  umpire: "text",
} as const;

const fieldNames = new Set([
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
  ...Object.keys(debateControls),
]);

function debateEditor(
  doc: Node,
  source: string,
  target: SpecialThreadEditTarget<"debate">,
) {
  const prepared = qualifiedSpecialEditor(doc, source, target, "5");
  if (!prepared) return null;
  const { form, editor } = prepared;
  const fields = new URLSearchParams(editor.fields);
  if (
    editor.fields.some(
      ([name]) => !fieldNames.has(name) || fields.getAll(name).length !== 1,
    )
  )
    return null;
  for (const [name, kind] of Object.entries(debateControls)) {
    const matches = descendants(form, (node) => attr(node, "name") === name);
    const control = matches[0];
    if (
      matches.length !== 1 ||
      !control ||
      controlDisabled(control) ||
      hiddenInMarkup(control) ||
      control.attrs.some(({ name }) => name === "readonly") ||
      !fields.has(name) ||
      (kind === "textarea"
        ? control.tagName !== "textarea"
        : control.tagName !== "input" ||
          (attr(control, "type").toLowerCase() || "text") !== kind)
    )
      return null;
  }
  // The edit handler addslashes() the stored debate row before rendering its textareas.
  // HTML parsing already decoded entities, so only undo the PHP escaping here.
  const position = (name: "affirmpoint" | "negapoint") =>
    fields.get(name)!.replace(/\\([\\'"])/g, "$1");
  const affirmpoint = position("affirmpoint");
  const negapoint = position("negapoint");
  for (const field of editor.fields) {
    if (field[0] === "affirmpoint") field[1] = affirmpoint;
    if (field[0] === "negapoint") field[1] = negapoint;
  }
  return {
    editor,
    debate: Object.freeze({
      affirmpoint,
      negapoint,
      endtime: fields.get("endtime")!,
      umpire: fields.get("umpire")!,
    }),
  };
}

function selectedValues(
  input: DebateEditInput,
): Map<string, string> | null {
  if (!input || typeof input !== "object") return null;
  const changes = Object.entries(input);
  if (
    !changes.length ||
    changes.some(([name, value]) => {
      if (
        !Object.hasOwn(debateControls, name) ||
        typeof value !== "string" ||
        /[\0\uD800-\uDFFF]/u.test(value)
      )
        return true;
      if (name === "affirmpoint" || name === "negapoint")
        return !validText(value, { value: "" }) || value === "0";
      if (name === "endtime")
        return (
          value !== "" &&
          !/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
        );
      return /[\r\n]/.test(value);
    })
  )
    return null;
  return new Map(changes);
}

function snapshot(editor: Editor) {
  return JSON.stringify([
    editor.url,
    editor.fields.filter(
      ([name]) => name !== "formhash" && name !== "posttime",
    ),
  ]);
}

function deadlineRefused(doc: Node) {
  const notices = descendants(
    doc,
    (node) => attr(node, "id") === "messagetext",
  );
  const notice = notices.length === 1 ? notices[0] : undefined;
  if (!notice || !hasClass(notice, "alert_error")) return false;
  const message = label(
    notice.childNodes.find((node) => element(node) && node.tagName === "p"),
  );
  return [
    "Sorry, the debate end time you set is earlier than the current time",
    "抱歉，您设置辩论的结束时间小于当前时间",
  ].includes(message);
}

export function createSpecialThreadEditor(options: PostClientOptions) {
  const host = noticeHost(options);
  const forms = new WeakMap<
    DebateEditForm,
    { editor: Editor; session: NoticeSession }
  >();

  async function readPage(url: string, session: NoticeSession) {
    const result = await host.request(url, session);
    if (result.kind !== "response") return result;
    const { status, body } = result.response;
    if ([401, 403, 429].includes(status)) return { kind: "refused" } as const;
    const doc = status === 200 && documentBody(body, null);
    if (!doc) return { kind: "invalid-response" } as const;
    if (nativeIdentity(body, new URL(url)) !== session.memberId)
      return { kind: "session-changed" } as const;
    return { kind: "page", doc } as const;
  }

  async function readOwnedEdit(
    target: SpecialThreadEditTarget<"debate">,
    session: NoticeSession,
  ) {
    const source = query(`${host.origin}/forum.php`, {
      mod: "viewthread",
      tid: target.threadId,
    });
    const handoff = {
      kind: "browser-handoff",
      destination: editorURL(host.origin, target),
    } as const;
    const thread = await readPage(source, session);
    if (thread.kind !== "page") return thread;
    const opening = openingPost(thread.doc, source, target);
    if (!opening?.editURL || opening.authorId !== session.memberId)
      return handoff;
    const { editURL } = opening;
    const page = await readPage(editURL, session);
    if (page.kind !== "page") return page;
    const qualified = debateEditor(page.doc, editURL, target);
    return qualified
      ? { kind: "qualified" as const, ...qualified, editURL }
      : handoff;
  }

  async function openSpecialThreadEdit(
    target: SpecialThreadEditTarget<"debate">,
  ): Promise<SpecialThreadEditPreparation<DebateEditForm>> {
    if (
      target?.threadType !== "debate" ||
      ![target.boardId, target.threadId, target.postId].every(
        (id) => typeof id === "string" && positive(id),
      )
    )
      return { kind: "invalid-input" };
    const { boardId, threadId, postId } = target;
    const session = host.session();
    if (!session) return { kind: "refused" };
    const selected = Object.freeze({
      threadType: "debate" as const,
      boardId,
      threadId,
      postId,
    });
    const qualified = await readOwnedEdit(selected, session);
    if (qualified.kind !== "qualified") return qualified;
    const form = Object.freeze({ target: selected, debate: qualified.debate });
    forms.set(form, { editor: qualified.editor, session });
    return { kind: "post-form", form };
  }

  async function editSpecialThread(
    form: DebateEditForm,
    input: DebateEditInput,
  ): Promise<SpecialThreadEditResult> {
    const ready = forms.get(form);
    if (!ready) return { kind: "invalid-input" };
    const { editor, session } = ready;
    const { target } = form;
    if (!host.current(session)) return { kind: "session-changed" };
    const changes = selectedValues(input);
    if (!changes) return { kind: "invalid-input" };

    // Consume approval before the first await, including concurrent and uncertain submissions.
    forms.delete(form);
    const refreshed = await readOwnedEdit(target, session);
    if (refreshed.kind === "session-changed")
      return { kind: "session-changed" };
    if (refreshed.kind !== "qualified") return { kind: "conflict" };
    const latest = refreshed.editor;
    if (snapshot(editor) !== snapshot(latest)) return { kind: "conflict" };

    const fields: Pair[] = latest.fields.map(([name, value]) => [
      name,
      changes.get(name) ?? value,
    ]);
    const { body, contentType } = multipartEdit(fields);
    let sent;
    try {
      if (!host.current(session)) return { kind: "session-changed" };
      sent = await options.transport.request(latest.url, {
        method: "POST",
        fresh: true,
        session,
        body,
        contentType,
        referer: refreshed.editURL,
      });
    } catch {
      return { kind: "uncertain" };
    }
    if (
      !host.current(session) ||
      sent.url !== latest.url ||
      sent.redirect !== "none"
    )
      return { kind: "uncertain" };
    if (sent.status === 200) {
      const doc = documentBody(sent.body, null);
      if (!doc) return { kind: "uncertain" };
      if (deadlineRefused(doc))
        return { kind: "refused", reason: "debate_endtime_invalid" };
    }
    const outcome = writeOutcome(sent, latest.url, session.memberId);
    // A generic rejection can follow the stock special edit hook.
    if (outcome.kind !== "candidate") return { kind: "uncertain" };
    const destination = outcome.destination;
    const queryPost = destination.searchParams.getAll("pid");
    if (
      outcome.threadId !== target.threadId ||
      queryPost.length > 1 ||
      (queryPost.length && queryPost[0] !== target.postId) ||
      (destination.hash && destination.hash !== `#pid${target.postId}`) ||
      (!destination.hash && !queryPost.length)
    )
      return { kind: "uncertain" };

    const readback = await readOwnedEdit(target, session);
    if (readback.kind !== "qualified") return { kind: "uncertain" };
    const observed = new URLSearchParams(readback.editor.fields);
    const submitted = new URLSearchParams(fields);
    if (
      ["subject", "message", "typeid", ...Object.keys(debateControls)].some(
        (name) =>
          observed.get(name) !==
          (submitted.get(name)?.replace(/\r\n?/g, "\n") ?? null),
      )
    )
      return { kind: "uncertain" };

    const { threadId, postId } = target;
    return {
      kind: "edited",
      post: {
        threadId,
        postId,
        url: `${host.origin}/forum.php?mod=redirect&goto=findpost&ptid=${threadId}&pid=${postId}`,
      },
    };
  }

  return { openSpecialThreadEdit, editSpecialThread };
}
