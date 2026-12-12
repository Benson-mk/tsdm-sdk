import { nativeModeratorCommentInstalled } from "./native-moderator-comment-installed.mjs";
import { nativePostCommentInstalled } from "./native-post-comment-installed.mjs";
import { nativeExactNestedCommentInstalled } from "./native-exact-nested-comment-installed.mjs";
import { nativeNestedCommentResearch } from "./native-nested-comment-research.mjs";
import { nativeMentionsInstalled } from "./native-mentions-installed.mjs";
import { nativeFavoritesInstalled } from "./native-favorites-installed.mjs";
import { nativeOnlineRosterInstalled } from "./native-online-roster-installed.mjs";
import { nativeMemberProfileInstalled } from "./native-member-profile-installed.mjs";
import { nativeFriendsInstalled } from "./native-friends-installed.mjs";
import { nativeReportRoundtripInstalled } from "./native-report-roundtrip-installed.mjs";
import { nativeSingleRatingInstalled } from "./native-single-rating-installed.mjs";
import { modcpSplitReplyInstalled } from "./modcp-split-reply-installed.mjs";
import { modcpRegistrationInstalled } from "./modcp-registration-installed.mjs";
import { modcpPendingReplyInstalled } from "./modcp-pending-reply-installed.mjs";
import { modcpPendingThreadInstalled } from "./modcp-pending-thread-installed.mjs";
import { modcpAuthoredThreadInstalled } from "./modcp-authored-thread-installed.mjs";
import { modcpReportsInstalled } from "./modcp-reports-installed.mjs";
import { modcpThreadBinInstalled } from "./modcp-thread-bin-installed.mjs";
import { modcpPostBinInstalled } from "./modcp-post-bin-installed.mjs";
import { nativeUnarchiveProbe } from "./member-unarchive-research.mjs";
import { modcpExactRecycleInstalled } from "./modcp-exact-recycle-installed.mjs";
import { exerciseStockMemberCreditReward, stockCreditRewardRequest } from "./member-credit-reward-cases.mjs";
import { exerciseStockAdminReportReward, exerciseStockAdminReports, stockReportRequest } from "./admin-reports-live-cases.mjs";
import assert from "node:assert/strict";
import * as sdk from "tsdm-sdk";
import { exerciseCleanupOverlap } from "./account-cleanup-races.mjs";
import { exerciseNativeMemberDeletion } from "./member-clean-sdk-cases.mjs";
import { exerciseNativeOthersCleanup } from "./member-others-sdk-cases.mjs";
import { exerciseCombinedOthers } from "./member-others-combined-cases.mjs";
import { exerciseStockPostComments } from "./member-postcomments-live-cases.mjs";
import { exerciseStockMemberAvatar } from "./member-avatar-live-cases.mjs";
import { exerciseStockMemberRestrictions } from "./member-restrictions-live-cases.mjs";
import { exerciseStockMemberGroups } from "./member-groups-live-cases.mjs";
import { exerciseStockMemberCreditNotice, exerciseStockMemberCreditSet } from "./member-credit-set-cases.mjs";
import { exerciseStockAuthoredPosts, stockAuthoredPostsRequest } from "./member-authored-posts-live-cases.mjs";

const passwordField = "admin_" + "pass" + "word";
const attribute = (fragment, name) => fragment.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, "i"))?.[1];
const tags = (body, name) => [...body.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map(item => item[0]);
const input = (body, name) => tags(body, "input").find(tag => attribute(tag, "name") === name);
const findForm = (body, has) => [...body.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)].map(item => item[0]).find(has);

export async function accountCleanupBaseline({ origin, founder, member, observer, credentials, state, run, client, checkHeader, lab, scenario, loginApplicant }) {
  if (process.env.TSDM_NATIVE_STOCK_ONLINE_ROSTER === "1") {
    return nativeOnlineRosterInstalled({ origin, member, observer, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_MEMBER_PROFILE === "1") {
    return nativeMemberProfileInstalled({ origin, founder, observer, loginApplicant, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_FRIENDS === "1") {
    return nativeFriendsInstalled({ origin, member, observer, loginApplicant, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_FAVORITES === "1") {
    return nativeFavoritesInstalled({ origin, member, observer, loginApplicant, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_MENTIONS === "1") {
    return nativeMentionsInstalled({ origin, member, observer, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_SINGLE_RATING === "1") return nativeSingleRatingInstalled({ origin, member, observer, founder, state });
  if (process.env.TSDM_NATIVE_STOCK_MODCP_EXACT_RECYCLE === "1") return modcpExactRecycleInstalled({ origin, founder, credentials, state });
  if (process.env.TSDM_NATIVE_STOCK_MODCP_POST_BIN === "1") return modcpPostBinInstalled({ founder, credentials, state });
  if (process.env.TSDM_NATIVE_STOCK_MODCP_THREAD_BIN === "1") return modcpThreadBinInstalled({ founder, credentials, state });
  if (process.env.TSDM_NATIVE_STOCK_MODERATOR_COMMENT === "1") {
    return nativeModeratorCommentInstalled({ origin, founder, member, observer, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_POST_COMMENT === "1") {
    if (process.env.TSDM_NATIVE_EXACT_NESTED_COMMENT === "1") {
      return nativeExactNestedCommentInstalled({ origin, member, observer, state, run, lab });
    }
    if (process.env.TSDM_NATIVE_STOCK_NESTED_COMMENT === "1") {
      return nativeNestedCommentResearch({ origin, member, observer, state });
    }
    return nativePostCommentInstalled({ origin, founder, member, observer, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_REPORT_ROUNDTRIP === "1") {
    return nativeReportRoundtripInstalled({ origin, founder, member, observer, credentials, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_MODCP_REPORTS === "1") {
    return modcpReportsInstalled({ origin, founder, member, observer, credentials, state, checkHeader });
  }
  if (process.env.TSDM_NATIVE_STOCK_MODCP_AUTHORED_THREAD === "1") {
    return modcpAuthoredThreadInstalled({ origin, founder, member, credentials, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_MODCP_PENDING_THREAD === "1") {
    return modcpPendingThreadInstalled({ origin, founder, observer, credentials, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_MODCP_PENDING_REPLY === "1") {
    return modcpPendingReplyInstalled({ origin, founder, observer, credentials, state });
  }
  if (process.env.TSDM_NATIVE_STOCK_MODCP_REGISTRATION === "1") {
    return modcpRegistrationInstalled({ origin, founder, observer, credentials, state, loginApplicant });
  }
  if (process.env.TSDM_NATIVE_STOCK_MODCP_SPLIT_REPLY === "1") {
    return modcpSplitReplyInstalled({ origin, founder, observer, credentials, state });
  }
  const trace = [], snapshots = {};
  function actionName(url) {
    const platform = url.searchParams.get("platform");
    const embedded = platform?.split("?");
    if (embedded?.length === 2) {
      assert.equal(url.searchParams.get("app"), "admin");
      assert.equal(url.searchParams.has("action"), false);
      assert.match(embedded[0], /^[a-z0-9_]+$/);
      return new URLSearchParams(embedded[1]).get("action");
    }
    return url.searchParams.get("action");
  }
  async function admin(path, options = {}) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/admin.php");
    const response = await founder.request(url.href, options);
    trace.push({ method: options.method ?? "GET", path: url.pathname, action: actionName(url),
      operation: url.searchParams.get("operation"), status: response.status });
    assert.ok([200, 302, 503].includes(response.status));
    return response;
  }
  function action(form, operation) {
    const tag = tags(form, "form")[0];
    assert.equal(attribute(tag, "method")?.toLowerCase(), "post");
    const raw = attribute(tag, "action")?.replaceAll("&amp;", "&");
    assert.ok(raw);
    const url = new URL(raw, origin + "/admin.php");
    if (operation) {
      assert.equal(actionName(url), "members");
      assert.equal(url.searchParams.get("operation"), operation);
    }
    return url;
  }
  const hidden = form => new URLSearchParams(tags(form, "input").filter(tag => attribute(tag, "type") === "hidden")
    .map(tag => [attribute(tag, "name"), attribute(tag, "value") ?? ""]));
  async function verifyUnread(jar, uid, snapshot) {
    const found = await client(jar, String(uid)).pollUnreadNotices({ since: 0, coverage: "account", policy: "native-quiet-required" });
    const expected = snapshot.notices.filter(row => row.uid === uid && row.new === 1).map(row => row.id).sort();
    assert.equal(found.accountCoverage, "exhausted");
    assert.deepEqual(found.rows.map(row => row.id).sort(), expected);
    assert.equal(found.forumUnreadCount, expected.length);
    await checkHeader(jar, snapshot.prompts.find(row => row.uid === uid).newprompt);
    return { uid, sdkUnread: found.forumUnreadCount, aggregate: snapshot.prompts.find(row => row.uid === uid).newprompt };
  }
  const sdkTrace = [];
  const combinedCase = process.env.TSDM_NATIVE_ACP_SDK_COMBINED;
  const groupsCase = process.env.TSDM_NATIVE_ACP_SDK_GROUPS === "1";
  const creditSetCase = process.env.TSDM_NATIVE_ACP_SDK_CREDIT_SET === "1";
  const creditNoticeCase = process.env.TSDM_NATIVE_ACP_SDK_CREDIT_SET_NOTICE === "1";
  let creditAppAttempts = 0;
  let finishAdminSession;
  let executeSdkDeletion;
  let executeSdkOthers;
  let executeSdkCombined;
  let executeSdkGroups;
  let executeSdkPostComments;
  const postCommentsCase = process.env.TSDM_NATIVE_ACP_SDK_POSTCOMMENTS === "1";
  const authoredPostsCase = process.env.TSDM_NATIVE_ACP_SDK_AUTHORED_POSTS === "1";
  let executeSdkAuthoredPosts;
  let authoredRouteViolations = 0;
  let authoredAppAttempts = 0;
  let executeSdkAvatar;
  const avatarMode = process.env.TSDM_NATIVE_ACP_SDK_AVATAR;
  let executeSdkRestrictions;
  let observeSdkProfileRestriction;
  const restrictionsCase = process.env.TSDM_NATIVE_ACP_SDK_RESTRICTIONS === "1";
  let executeSdkCreditSet;
  const rewardCase = process.env.TSDM_NATIVE_ACP_SDK_CREDIT_REWARD === "1";
  let rewardAppAttempts = 0;
  let rewardRouteViolations = 0;
  let executeSdkReward;
  const reportCase = process.env.TSDM_NATIVE_ACP_SDK_REPORTS === "1";
  const reportRewardCase = process.env.TSDM_NATIVE_ACP_SDK_REPORT_REWARD === "1";
  let reportAppAttempts = 0;
  let reportRouteViolations = 0;
  let executeSdkReports;
  const sdkSessionState = {};
  const noticeWatchers = () => [member, observer].map((jar, index) => {
    const noticeClient = client(jar, String(index + 2));
    return {
      poll: () => noticeClient.pollUnreadNotices({ since: 0, coverage: "account", policy: "native-quiet-required" }),
      checkHeader: (count, pmCount) => checkHeader(jar, count, null, pmCount),
    };
  });
  if (process.env.TSDM_NATIVE_ACP_SDK_SESSION === "1") {
    if (avatarMode !== undefined) state("seed-native-avatar", avatarMode);
    const sharedCookie = process.env.TSDM_NATIVE_ACP_SHARED_COOKIE === "1";
    if (process.env.TSDM_NATIVE_ACP_IDENTIFIED_AVATAR === "1") state("enable-identified-avatar");
    assert.equal(typeof sdk.createNativeAdminClient, "function", "The installed SDK must export the native ACP session client");
    const memberId = "1";
    const panelOrigin = "https://forum.test";
    let issuedForFounder;
    let deleteAlteration;
    let othersAlteration;
    let restrictionsAlteration;
    let postCommentsAlteration;
    let wrongStaticFrameMember = false;
    let dropCreditResponse = false;
    const panel = sdk.createNativeAdminClient({ origin: panelOrigin, session: () => ({ memberId, continuity: "disposable-acp" }),
      separateAdminCookieBound(session) {
        const cookie = founder.cookieWithSuffix("_adminauth");
        return session.memberId === memberId && (cookie === undefined || cookie === issuedForFounder);
      }, transport: {
      async request(destination, request) {
        const address = new URL(destination);
        let authored;
        if (authoredPostsCase) {
          if (/tsdmapp/i.test(decodeURIComponent(address.href)) ||
              [...address.searchParams.keys()].some(key => /^(?:tsdmv|tsdmform|nodoc)$/i.test(key))) {
            authoredAppAttempts++;
            throw new Error("App request during native authored-post inventory");
          }
          try { authored = stockAuthoredPostsRequest(address, request); }
          catch (error) { authoredRouteViolations++; throw error; }
        }
        if (creditSetCase && /tsdmapp/i.test(decodeURIComponent(address.href))) {
          creditAppAttempts++;
          throw new Error("Attempted TSDMApp request during the stock credit replay");
        }
        let report;
        if (reportCase) {
          if (/tsdmapp/i.test(decodeURIComponent(address.href))) {
            reportAppAttempts++;
            throw new Error("Attempted TSDMApp request during the stock report replay");
          }
          try { report = stockReportRequest(address, request, reportRewardCase); }
          catch (error) { reportRouteViolations++; throw error; }
        }
        let reward;
        if (rewardCase) {
          if (/tsdmapp/i.test(decodeURIComponent(address.href))) {
            rewardAppAttempts++;
            throw new Error("Attempted TSDMApp request during the stock reward replay");
          }
          try { reward = stockCreditRewardRequest(address, request); }
          catch (error) { rewardRouteViolations++; throw error; }
        }
        const action = actionName(address);
        const operation = address.searchParams.get("operation");
        const avatarAsset = avatarMode !== undefined && /^\/data\/avatar\/(?:noavatar\.svg|000\/00\/00\/0[23]_avatar_middle\.jpg)$/.test(address.pathname);
        let postCommentSearch;
        let postCommentDelete;
        if (action === "postcomment" && request.method === "POST") {
          assert.ok(postCommentsCase);
          const fields = new URLSearchParams(request.body);
          if (fields.has("searchsubmit")) {
            postCommentSearch = { uid: fields.get("authorid"), page: fields.get("page"), pageSize: fields.get("perpage"),
              detail: fields.get("detail"), since: fields.get("starttime"), until: fields.get("endtime") };
            assert.deepEqual({ ...postCommentSearch, page: undefined }, { uid: "2", page: undefined, pageSize: "20", detail: "1", since: "0", until: "0" });
            assert.ok(!fields.has("postcommentsubmit"));
          } else {
            assert.ok(fields.has("postcommentsubmit"));
            postCommentDelete = { ids: fields.getAll("delete[]"), cids: fields.get("cids") };
            assert.equal(postCommentDelete.cids, "");
          }
        }
        assert.equal(request.effect, authored?.kind !== "search" && !postCommentSearch && !avatarAsset && !["/home.php", "/forum.php"].includes(address.pathname));
        if (avatarAsset) {
          assert.equal(request.method, "GET");
          assert.equal(request.headers.Accept, "image/*");
        }
        assert.equal(address.origin, panelOrigin);
        assert.ok(avatarAsset || (address.pathname === "/forum.php" ? groupsCase : ["/admin.php", "/home.php", "/index.php"].includes(address.pathname)));
        assert.ok([...address.searchParams.keys()].every(key => !/^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i.test(key)));
        assert.ok(!address.searchParams.has("app") || address.searchParams.get("app") === "admin");
        if (address.pathname === "/home.php") {
          assert.equal(address.searchParams.get("mod"), "spacecp");
          assert.equal(request.method, "GET");
        }
        if (address.pathname === "/forum.php") {
          assert.equal(address.search, "");
          assert.equal(request.method, "GET");
        }
        assert.equal(request.fresh, true);
        assert.equal(request.session.memberId, memberId);
        let othersCleanup;
        let restrictionChange;
        let avatarReset;
        let groupEdit;
        let creditTarget;
        let creditSet;
        if (creditSetCase && action === "members") {
          const embedded = address.searchParams.get("platform")?.split("?")[1];
          const params = embedded ? new URLSearchParams(embedded + "&" + address.search.slice(1)) : address.searchParams;
          assert.equal(params.get("operation"), "credit");
          const uid = params.get("uid");
          const username = params.get("username");
          assert.ok(uid === "2" && username === null || uid === null && username === "labmember");
          creditTarget = uid ? { uid } : { username };
          if (request.method === "POST") {
            assert.equal(uid, "2");
            const fields = new URLSearchParams(request.body);
            assert.ok(fields.get("creditsubmit"));
            assert.match(fields.get("formhash"), /^[a-f0-9]{8}$/);
            creditSet = { uid, fields: [...fields.keys()].sort(),
              changed: [...fields].filter(([key]) => key.startsWith("extcreditsnew[")), notify: fields.get("reasonnotify") };
            if (creditNoticeCase) creditSet.reason = fields.get("reason");
          }
        }
        if (request.method === "POST" && operation === "group") {
          assert.ok(groupsCase);
          const fields = new URLSearchParams(request.body);
          groupEdit = { uid: address.searchParams.get("uid"), group: fields.get("groupidnew"),
            expiryDate: fields.get("expirydatenew"), extendedSet: fields.getAll("extgroupidsnew[]") };
        }
        if (request.method === "POST" && action === "members" && operation === "ban") {
          const fields = new URLSearchParams(request.body);
          const mutation = { uid: fields.get("uid"), username: fields.get("username"), ban: fields.get("bannew"),
            clear: [...fields].filter(([key]) => key.startsWith("clear")) };
          assert.equal(mutation.uid, "2");
          assert.equal(mutation.username, "labmember");
          if (avatarMode !== undefined) {
            assert.deepEqual(mutation.clear, [["clear[avatar]", "avatar"]]);
            avatarReset = mutation;
          } else if (restrictionsCase) {
            assert.deepEqual(mutation.clear, []);
            restrictionChange = { ...mutation, days: fields.get("banexpirynew") };
          } else {
            othersCleanup = mutation;
            assert.deepEqual(othersCleanup.clear, [["clear[others]", "others"]]);
            if (combinedCase) othersCleanup.days = fields.get("banexpirynew");
            else assert.equal(othersCleanup.ban, "");
            assert.equal(sdkTrace.filter(row => row.othersCleanup).length, 0);
          }
        }
        let result;
        try {
          result = await founder.request(address.pathname + address.search, {
            ...request, headers: { ...request.headers, host: address.host }, referer: panelOrigin + "/",
          });
        } catch (error) {
          sdkTrace.push({ method: request.method, path: address.pathname, transportFailure: error.code ?? error.name });
          throw error;
        }
        if (request.method === "POST" && request.effect && address.pathname === "/admin.php" &&
            new URLSearchParams(request.body).get("admin_type") === memberId && result.status === 302) {
          issuedForFounder = (result.headers["set-cookie"] ?? []).find(cookie => /^[^=]+_adminauth=[^;]+;/.test(cookie))?.split(";", 1)[0];
        }
        if (action === "logout") {
          issuedForFounder = undefined;
          sdkSessionState.afterLogoutResponse = state("observe-acp-session");
        }
        let frame;
        if (address.pathname === "/admin.php" && result.status === 200) {
          const info = result.body.match(/<div\b[^>]*id="frameuinfo"[^>]*>[\s\S]*?<p class="btnlink">/)?.[0] ?? "";
          const avatar = tags(info, "img").find(tag => attribute(tag, "class")?.split(/\s+/).includes("user_avatar"));
          const rawAvatar = avatar && (attribute(avatar, "src") ?? attribute(avatar, "data-src"));
          const src = rawAvatar ? new URL(rawAvatar.replaceAll("&amp;", "&"), panelOrigin) : null;
          frame = { loginForm: Boolean(input(result.body, passwordField)),
            accountSelector: tags(result.body, "select").some(tag => attribute(tag, "name") === "admin_type"),
            info: Boolean(info),
            avatarClass: avatar && attribute(avatar, "class"), avatarUid: avatar && attribute(avatar, "data-uid"),
            srcAttribute: Boolean(avatar && attribute(avatar, "src")), dataSrcAttribute: Boolean(avatar && attribute(avatar, "data-src")),
            srcSameOrigin: src?.origin === panelOrigin, srcPath: src?.pathname, srcUid: src?.searchParams.get("uid"),
            menu: /id="frameuinfo_menu"/.test(result.body), logout: /class="dzlogout y"/.test(result.body), navigation: /id="leftmenu"/.test(result.body), iframe: /id="main"/.test(result.body) };
        }
        let memberCleanup;
        if (request.method === "POST" && action === "members" && operation === "clean") {
          const fields = new URLSearchParams(request.body);
          memberCleanup = { selected: fields.getAll("uidarray[]"), confirm: fields.has("confirmed"),
            includeUCenter: fields.has("includeuc"), includePosts: fields.has("includepost") };
          assert.ok(!fields.has("deleteall"));
        }
        let body = result.body;
        if (wrongStaticFrameMember && frame?.info) {
          const modified = body.replace(/(<div id="frameuinfo"[\s\S]*?<img\b[^>]*data-src="[^"\s]*\/data\/avatar\/000\/00\/00\/)01_avatar_middle\.jpg/, (_, prefix) => `${prefix}02_avatar_middle.jpg`);
          assert.notEqual(modified, body);
          body = modified;
        }
        if (deleteAlteration && action === "members") {
          if (operation === "search") {
            if (deleteAlteration === "different-action") {
              body = body.replace(/(<form\b[^>]*action="[^"]*?operation=)clean/, "$1search");
            } else if (deleteAlteration === "disabled-uid") {
              body = body.replace(/(<input\b[^>]*name="uidarray\[\]"[^>]*value="2")/, "$1 disabled");
            } else if (deleteAlteration === "wrong-profile") {
              body = body.replace(/(<a href="home\.php\?mod=space&uid=)2(" target="_blank">2<\/a>)/, (_, start, end) => `${start}99${end}`);
            }
          } else if (memberCleanup && !memberCleanup.confirm && deleteAlteration === "wrong-confirmation-uid") {
            body = body.replace(/(<input\b[^>]*name="uidarray\[\]"[^>]*value=")2"/, (_, start) => `${start}99"`);
          }
        }
        if (othersAlteration && othersAlteration !== "lost-write-response" && request.method === "GET" && action === "members") {
          let substitute;
          if (operation === "group" && othersAlteration === "role-unselected") {
            substitute = body.replace(/(<select\b[^>]*id="adminidnew"[^>]*>[\s\S]*?)<option value="1" selected/, '$1<option value="1"');
          } else if (operation === "group" && othersAlteration === "role-wrong-identity") {
            substitute = body.replace(/(operation=edit(?:&amp;|&)uid=)1(?=["&])/, (_, start) => `${start}3`);
          } else if (operation === "ban" && ["others-disabled", "others-preselected"].includes(othersAlteration)) {
            substitute = body.replace(/(name="clear\[others\]")/, `$1 ${othersAlteration === "others-disabled" ? "disabled" : "checked"}`);
          } else if (operation === "ban" && ["others-duplicated", "others-unoffered"].includes(othersAlteration)) {
            substitute = body.replace(/<input\b[^>]*name="clear\[others\]"[^>]*>/, matched => othersAlteration === "others-duplicated" ? matched.repeat(2) : "");
          } else if (operation === "ban" && othersAlteration === "combined-target-changed") {
            substitute = body.replace(/(: )(?:Normal Status|Mute User)(?=<\/span>)/, "$1Lock User");
          } else if (operation === "group" && address.searchParams.get("uid") === "2" && othersAlteration === "combined-expiry-changed") {
            substitute = body.replace(/<input\b[^>]*name="expirydatenew"[^>]*>/, control =>
              control.replace(/\bvalue="[^"]*"/, 'value="2099-1-2"'));
          } else if (operation === "ban" && othersAlteration === "target-locked") {
            substitute = body.replace(/(: )Normal Status(?=<\/span>)/, "$1Lock User");
          }
          if (substitute !== undefined) {
            assert.notEqual(substitute, body, `The ${othersAlteration} fixture must change the served control`);
            body = substitute;
          }
        }
        if (restrictionsAlteration === "expired-group-view" && operation === "group" && address.searchParams.get("uid") === "2") {
          const modified = body.replace(/<input\b[^>]*name="expirydatenew"[^>]*>/, control =>
            control.replace(/\bvalue="[^"]*"/, 'value="2099-1-2"'));
          assert.notEqual(modified, body);
          body = modified;
        }
        const lostResponse = Boolean((othersCleanup && othersAlteration === "lost-write-response") ||
          (restrictionChange && restrictionsAlteration === "lost-write-response") ||
          (postCommentDelete && postCommentsAlteration === "lost-delete-response") || (creditSet && dropCreditResponse));
        if (creditSet) dropCreditResponse = false;
        sdkTrace.push({ method: request.method, effect: request.effect, path: address.pathname, action, operation, authored,
          status: result.status, frame, memberCleanup, othersCleanup, groupEdit, restrictionChange, avatarReset, postCommentSearch, postCommentDelete, creditTarget, creditSet, report, reward, ...(lostResponse ? { lostResponse } : {}) });
        if (lostResponse) throw new Error("Discarded disposable forum response after submission");
        const headers = Object.fromEntries(Object.entries(result.headers).filter(([, value]) => typeof value === "string"));
        return { status: result.status, url: address.href, body, headers,
          contentType: headers["content-type"] ?? "", redirect: headers.location ? "opaque" : "none" };
      },
    } });
    sdkSessionState.before = state("observe-acp-session");
    assert.equal(sdkSessionState.before.requiresForumAuth, sharedCookie);
    assert.ok(founder.cookieWithSuffix("_auth"));
    assert.equal(Boolean(founder.cookieWithSuffix("_adminauth")), false);
    const offer = await panel.readNativeAdminSession(panelOrigin + "/admin.php");
    assert.equal(offer.kind, "native-admin-login", JSON.stringify({ offer, sdkTrace }));
    assert.equal(offer.memberId, memberId);
    sdkSessionState.afterOffer = state("observe-acp-session");
    assert.deepEqual(sdkSessionState.before.errorCounts, []);
    assert.equal(sdkTrace.find(row => row.frame?.loginForm)?.frame.accountSelector, !sharedCookie, JSON.stringify(sdkTrace));
    assert.deepEqual(sdkSessionState.afterOffer.errorCounts, sharedCookie ? [0] : [], JSON.stringify(sdkTrace));
    const preApproval = sdkTrace.length;
    const login = { ["pass" + "word"]: credentials.key };
    assert.equal((await panel.openNativeAdminSession(offer, login, false)).kind, "not-confirmed");
    assert.equal(sdkTrace.length, preApproval);
    const grant = await panel.openNativeAdminSession(offer, login, true);
    assert.equal(grant.kind, "native-admin-access", JSON.stringify({ grant, sdkTrace }));
    assert.equal(grant.memberId, memberId);
    sdkSessionState.afterLogin = state("observe-acp-session");
    assert.deepEqual(sdkSessionState.afterLogin.errorCounts, [-1]);
    assert.equal(Boolean(founder.cookieWithSuffix("_adminauth")), !sharedCookie);
    assert.equal(sdkTrace.filter(row => row.method === "POST").length, 1);
    if (avatarMode === "1") {
      wrongStaticFrameMember = true;
      try {
        const mismatched = await panel.readNativeAdminAccess(panelOrigin + "/admin.php");
        assert.equal(mismatched.kind, "invalid-response");
        assert.equal(sdkTrace.filter(row => row.method === "POST").length, 1);
      } finally {
        wrongStaticFrameMember = false;
      }
    }
    if (process.env.TSDM_NATIVE_ACP_SDK_OTHERS === "1") {
      executeSdkOthers = () => exerciseNativeOthersCleanup({ panel, access: grant, state, requests: () => sdkTrace,
        alter: shape => { othersAlteration = shape; } });
    }
    if (combinedCase) {
      executeSdkCombined = () => exerciseCombinedOthers({ panel, access: grant, state, requests: () => sdkTrace,
        alter: shape => { othersAlteration = shape; }, scenario: combinedCase });
    }
    if (postCommentsCase) executeSdkPostComments = () => exerciseStockPostComments({ panel, access: grant, state,
      requests: () => sdkTrace, alter: value => { postCommentsAlteration = value; } });
    if (authoredPostsCase) executeSdkAuthoredPosts = () => exerciseStockAuthoredPosts({ panel, access: grant, state, requests: () => sdkTrace });
    if (avatarMode !== undefined) executeSdkAvatar = () => exerciseStockMemberAvatar({ panel, access: grant, state, observer,
      requests: () => sdkTrace, mode: avatarMode });
    observeSdkProfileRestriction = () => panel.readNativeAdminMemberRestriction(grant, "2");
    if (restrictionsCase) executeSdkRestrictions = () => exerciseStockMemberRestrictions({ panel, access: grant, state,
      requests: () => sdkTrace, alter: value => { restrictionsAlteration = value; } });
    if (reportCase) {
      const inputs = { panel, access: grant, state, requests: () => sdkTrace };
      executeSdkReports = reportRewardCase ?
        () => exerciseStockAdminReportReward({ ...inputs, watchers: noticeWatchers() }) :
        () => exerciseStockAdminReports(inputs);
    }
    if (rewardCase) executeSdkReward = () => exerciseStockMemberCreditReward({ panel, access: grant, state, requests: () => sdkTrace });
    if (creditSetCase) {
      const requestLog = () => sdkTrace;
      executeSdkCreditSet = creditNoticeCase ?
        () => exerciseStockMemberCreditNotice({ panel, access: grant, state, requests: requestLog, watchers: noticeWatchers() }) :
        () => exerciseStockMemberCreditSet({ panel, access: grant, state,
          requests: requestLog, dropNextResponse: () => { dropCreditResponse = true; } });
    }
    if (groupsCase) executeSdkGroups = () => exerciseStockMemberGroups({ panel, access: grant, state, requests: () => sdkTrace });
    if (process.env.TSDM_NATIVE_ACP_SDK_DELETE === "1") {
      executeSdkDeletion = subjects => exerciseNativeMemberDeletion({ client: panel, access: grant, subjects, state, requests: () => sdkTrace,
        alter: shape => { deleteAlteration = shape; } });
    }
    finishAdminSession = async () => {
      const before = sdkTrace.length;
      assert.equal((await panel.closeNativeAdminSession(grant, false)).kind, "not-confirmed");
      assert.equal(sdkTrace.length, before);
      assert.deepEqual(await panel.closeNativeAdminSession(grant, true), { kind: "native-admin-closed", memberId }, JSON.stringify(sdkTrace));
      assert.equal(sdkTrace.filter(row => row.method === "GET" && row.effect && row.action === "logout").length, 1);
      assert.deepEqual(sdkSessionState.afterLogoutResponse.errorCounts, []);
      assert.equal(Boolean(founder.cookieWithSuffix("_adminauth")), false);
      assert.ok(founder.cookieWithSuffix("_auth"));
      assert.equal((await panel.readNativeAdminAccess(panelOrigin + "/admin.php")).kind, "refused");
      sdkSessionState.afterLogout = state("observe-acp-session");
      assert.deepEqual(sdkSessionState.afterLogout.errorCounts, sharedCookie ? [0] : []);
    };
  } else {
    const start = await admin("/admin.php");
    const login = findForm(start.body, form => Boolean(input(form, passwordField)));
    assert.ok(login, "Native ACP must serve a login form to the signed-in founder");
    const loginFields = hidden(login);
    assert.equal(loginFields.get("frames"), "yes");
    assert.match(loginFields.get("formhash"), /^[a-f0-9]{8}$/);
    loginFields.set("admin_type", "1");
    loginFields.set("admin_username", "");
    loginFields.set(passwordField, credentials.key);
    loginFields.set("admin_questionid", "0");
    loginFields.set("admin_answer", "");
    await admin(action(login), { method: "POST", body: loginFields.toString() });
  }

  if (executeSdkAuthoredPosts) {
    assert.equal(scenario, "baseline");
    const authoredPosts = await executeSdkAuthoredPosts();
    await finishAdminSession();
    assert.equal(authoredAppAttempts, 0);
    assert.equal(authoredRouteViolations, 0);
    return { trace, sdkTrace, sdkSessionState, authoredPosts: { ...authoredPosts, appAttempts: authoredAppAttempts, routeViolations: authoredRouteViolations } };
  }
  if (executeSdkReports) {
    assert.equal(scenario, "baseline");
    const reports = await executeSdkReports();
    await finishAdminSession();
    assert.equal(reportAppAttempts, 0);
    assert.equal(reportRouteViolations, 0);
    return { trace, sdkTrace, sdkSessionState, reports: { ...reports, appAttempts: reportAppAttempts, routeViolations: reportRouteViolations } };
  }
  if (executeSdkReward) {
    assert.equal(scenario, "baseline");
    const reward = await executeSdkReward();
    await finishAdminSession();
    assert.equal(rewardAppAttempts, 0);
    assert.equal(rewardRouteViolations, 0);
    return { trace, sdkTrace, sdkSessionState, reward: { ...reward, appAttempts: rewardAppAttempts, routeViolations: rewardRouteViolations } };
  }
  if (executeSdkCreditSet) {
    assert.equal(scenario, "baseline");
    const creditSet = await executeSdkCreditSet();
    await finishAdminSession();
    assert.equal(creditAppAttempts, 0);
    return { trace, sdkTrace, sdkSessionState, creditSet: { ...creditSet, appAttempts: creditAppAttempts } };
  }

  if (["1", "profile-collision"].includes(process.env.TSDM_NATIVE_ACP_RESEARCH_UNARCHIVE)) {
    assert.equal(typeof finishAdminSession, "function");
    const unarchiveResearch = await nativeUnarchiveProbe({ origin, founder, state });
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, unarchiveResearch };
  }
  const banPath = "/admin.php?action=members&operation=ban&uid=2";
  const profileMode = process.env.TSDM_NATIVE_ACP_RESEARCH_PROFILE;
  if (profileMode) {
    assert.ok(["stock", "default"].includes(profileMode));
    state("seed-stock-profile-reset", profileMode);
    const before = state("observe-stock-profile-reset");
    const memberBefore = await observeSdkProfileRestriction();
    assert.equal(memberBefore.kind, "native-admin-member-restriction");
    assert.equal(memberBefore.ban, "");
    assert.ok(memberBefore.cleanupOffers.find(item => item.value === "profile"));
    assert.equal(before.profiles.length, 2);
    assert.equal(before.forum.length, 2);
    assert.equal(before.home.length, 2);
    const offered = await admin(banPath);
    const form = findForm(offered.body, form => Boolean(input(form, "clear[profile]")));
    assert.ok(form);
    assert.equal(attribute(input(form, "username"), "value"), "labmember");
    assert.equal(attribute(input(form, "clear[profile]"), "value"), "profile");
    const fields = hidden(form);
    fields.set("uid", "2");
    fields.set("username", "labmember");
    fields.set("bannew", "");
    fields.set("banexpirynew", "0");
    fields.set("reason", "Disposable native profile reset");
    fields.set("clear[profile]", "profile");
    fields.set("bansubmit", "true");
    const url = action(form, "ban");
    const response = await founder.request(url.href, { method: "POST", body: fields.toString() });
    trace.push({ method: "POST", path: url.pathname, action: actionName(url), operation: "ban", status: response.status });
    const after = state("observe-stock-profile-reset");
    const memberAfter = await observeSdkProfileRestriction();
    const receipt = /User profile updated successfully/.test(response.body);
    const databaseError = /database error|SQL error/i.test(response.body);
    const jsonError = /CONSTRAINT.*(?:fields|profile)|fields.*default value/i.test(response.body);
    assert.equal(memberAfter.kind, "native-admin-member-restriction");
    assert.equal(memberAfter.ban, "");
    assert.deepEqual(after.members, before.members);
    assert.deepEqual(after.history, [...before.history, { uid: 2, operatorid: 1, action: 10, reason: "Disposable native profile reset" }]);
    assert.deepEqual(after.profiles.find(row => row.uid === 3), before.profiles.find(row => row.uid === 3));
    const profile = after.profiles.find(row => row.uid === 2) ?? null;
    assert.deepEqual(after.forum[1], before.forum[1]);
    assert.deepEqual(after.home[1], before.home[1]);
    if (profileMode === "stock") {
      assert.equal(response.status, 503);
      assert.equal(databaseError, true);
      assert.equal(receipt, false);
      assert.equal(profile, null);
      assert.deepEqual(after.forum[0], before.forum[0]);
      assert.deepEqual(after.home[0], before.home[0]);
    } else {
      assert.equal(response.status, 200);
      assert.equal(receipt, true);
      assert.deepEqual(profile, { uid: 2, realname: "", bio: "", field1: "", fields: "{}" });
      assert.deepEqual(after.forum[0], { uid: 2, customstatus: "", sightml: "" });
      assert.deepEqual(after.home[0], { uid: 2, spacename: "", spacedescription: "" });
    }
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, profileResetResearch: { mode: profileMode, before, after, profile, receipt, databaseError, jsonError } };
  }
  const multiple = executeSdkDeletion && process.env.TSDM_NATIVE_ACP_SDK_DELETE_MULTIPLE === "1";
  const subjects = scenario === "deletion-two-subjects" || multiple ? [2, 3] : [2];
  const expected = (before, selected = subjects) => before.notices.filter(row => !selected.includes(row.uid) && !selected.includes(row.authorid));
  function requireSuccess(response, path) {
    assert.equal(response.status, 200);
    assert.match(response.body, path === "ban" ? /User profile updated successfully/ : new RegExp(`${subjects.length} eligible users were successfully deleted`));
  }
  async function prepareBan() {
    const offeredBan = await admin(banPath);
    const banForm = findForm(offeredBan.body, form => Boolean(input(form, "clear[others]")));
    assert.ok(banForm, "The founder's native ban form must offer Others");
    assert.equal(attribute(input(banForm, "username"), "value"), "labmember");
    assert.equal(attribute(input(banForm, "clear[others]"), "value"), "others");
    const banFields = hidden(banForm);
    banFields.set("username", "labmember");
    banFields.set("bannew", "");
    banFields.set("reason", "Disposable native notice cleanup");
    banFields.set("clear[others]", "others");
    banFields.set("bansubmit", "true");
    return () => admin(action(banForm, "ban"), { method: "POST", body: banFields.toString() });
  }
  async function prepareDeletion() {
    const before = state("observe");
    const query = subjects.length === 1 ? "username=labmember" : "uid=2%2C3";
    const search = await admin("/admin.php?action=members&operation=search&submit=yes&" + query);
    const deletionForm = findForm(search.body, form => Boolean(input(form, "uidarray[]") && input(form, "deletesubmit")));
    assert.ok(deletionForm, "The exact-member result must offer a native delete control");
    const choices = tags(deletionForm, "input").filter(tag => attribute(tag, "name") === "uidarray[]");
    const subjectStrings = subjects.map(String);
    assert.deepEqual(choices.map(tag => attribute(tag, "value")).sort(), subjectStrings);
    const selected = hidden(deletionForm);
    for (const id of subjectStrings) selected.append("uidarray[]", id);
    selected.set("deletesubmit", attribute(input(deletionForm, "deletesubmit"), "value") ?? "true");
    const confirmation = await admin(action(deletionForm, "clean"), { method: "POST", body: selected.toString() });
    const confirmForm = findForm(confirmation.body, form => Boolean(input(form, "confirmed")));
    assert.ok(confirmForm, "Member deletion must show its separate confirmation");
    const confirmed = hidden(confirmForm);
    assert.deepEqual(confirmed.getAll("uidarray[]").sort(), subjectStrings);
    assert.deepEqual(state("observe"), before);
    confirmed.set("confirmed", attribute(input(confirmForm, "confirmed"), "value") ?? "yes");
    return () => admin(action(confirmForm, "clean"), { method: "POST", body: confirmed.toString() });
  }
  async function confirmMemberAbsent() {
    for (const subject of subjects) {
      const absent = await admin(banPath.replace(/uid=2$/, `uid=${subject}`));
      assert.equal(absent.status, 200);
      assert.doesNotMatch(absent.body, /name="clear\[others\]"/);
    }
  }
  async function readAll(snapshot) {
    const observations = [];
    for (const [jar, uid] of [[founder, 1], [member, 2], [observer, 3]]) {
      if (snapshot.prompts.some(row => row.uid === uid)) observations.push(await verifyUnread(jar, uid, snapshot));
    }
    return observations;
  }
  if (scenario !== "baseline") {
    const result = await exerciseCleanupOverlap({ scenario, lab, state, run, acker: client(founder, "1"),
      prepareBan, prepareDeletion, confirmMemberAbsent, requireSuccess, readAll, expected, subjects });
    return { trace, ...result };
  }
  state("seed-reply", "unread");
  if (executeSdkPostComments) {
    state("seed-native-postcomments");
    const postComments = await executeSdkPostComments();
    const inbox = await verifyUnread(observer, 3, state("observe"));
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, postComments, inbox };
  }
  if (executeSdkAvatar) {
    const avatar = await executeSdkAvatar();
    const inbox = await verifyUnread(observer, 3, state("observe"));
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, avatar, inbox };
  }
  if (executeSdkRestrictions) {
    const restrictions = await executeSdkRestrictions();
    const inbox = await verifyUnread(observer, 3, state("observe"));
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, restrictions, inbox };
  }
  if (executeSdkGroups) {
    const groups = await executeSdkGroups();
    const inbox = await verifyUnread(member, 2, state("observe"));
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, groups, inbox };
  }
  if (executeSdkCombined) {
    state("seed-ban-others");
    const combined = await executeSdkCombined();
    const snapshot = combined.after.inbox;
    const inboxReadback = [await verifyUnread(founder, 1, snapshot), await verifyUnread(observer, 3, snapshot)];
    await finishAdminSession();
    return { trace, sdkTrace, sdkSessionState, combined, inboxReadback };
  }
  let others;
  async function actorRole() {
    const actorGroup = await admin("/admin.php?action=members&operation=group&uid=1");
    const numericRole = actorGroup.body.match(/<select\b[^>]*id="adminidnew"[^>]*>[\s\S]*?<\/select>/)?.[0];
    assert.ok(numericRole, "Stock operator group editor must expose the numeric administrator role");
    const chosen = tags(numericRole, "option").filter(option => /\bselected\b/.test(option));
    assert.equal(chosen.length, 1);
    return attribute(chosen[0], "value");
  }
  if (executeSdkOthers || process.env.TSDM_NATIVE_ACP_RESEARCH_OTHERS === "1") {
    state("seed-ban-others");
    const rawBefore = state("observe-ban-others");
    const noticesBefore = state("observe");
    state("downgrade-ban-others-operator");
    try {
      assert.equal(await actorRole(), "2");
      requireSuccess(await (await prepareBan())(), "ban");
      assert.deepEqual(state("observe"), noticesBefore);
      assert.deepEqual(state("observe-ban-others"), {
        ...rawBefore, history: [...rawBefore.history, { uid: 2, operatorid: 1, action: 10 }],
      });
    } finally {
      state("restore-ban-others-operator");
    }
    assert.equal(await actorRole(), "1");
    others = { roleWithoutCleanup: "2", roleValue: "1", before: state("observe-ban-others") };
  }
  snapshots.beforeBan = state("observe");
  const sdkOthers = executeSdkOthers ? await executeSdkOthers() : undefined;
  if (!sdkOthers) requireSuccess(await (await prepareBan())(), "ban");
  snapshots.afterBan = state("observe");
  assert.deepEqual(snapshots.afterBan.notices, expected(snapshots.beforeBan, [2]));
  assert.deepEqual(snapshots.afterBan.prompts, snapshots.beforeBan.prompts);
  assert.deepEqual(snapshots.afterBan.maps, snapshots.beforeBan.maps);
  const keepsPoke = row => row.uid !== 2 && row.fromuid !== 2;
  assert.deepEqual(snapshots.afterBan.pending, snapshots.beforeBan.pending.filter(keepsPoke));
  assert.deepEqual(snapshots.afterBan.archive, snapshots.beforeBan.archive.filter(keepsPoke));
  if (others) {
    others.after = state("observe-ban-others");
    const survivors = {
      clicks: [{ uid: 1, id: "81" }, { uid: 3, id: "83" }],
      promotions: [{ uid: 1 }, { uid: 3 }],
      visitors: [{ uid: 3, vuid: 1 }],
      follows: [{ uid: 3, followuid: 1 }],
      friends: [{ uid: 3, fuid: 1 }],
      requests: [{ uid: 3, fuid: 1 }],
      feeds: [{ uid: 3, sourceid: 2, idtype: "blog" }, { uid: 3, sourceid: 1, idtype: "uid" }],
      status: others.before.status,
      history: [...others.before.history, { uid: 2, operatorid: 1, action: 10 }],
    };
    assert.deepEqual(others.after, survivors);
  }
  const banReads = await readAll(snapshots.afterBan);

  state("seed-reply", "unread");
  snapshots.beforeDeletion = state("observe");
  const sdkDeletion = executeSdkDeletion ? await executeSdkDeletion(subjects) : undefined;
  if (!sdkDeletion) {
    requireSuccess(await (await prepareDeletion())(), "deletion");
    await confirmMemberAbsent();
  }
  snapshots.afterDeletion = state("observe");
  assert.deepEqual(snapshots.afterDeletion.notices, expected(snapshots.beforeDeletion));
  assert.deepEqual(snapshots.afterDeletion.prompts, snapshots.beforeDeletion.prompts.filter(row => !subjects.includes(row.uid)));
  assert.deepEqual(snapshots.afterDeletion.maps, snapshots.beforeDeletion.maps);
  assert.deepEqual(snapshots.afterDeletion.pending, snapshots.beforeDeletion.pending);
  assert.deepEqual(snapshots.afterDeletion.archive, snapshots.beforeDeletion.archive);
  const deletionReads = await readAll(snapshots.afterDeletion);
  if (finishAdminSession) await finishAdminSession();
  return { trace, sdkTrace, sdkSessionState, snapshots, banReads, deletionReads, sdkDeletion, others, sdkOthers };
}
