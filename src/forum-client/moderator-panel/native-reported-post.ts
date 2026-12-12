import { operationURL } from "../account-forms.js";
import { attr, descendants, hiddenInMarkup, visibleLabel } from "../html.js";
import { singleHeader } from "../read-failure.js";
import { nativePostMessage, nativePostTable, nativeThreadPage } from "../special/native-thread-surface.js";
import type { ActivitySession } from "../activity-client.js";
import type { NativeReportRow } from "./native-reports.js";
import { positive, type PanelContext } from "./protocol.js";
import type { ModeratorReportedPostResult } from "./types.js";

const invalid = { kind: "invalid-response" } as const;

function postContinuation(location: string, source: URL, postId: string, reportedThread: string | null) {
  let destination: URL;
  try { destination = new URL(location, source); }
  catch { return null; }
  if (destination.hash !== `#pid${postId}`) return null;
  const threadId = destination.searchParams.get("tid");
  if (!positive(threadId) || (reportedThread !== null && threadId !== reportedThread)) return null;
  destination.hash = "";
  const thread = operationURL(destination.href, source, "/forum.php", { mod: "viewthread", tid: threadId });
  if (!thread || !positive(thread.searchParams.get("page")) ||
      (thread.searchParams.has("ordertype") && thread.searchParams.get("ordertype") !== "1") ||
      [...thread.searchParams.keys()].some(key => !["mod", "tid", "page", "ordertype"].includes(key))) return null;
  return { thread, threadId };
}

export async function readNativeReportedPost(
  panel: PanelContext,
  owner: ActivitySession,
  forumId: string,
  row: NativeReportRow,
): Promise<ModeratorReportedPostResult> {
  const { id: reportId, postId, threadId: reportedThread } = row.item;
  if (!postId) return { kind: "unsupported" };
  const source = operationURL(row.target, new URL(panel.origin), "/forum.php", {
    mod: "redirect", goto: "findpost", pid: postId, ptid: reportedThread ?? "0",
  });
  if (!source || source.searchParams.size !== 4) return invalid;
  const found = await panel.request(source, owner, undefined, false, true);
  if (found.kind !== "response") return found;
  const location = singleHeader(found.response.headers, "location");
  if (found.response.status !== 301 || found.response.redirect !== "none" || !location) return invalid;
  const continuation = postContinuation(location, source, postId, reportedThread);
  if (!continuation) return invalid;

  const { thread, threadId } = continuation;
  const loaded = await panel.readNative(thread, owner);
  if (loaded.kind === "panel-login") return { kind: "refused", code: "panel-login" };
  if (loaded.kind !== "response") return loaded;
  if (!/^text\/html(?:;|$)/i.test(loaded.response.contentType)) return invalid;
  const page = nativeThreadPage(loaded.parsed.doc, thread, { boardId: forumId, threadId });
  if (!page) return invalid;
  const exact = page.posts.find(post => attr(post, "id") === `post_${postId}`);
  const table = exact && nativePostTable(exact);
  const message = table && nativePostMessage(table, postId);
  const headings = descendants(page.doc, node => attr(node, "id") === "thread_subject" && !hiddenInMarkup(node));
  const title = headings.length === 1 ? visibleLabel(headings[0]) : "";
  if (!message || hiddenInMarkup(message) || !title) return invalid;
  thread.hash = `#pid${postId}`;
  return { kind: "reported-post", post: { reportId, forumId, threadId, postId, destination: thread.href, title } };
}
