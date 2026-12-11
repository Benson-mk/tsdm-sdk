import { content, documentFrom } from "./html.js";
import { ignoreTarget, noticeContent, postDestinations, type NoticeIgnoreTarget } from "./notice-links.js";
import {
  integer, noticeJSON, numericId, object,
  type NoticeFailure, type NoticeHost, type NoticeSession,
} from "./notice-transport.js";
import { classifyReadFailure, readFailureDiagnostics } from "./read-failure.js";
import { parseReadPayload } from "./structured-read.js";
import type { ContentNode, HostResponse, ReadFailureDiagnostics } from "./types.js";

export interface UnreadNotice {
  readonly id: string;
  readonly dateline: number;
  readonly type: string | null;
  readonly authorId: string | null;
  readonly body: readonly ContentNode[];
  readonly postDestinations: readonly string[];
  readonly ignoreTarget: NoticeIgnoreTarget | null;
}

export type NoticePollPolicy = "regular" | "quiet-required" | "quiet-with-fallback" | "native-quiet-required";
export type NoticePollRoute = "none" | "regular" | "quiet" | "regular-fallback" | "native-quiet";

export interface PollUnreadNoticesOptions {
  since: number;
  coverage?: "window" | "account";
  maxPages?: number;
  policy?: NoticePollPolicy;
}

export interface UnreadNoticePoll {
  readonly route: NoticePollRoute;
  readonly memberId: string | null;
  readonly rows: readonly UnreadNotice[];
  readonly window: "unknown" | "partial" | "complete";
  readonly accountCoverage: "unproven" | "exhausted";
  readonly stop: NoticeFailure | "site-challenge" | "quiet-unavailable" | "session-required" | "invalid-input" |
    "window-boundary" | "exhausted" | "legacy-incomplete" | "page-limit" | "invalid-cursor";
  readonly diagnostics?: ReadFailureDiagnostics;
  readonly forumUnreadCount: number | null;
  readonly nextSince: number;
}

export type NoticeAcknowledgement = {
  kind: "cleared" | "newer-unread" | "unknown-effect" | "not-dispatched";
};

type PollProof = {
  session: NoticeSession;
  time: number;
  formhash: string;
  revision: number;
  ticket: string | undefined;
};
const maxDefaultPages = 10;
const pageSize = 200;

function unreadRows(value: unknown, origin: string): UnreadNotice[] | null {
  if (!Array.isArray(value)) return null;
  const rows: UnreadNotice[] = [];
  for (const entry of value as unknown[]) {
    const item = object(entry);
    if (!item || (item.new !== 0 && item.new !== 1)) return null;
    if (item.new === 0) continue;
    const id = numericId(item.id);
    if (!id || id === "0" || !integer(item.dateline, 1)) return null;
    const html = typeof item.note === "string" ? item.note : "";
    const body = html
      ? noticeContent(content(documentFrom(html), origin + "/"))
      : typeof item.text === "string" ? [{ kind: "text" as const, text: item.text }] : [];
    rows.push({
      id, dateline: item.dateline, body,
      type: typeof item.type === "string" ? item.type : null,
      authorId: numericId(item.authorid),
      postDestinations: postDestinations(body, origin),
      ignoreTarget: ignoreTarget(item.type, item.authorid),
    });
  }
  return rows;
}

function actionURL(origin: string, action: "notify" | "seen", quiet = false): URL {
  if (action === "notify" && quiet) {
    return new URL("/source/plugin/tsdmapp/poll.php?action=notify", origin);
  }
  const url = new URL("/plugin.php", origin);
  url.search = new URLSearchParams({ id: "tsdmapp:api", action }).toString();
  return url;
}

function pollPage(response: HostResponse, memberId: string, firstQuiet: boolean):
  | { kind: "json"; data: Record<string, unknown> }
  | { kind: NoticeFailure | "site-challenge" | "quiet-unavailable"; diagnostics?: ReadFailureDiagnostics } {
  const failure = classifyReadFailure(response);
  if (failure) {
    if (firstQuiet && response.status === 404) return { ...failure, kind: "quiet-unavailable" };
    return failure;
  }
  const decoded = noticeJSON(response);
  const busy = decoded.kind === "rate-limited";
  const evidence = busy
    ? parseReadPayload(response)
    : firstQuiet && decoded.kind === "unsupported"
      ? decoded.unsupportedAction
      : undefined;
  if (!evidence) return decoded;

  const { uid, action, login } = evidence;
  if (login === 1 || numericId(uid) === "0") return { kind: "refused" };
  if ((action !== undefined && action !== "notify") || (login !== undefined && login !== 0)) {
    return { kind: "invalid-response" };
  }
  if (uid !== undefined && numericId(uid) !== memberId) {
    return { kind: numericId(uid) === null ? "invalid-response" : "session-changed" };
  }
  if (!busy) return { kind: "quiet-unavailable" };
  const diagnostics = readFailureDiagnostics(response.headers, true);
  return { kind: "rate-limited", ...(diagnostics && { diagnostics }) };
}

export function noticePolling(host: NoticeHost) {
  const proofs = new WeakMap<UnreadNoticePoll, PollProof>();
  let revision = 0;
  let effectInFlight = false;

  function beginNoticeEffect(): (() => void) | null {
    if (effectInFlight) return null;
    effectInFlight = true;
    revision++;
    return () => { effectInFlight = false; };
  }

  async function pollUnreadNotices({
    since, coverage = "window", maxPages = maxDefaultPages, policy = "regular",
  }: PollUnreadNoticesOptions): Promise<UnreadNoticePoll> {
    const started = revision;
    const native = policy === "native-quiet-required";
    const canAcknowledge = !effectInFlight;
    const session = host.session();
    const rows = new Map<string, UnreadNotice>();
    const unreadIds = new Set<string>();
    let count: number | null = null;
    let time: number | null = null;
    let formhash: string | null = null;
    let ticket: string | undefined;
    let accepted = 0;
    let oldest = Infinity;
    let boundary = false;
    let before: string | null = null;
    let cursorTail: UnreadNotice | undefined;
    let route: NoticePollRoute = "none";

    function finish(
      stop: UnreadNoticePoll["stop"],
      diagnostics?: ReadFailureDiagnostics,
    ): UnreadNoticePoll {
      const exhausted = stop === "exhausted";
      const result: UnreadNoticePoll = {
        route,
        memberId: session?.memberId ?? null,
        rows: [...rows.values()],
        window: exhausted || boundary ? "complete" : accepted ? "partial" : "unknown",
        accountCoverage: exhausted ? "exhausted" : "unproven",
        stop,
        ...(diagnostics && { diagnostics }),
        forumUnreadCount: count,
        nextSince: (exhausted || stop === "window-boundary") && time !== null
          ? Math.max(time, since) : since,
      };
      if (exhausted && session && time !== null && formhash && (!native || ticket) && canAcknowledge && started === revision) {
        proofs.set(result, { session, time, formhash, revision: started, ticket });
      }
      return result;
    }

    if (!integer(since, 0) || !integer(maxPages, 1) || !["window", "account"].includes(coverage) ||
      !["regular", "quiet-required", "quiet-with-fallback", "native-quiet-required"].includes(policy)) {
      return finish("invalid-input");
    }
    if (!session) return finish("session-required");

    let quiet = policy === "quiet-required" || policy === "quiet-with-fallback";
    while (accepted < maxPages) {
      const url = native
        ? new URL("/plugin.php?id=forum_notice%3Aunread", host.origin)
        : actionURL(host.origin, "notify", quiet);
      if (before === null) url.searchParams.set("since", String(since));
      url.searchParams.set("limit", String(pageSize));
      if (before !== null) url.searchParams.set("before", before);
      const response = await host.request(url.href, session);
      if (!("dispatched" in response)) {
        route = native ? "native-quiet" : quiet ? "quiet" : policy === "regular" ? "regular" : "regular-fallback";
      }
      if (response.kind !== "response") return finish(response.kind);
      const decoded = pollPage(response.response, session.memberId, (native || quiet) && accepted === 0);
      if (decoded.kind === "quiet-unavailable" && policy === "quiet-with-fallback") {
        quiet = false;
        continue;
      }
      if (decoded.kind !== "json") return finish(decoded.kind, decoded.diagnostics);
      const { data } = decoded;
      if (native && (
        !/^application\/json(?:\s*;|$)/i.test(response.response.contentType) ||
        data.type !== "forum-notice-unread" || data.schema !== 1 ||
        !integer(data.time, 1) || !integer(object(data.counts)?.notice, 0) ||
        (data.has_more !== 0 && data.has_more !== 1)
      )) return finish("invalid-response");
      const returnedId = numericId(data.uid);
      if (returnedId !== session.memberId) return finish(returnedId === null ? "invalid-response" : "session-changed");
      const page = unreadRows(data.notices, host.origin);
      if (!page || (data.has_more !== undefined && data.has_more !== 0 && data.has_more !== 1)) {
        return finish("invalid-response");
      }
      if (before !== null && data.has_more === undefined) return finish("invalid-response");
      for (const row of page) {
        if (row.dateline > oldest) return finish("invalid-response");
        oldest = row.dateline;
      }
      if (!accepted) {
        const total = object(data.counts)?.notice;
        count = integer(total, 0) ? total : null;
        time = integer(data.time, 1) ? data.time : null;
        if (native) {
          const authority = object(data.ack);
          if (typeof authority?.formhash === "string" && /^[a-f0-9]{8}$/.test(authority.formhash) &&
              typeof authority.ticket === "string" &&
              authority.ticket.startsWith(`${time}.`) && /^[1-9]\d{0,15}\.[a-f0-9]{64}$/.test(authority.ticket)) {
            formhash = authority.formhash;
            ticket = authority.ticket;
          }
        } else {
          formhash = typeof data.formhash === "string" && data.formhash.trim() ? data.formhash : null;
        }
      }
      accepted++;
      const previousSize = unreadIds.size;
      for (const row of page) {
        unreadIds.add(row.id);
        if (row.dateline < since) boundary = true;
        else if (!rows.has(row.id)) rows.set(row.id, row);
      }
      const tail = page.at(-1);
      const advances = !cursorTail || (tail && (
        tail.dateline < cursorTail.dateline ||
        (tail.dateline === cursorTail.dateline && BigInt(tail.id) < BigInt(cursorTail.id))
      ));
      if (data.has_more === 0) {
        if ((data.next != null && data.next !== "") ||
          (cursorTail && tail && (!advances || unreadIds.size === previousSize))) {
          return finish("invalid-cursor");
        }
        if (count === null || unreadIds.size >= count) return finish("exhausted");
        return finish(boundary && coverage === "window" ? "window-boundary" : "invalid-response");
      }
      if (data.has_more === undefined) {
        if (count !== null && count === page.length && unreadIds.size === count) return finish("exhausted");
        return finish(boundary && coverage === "window" ? "window-boundary" : "legacy-incomplete");
      }
      const next = data.next;
      if (!tail || next !== `${tail.dateline}_${tail.id}` || !advances) return finish("invalid-cursor");
      if (boundary && coverage === "window") return finish("window-boundary");
      cursorTail = tail;
      before = next;
    }
    return finish("page-limit");
  }

  async function acknowledgeAllUnreadNotices(poll: UnreadNoticePoll): Promise<NoticeAcknowledgement> {
    const proof = proofs.get(poll);
    if (!proof || proof.revision !== revision || !host.current(proof.session)) return { kind: "not-dispatched" };
    const finish = beginNoticeEffect();
    if (!finish) return { kind: "not-dispatched" };
    try {
      const body = new URLSearchParams({ formhash: proof.formhash });
      const url = proof.ticket
        ? new URL("/plugin.php?id=forum_notice%3Aseen", host.origin)
        : actionURL(host.origin, "seen");
      if (proof.ticket) body.set("ticket", proof.ticket);
      else body.set("notice", String(proof.time));
      const response = await host.request(url.href, proof.session, body.toString());
      if (response.kind === "response") {
        const decoded = noticeJSON(response.response);
        if (decoded.kind === "json" && numericId(decoded.data.uid) === proof.session.memberId) {
          if (proof.ticket) {
            const { type, schema, cutoff, result } = decoded.data;
            if (/^application\/json(?:\s*;|$)/i.test(response.response.contentType) &&
                type === "forum-notice-seen" && schema === 1 && cutoff === proof.time &&
                (result === "cleared" || result === "newer-unread")) {
              return { kind: result };
            }
            return { kind: "unknown-effect" };
          }
          const { notice, newer } = decoded.data;
          if (newer === 1) return { kind: "newer-unread" };
          if (notice === 1 && (newer === 0 || newer === undefined)) return { kind: "cleared" };
        }
      }
      return { kind: "unknown-effect" };
    } finally {
      finish();
    }
  }
  return { pollUnreadNotices, acknowledgeAllUnreadNotices, beginNoticeEffect };
}
