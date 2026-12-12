import { nativeIdentity } from "../account-forms.js";
import type { Node } from "../html.js";
import type { NoticeHost, NoticeSession } from "../notice-transport.js";
import type { PostClientOptions } from "../posts/client.js";
import { editorURL, query, type Editor, type Pair } from "../posts/forms.js";
import { documentBody } from "../posts/native.js";
import { multipartEdit, openingPost } from "../posts/native-special-edit.js";
import { writeOutcome } from "../posts/results.js";
import type {
  SpecialThreadEditResult,
  SpecialThreadEditTarget,
} from "./types.js";

async function nativePage(
  host: NoticeHost,
  url: string,
  session: NoticeSession,
) {
  const result = await host.request(url, session);
  if (result.kind !== "response") return result;
  const { status, body, contentType } = result.response;
  if ([401, 403, 429].includes(status)) return { kind: "refused" } as const;
  const doc =
    status === 200 &&
    /^text\/html(?:;|$)/i.test(contentType) &&
    documentBody(body, null);
  if (!doc) return { kind: "invalid-response" } as const;
  if (nativeIdentity(body, new URL(url)) !== session.memberId)
    return { kind: "session-changed" } as const;
  return { kind: "page", doc } as const;
}

export async function readOwnedSpecialEdit<
  Target extends SpecialThreadEditTarget,
  State,
>(
  host: NoticeHost,
  target: Target,
  session: NoticeSession,
  readEditor: (
    doc: Node,
    editURL: string,
    target: Target,
    thread: Node,
    threadURL: string,
  ) => State | null,
) {
  const source = query(`${host.origin}/forum.php`, {
    mod: "viewthread",
    tid: target.threadId,
  });
  const handoff = {
    kind: "browser-handoff",
    destination: editorURL(host.origin, target),
  } as const;
  const thread = await nativePage(host, source, session);
  if (thread.kind !== "page") return thread;
  const opening = openingPost(thread.doc, source, target);
  if (!opening?.editURL || opening.authorId !== session.memberId)
    return handoff;
  const { editURL } = opening;
  const page = await nativePage(host, editURL, session);
  if (page.kind !== "page") return page;
  const state = readEditor(page.doc, editURL, target, thread.doc, source);
  return state ? ({ kind: "qualified", state, editURL } as const) : handoff;
}

export function matchesSpecialEditTarget(
  candidate: { threadId: string; destination: URL },
  target: SpecialThreadEditTarget,
) {
  const { threadId, postId } = target;
  const { hash, searchParams } = candidate.destination;
  const postIds = searchParams.getAll("pid");
  return (
    candidate.threadId === threadId &&
    postIds.length <= 1 &&
    (postIds.length === 0 || postIds[0] === postId) &&
    (!hash || hash === `#pid${postId}`) &&
    (postIds.length === 1 || !!hash)
  );
}

export async function submitOwnedSpecialEdit(
  options: PostClientOptions,
  host: NoticeHost,
  session: NoticeSession,
  target: SpecialThreadEditTarget,
  ready: { editor: Editor; editURL: string; fields: Pair[] },
  confirms: () => Promise<boolean>,
  refusal?: (doc: Node) => Extract<SpecialThreadEditResult, { kind: "refused" }> | undefined,
): Promise<SpecialThreadEditResult> {
  if (!host.current(session)) return { kind: "session-changed" };
  const { editor, editURL, fields } = ready;
  const { body, contentType } = multipartEdit(fields);
  let response;
  try {
    response = await options.transport.request(editor.url, {
      method: "POST",
      fresh: true,
      session,
      body,
      contentType,
      referer: editURL,
    });
  } catch {
    return { kind: "uncertain" };
  }
  if (
    !host.current(session) ||
    response.url !== editor.url ||
    response.redirect !== "none" ||
    /json/i.test(response.contentType) ||
    /^\s*[{[]/.test(response.body)
  )
    return { kind: "uncertain" };
  if (refusal && response.status === 200 && /^text\/html(?:;|$)/i.test(response.contentType)) {
    const doc = documentBody(response.body, null);
    const classified = doc && refusal(doc);
    if (classified) return classified;
  }
  // A special edit hook can change storage before a later validation fails.
  const result = writeOutcome(response, editor.url, session.memberId);
  if (
    result.kind !== "candidate" ||
    !matchesSpecialEditTarget(result, target) ||
    !(await confirms())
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
