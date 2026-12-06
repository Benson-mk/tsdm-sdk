import { integer, positive, record } from "./discovery/shared.js";
import type { MemberClientOptions } from "./member-client.js";
import { memberIdentity, type MemberIdentity } from "./member-reads.js";
import { classifyReadFailure, readFailureDiagnostics } from "./read-failure.js";
import { parseReadPayload } from "./structured-read.js";
import type { ReadFailureDiagnostics } from "./types.js";

export interface OnlineMembersQuery {
  readonly accountId: string;
  readonly scope?: "members";
  readonly page?: number;
}

export interface OnlineMember extends MemberIdentity {
  readonly groupId: string | null;
  readonly groupTitle: string | null;
  readonly lastActivity: number | null;
  readonly invisible: boolean | null;
}

export interface OnlineMemberCounts {
  readonly members: number | null;
  readonly guests: number | null;
  readonly invisible: number | null;
}

export interface OnlineMembersPage {
  readonly kind: "online-members";
  readonly scope: "members";
  readonly accountId: string;
  readonly page: number;
  readonly perPage: number;
  readonly nextPage: number | null;
  readonly total: number | null;
  readonly counts: OnlineMemberCounts;
  readonly seeInvisible: boolean | null;
  readonly members: readonly OnlineMember[];
}

export type OnlineMembersFailure = {
  readonly kind: "invalid-input" | "login" | "session-changed" | "network" |
    "unavailable" | "invalid-response" | "incomplete" | "refused" | "site-challenge" | "rate-limited";
  readonly phase: "input" | "capability" | "list";
  readonly diagnostics?: ReadFailureDiagnostics;
};

export type OnlineMembersResult = OnlineMembersPage | OnlineMembersFailure;

type OnlineRead = { kind: "data"; data: Record<string, unknown> } | OnlineMembersFailure;

// null means the server supplied no value. undefined means it supplied an unusable one.
function optionalNumber(value: unknown): number | null | undefined {
  return value == null ? null : integer(value) ?? undefined;
}

function optionalFlag(value: unknown): boolean | null | undefined {
  if (value == null) return null;
  if (value === 1 || value === 0) return value === 1;
}

function onlineMembers(value: unknown, seeInvisible: boolean | null): OnlineMember[] | null {
  if (!Array.isArray(value)) return null;
  const members: OnlineMember[] = [];
  const ids = new Set<string>();
  for (const entry of value) {
    const row = record(entry);
    const member = memberIdentity(row);
    if (!row || !member || ids.has(member.id) || /[\x00-\x1f\x7f]/.test(member.name)) return null;
    const groupId = positive(row.groupid);
    const groupTitle = row.grouptitle;
    const lastActivity = optionalNumber(row.lastactivity);
    const invisible = optionalFlag(row.invisible);
    if (
      (row.groupid != null && groupId === null) ||
      (groupTitle != null && (typeof groupTitle !== "string" || /[\x00-\x1f\x7f]/.test(groupTitle))) ||
      lastActivity === undefined || invisible === undefined || (invisible && seeInvisible !== true)
    ) return null;
    ids.add(member.id);
    members.push({
      ...member, groupId, groupTitle: typeof groupTitle === "string" ? groupTitle.trim() || null : null,
      lastActivity: lastActivity || null, invisible,
    });
  }
  return members;
}

function onlineCounts(value: unknown, seeInvisible: boolean | null): OnlineMemberCounts | null {
  const fields = record(value);
  if (value != null && !fields) return null;
  const members = optionalNumber(fields?.members);
  const guests = optionalNumber(fields?.guests);
  const invisible = seeInvisible === true ? optionalNumber(fields?.invisible) : null;
  if (members === undefined || guests === undefined || invisible === undefined) return null;
  return { members, guests, invisible };
}

export function createOnlineMemberRead({ origin, session, transport }: MemberClientOptions) {
  async function read(
    phase: "capability" | "list", continuity: string, accountId: string, route: URL,
  ): Promise<OnlineRead> {
    if (session() !== continuity) return { kind: "session-changed", phase };
    let response;
    try {
      response = await transport.request(route.href, {
        method: "GET", fresh: true, session: continuity, effect: false,
      });
    } catch {
      return { kind: session() === continuity ? "network" : "session-changed", phase };
    }
    if (session() !== continuity) return { kind: "session-changed", phase };
    if (response.redirect !== "none" || response.url !== route.href) {
      return { kind: "invalid-response", phase };
    }
    const failure = classifyReadFailure(response);
    if (failure) {
      if (response.status === 404 || response.status === 410) {
        return { ...failure, kind: "unavailable", phase };
      }
      return { ...failure, phase };
    }
    const data = response.status === 200 ? parseReadPayload(response) : null;
    if (data?.login === 1 || (data?.ok === 0 && data.error === "login")) return { kind: "login", phase };
    if (data?.ok === 0) {
      if (data.error === "busy") {
        const diagnostics = readFailureDiagnostics(response.headers, true);
        return { kind: "rate-limited", phase, ...(diagnostics && { diagnostics }) };
      }
      if (data.error === "action" || data.error === "off") return { kind: "unavailable", phase };
      if (data.error === "permission") return { kind: "refused", phase };
    }
    if (!data || data.ok !== 1) return { kind: "invalid-response", phase };
    if (data.uid === 0 || data.uid === "0") return { kind: "login", phase };
    const viewer = positive(data.uid);
    if (!viewer) return { kind: "invalid-response", phase };
    if (viewer !== accountId) return { kind: "session-changed", phase };
    return { kind: "data", data };
  }

  const capabilityURL = new URL("/plugin.php?id=tsdmapp%3Aapi&action=status", origin);
  return async function readOnlineMembers({
    accountId, scope = "members", page = 1,
  }: OnlineMembersQuery): Promise<OnlineMembersResult> {
    if (typeof accountId !== "string" || !positive(accountId) || scope !== "members" || !integer(page)) {
      return { kind: "invalid-input", phase: "input" };
    }
    const continuity = session();
    if (!continuity) return { kind: "login", phase: "input" };
    const capability = await read("capability", continuity, accountId, capabilityURL);
    if (capability.kind !== "data") return capability;
    const status = capability.data;
    if (!integer(status.api) || typeof status.version !== "string" || !status.version.trim() ||
      (status.online !== undefined && status.online !== 0 && status.online !== 1)) {
      return { kind: "invalid-response", phase: "capability" };
    }
    if (status.online !== 1) return { kind: "unavailable", phase: "capability" };
    const route = new URL("/plugin.php?id=tsdmapp%3Aapi&action=online&scope=members", origin);
    if (page > 1) route.searchParams.set("page", String(page));
    const list = await read("list", continuity, accountId, route);
    if (list.kind !== "data") return list;
    const data = list.data;
    if (data.type !== "online" || data.schema !== 79 || data.scope !== scope || data.page !== page) {
      return { kind: "invalid-response", phase: "list" };
    }
    const perPage = integer(data.perpage);
    const total = optionalNumber(data.total);
    const seeInvisible = optionalFlag(data.see_invisible);
    if (!perPage || total === undefined || seeInvisible === undefined || (data.has_more !== 0 && data.has_more !== 1)) {
      return { kind: "incomplete", phase: "list" };
    }
    const members = onlineMembers(data.members, seeInvisible);
    const counts = onlineCounts(data.counts, seeInvisible);
    const nextPage = data.has_more === 1 ? page + 1 : null;
    if (
      !members || !counts || members.length > perPage || (total !== null && total < members.length) ||
      (nextPage !== null && (!members.length || !Number.isSafeInteger(nextPage)))
    ) return { kind: "incomplete", phase: "list" };
    return { kind: "online-members", scope, accountId, page, perPage, nextPage, total, counts, seeInvisible, members };
  };
}
