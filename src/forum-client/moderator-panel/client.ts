import { panelAnnouncements } from "./settings/announcements.js";
import { panelRules, panelRecommendations } from "./settings/forum.js";
import { panelLog, panelNotes } from "./settings/records.js";
import { panelMembers, panelIpBans } from "./settings/members.js";
import { panelAccess } from "./settings/access.js";
import type {
  ModeratorDashboardResult,
  ModeratorPanelClient,
} from "./types.js";
import type {
  ModeratorDashboard,
  ModeratorPanelLoginForm,
  ModeratorPanelOptions,
  PanelFailure,
} from "./types.js";
import { panelRecycle } from "./recycle.js";
import { panelQueues } from "./queue.js";
import { panelReports } from "./reports.js";
import { panelSearch } from "./search.js";
import { record, rows } from "../activity-protocol.js";
import { nativeDashboard } from "./native-dashboard.js";
import type { NativeReadOptions } from "../types.js";
import { nativeIdentity } from "../account-forms.js";
import type { ActivitySession } from "../activity-client.js";
import {
  loginEvidence,
  panelDestination,
  panelHost,
  panelContext,
  panelRoute,
  panelIdentity,
  panelRefusal,
  type PanelOfferLogin,
} from "./protocol.js";

export function createModeratorPanelClient(
  options: ModeratorPanelOptions,
): ModeratorPanelClient {
  const host = panelHost(options);
  const logins = new WeakMap<
    ModeratorPanelLoginForm,
    {
      owner: ActivitySession;
      evidence: NonNullable<ReturnType<typeof loginEvidence>>;
      nativeOnly: boolean;
    }
  >();
  const dashboardUrl = panelRoute(host.origin, {
    action: "home",
    tsdmapp: "json",
    nodoc: "1",
  });
  const nativeDashboardUrl = panelRoute(host.origin, { action: "home" });
  const offerLogin: PanelOfferLogin = (url, owner, parsed, nativeOnly) => {
    const evidence = loginEvidence(parsed, url, nativeOnly ? url.searchParams.get("fid") ?? "0" : undefined);
    if (!evidence) return null;
    const form = Object.freeze({ forumId: evidence.forumId });
    logins.set(form, { owner, evidence, nativeOnly });
    return { kind: "panel-login", form };
  };
  const panel = panelContext(host, offerLogin);
  async function readDashboard(
    owner: ActivitySession | null,
    nativeOnly: boolean,
  ): Promise<ModeratorDashboardResult> {
    if (!owner) return { kind: "refused", code: "login" };
    const reply = nativeOnly
      ? await panel.readNative(nativeDashboardUrl, owner)
      : await panel.read(dashboardUrl, owner);
    if (reply.kind !== "response") return reply;
    if (nativeOnly) {
      const page = nativeDashboard(reply.parsed.doc, nativeDashboardUrl);
      return page ? { kind: "dashboard", page } : { kind: "invalid-response" };
    }
    const data = reply.parsed.data;
    if (
      reply.response.status !== 200 ||
      data?.ok !== 1 ||
      data?.type !== "modcp_home" ||
      data?.schema !== 39 ||
      data.uid === undefined
    )
      return { kind: "invalid-response" };
    const counts = record(data.counts);
    const forums = rows(data.forums);
    const notes = rows(data.notes);
    if (
      !counts ||
      !forums?.every((row) => row !== null) ||
      !notes?.every((row) => row !== null)
    )
      return { kind: "invalid-response" };
    return {
      kind: "dashboard",
      page: { counts, forums, notes, isModerator: data.ismoderator === 1 },
    };
  }
  async function login(
    form: ModeratorPanelLoginForm,
    password: string,
    confirmed: boolean,
  ): Promise<ModeratorDashboardResult> {
    if (confirmed !== true) return { kind: "not-confirmed" };
    const prepared = logins.get(form);
    if (!prepared) return { kind: "stale" };
    const { owner, evidence, nativeOnly } = prepared;
    if (!host.current(owner)) return { kind: "session-changed" };
    if (typeof password !== "string" || !password.length || (nativeOnly && /[\0\r\n]/.test(password)))
      return { kind: "invalid-input" };
    logins.delete(form);
    const fields = new URLSearchParams({
      formhash: evidence.token,
      fid: evidence.wireForumId,
      submit: "yes",
      login_panel: "yes",
      cppwd: password,
    });
    const reply = await host.request(evidence.url, owner, fields, true, true);
    if (reply.kind !== "response") return reply;
    const { response, parsed } = reply;
    const identity = panelIdentity(parsed, owner);
    if (identity === "refused") return { kind: "refused", code: "login" };
    if (identity) return { kind: "uncertain" };
    if (loginEvidence(parsed, evidence.url, nativeOnly ? evidence.forumId : undefined))
      return { kind: "refused", code: "panel-password" };
    const problem = panelRefusal(response, parsed);
    if (problem) return problem;
    const data = parsed.data;
    if (nativeOnly && data !== null) return { kind: "uncertain" };
    const nativeOpened = nativeOnly && response.status === 200 &&
      nativeIdentity(parsed.html, nativeDashboardUrl) === owner.memberId &&
      nativeDashboard(parsed.doc, nativeDashboardUrl) !== null;
    const destination =
      typeof data?.url === "string"
        ? [
            "home",
            "moderate",
            "thread",
            "report",
            "recyclebin",
            "recyclebinpost",
          ].some((action) =>
            panelDestination(data.url as string, evidence.url, action),
          )
        : false;
    if (
      (nativeOnly ? [301, 302, 303].includes(response.status) : response.status >= 300 && response.status < 400) ||
      response.redirect === "opaque" || nativeOpened ||
      (response.status === 200 &&
        (data?.type === "modcp_home" ||
          (data?.type === "result" &&
            data.schema === 13 &&
            data.kind === "redirect" &&
            destination)))
    ) {
      const verified = await readDashboard(owner, nativeOnly);
      return verified.kind === "dashboard"
        ? verified
        : verified.kind === "panel-login"
          ? { kind: "refused", code: "panel-login" }
          : { kind: "uncertain" };
    }
    return { kind: "uncertain" };
  }
  return {
    readDashboard: ({ representation }: NativeReadOptions = {}) => readDashboard(host.session(), representation === "native"),
    login,
    ...panelSearch(panel),
    ...panelReports(panel),
    ...panelQueues(panel),
    ...panelRecycle(panel),
    ...panelAccess(panel),
    ...panelMembers(panel),
    ...panelIpBans(panel),
    ...panelLog(panel),
    ...panelNotes(panel),
    ...panelRules(panel),
    ...panelRecommendations(panel),
    ...panelAnnouncements(panel),
  };
}
