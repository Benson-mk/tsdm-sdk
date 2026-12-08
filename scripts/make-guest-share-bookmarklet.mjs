import { pathToFileURL } from "node:url";

// Keep this function self-contained. The operator runs it as a bookmark on the
// visible page. It reads no credentials and performs no network navigation.
export function shareGuestDocument() {
  const requestText = prompt(
    "Paste the pending SDK request JSON for this visible tab. Cancel to leave the page untouched.",
  );
  if (!requestText) return;
  try {
    const request = JSON.parse(requestText);
    const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
    if (
      request.type !== "request" ||
      request.method !== "GET" ||
      !uuid.test(request.id) ||
      !uuid.test(request.journey) ||
      request.url !== location.href ||
      window !== window.top ||
      document.hidden
    )
      throw new Error("This is not the visible document requested by the SDK.");
    const url = new URL(location.href);
    const stage = url.searchParams.get("mod");
    const isBoard = stage === "forumdisplay";
    if (
      url.protocol !== "https:" ||
      url.pathname !== "/forum.php" ||
      (!isBoard && stage !== "viewthread")
    )
      throw new Error("Share only the requested public board or thread.");
    const nav = performance.getEntriesByType("navigation")[0];
    if (
      document.querySelector("#challenge-form, #cf-challenge-running") ||
      /just a moment|checking your browser|安全验证|驗證您的瀏覽器/i.test(document.title)
    )
      throw new Error(
        "Leave any verification in the browser. Type cancel in the checker to stop.",
      );

    const visible = (element) =>
      Boolean(
        element?.getClientRects().length &&
        getComputedStyle(element).visibility === "visible",
      );
    function share(projection, promptText) {
      const key = `tsdm-sdk:public-share:${request.journey}`;
      const tab = isBoard ? crypto.randomUUID() : sessionStorage.getItem(key);
      if (isBoard ? request.tab !== undefined : !tab || tab !== request.tab)
        throw new Error(
          "Use the same tab that shared the board. Do not duplicate or replace that tab.",
        );
      if (!confirm(promptText)) return;
      if (isBoard && projection.type === "document")
        sessionStorage.setItem(key, tab);
      if (!isBoard) sessionStorage.removeItem(key);
      const data = {
        requestId: request.id,
        journey: request.journey,
        tab,
        url: url.href,
        visible: true,
        navigatedAt: Math.floor(performance.timeOrigin + (nav?.startTime ?? 0)),
        capturedAt: Date.now(),
        ...projection,
      };
      const download = document.createElement("a");
      const blob = URL.createObjectURL(
        new Blob([JSON.stringify(data)], { type: "application/json" }),
      );
      download.href = blob;
      const label = projection.type === "document"
        ? isBoard ? "board" : "thread"
        : projection.type;
      download.download = `tsdm-guest-${label}-${request.id}.json`;
      download.click();
      setTimeout(() => URL.revokeObjectURL(blob), 1_000);
    }

    const wall = document.querySelector("main#loginwall.card");
    const heading = wall?.querySelector("h1, h2, [role=heading]");
    if (
      visible(wall) &&
      visible(heading) &&
      heading.innerText.trim() === "欢迎回来" &&
      wall.innerText.includes("MEMBERS ONLY") &&
      wall.innerText.includes("这是属于会员的交流空间。登录后，继续探索论坛里的精彩内容。")
    ) {
      const links = [...wall.querySelectorAll("a[href]")]
        .filter(visible)
        .map((anchor) => new URL(anchor.href))
        .filter(
          (target) =>
            target.origin === url.origin &&
            target.pathname === "/member.php" &&
            !target.username &&
            !target.password,
        );
      if (
        links.some(
          (target) =>
            target.searchParams.get("mod") === "logging" &&
            target.searchParams.get("action") === "login",
        ) &&
        links.some((target) => target.searchParams.get("mod") === "register")
      ) {
        const sameNavigation = nav?.name === url.href;
        share(
          {
            type: "refusal",
            reason: "login-required",
            status:
              sameNavigation && nav.responseStatus >= 100
                ? nav.responseStatus
                : null,
            redirected:
              sameNavigation && Number.isInteger(nav.redirectCount)
                ? nav.redirectCount > 0
                : null,
          },
          "Report the visible members-only refusal for this exact tab and URL? The checker will stop. No page content will be shared.",
        );
        return;
      }
    }
    if (
      nav?.name !== url.href ||
      nav.responseStatus !== 200 ||
      nav.redirectCount !== 0
    )
      throw new Error(
        "A public HTTP 200 navigation with no redirect must be visible. Type cancel in the checker to stop.",
      );
    const guest = [
      ...document.querySelectorAll('form#lsform, form[id^="loginform"]'),
    ].find(
      (form) =>
        /^lsform$|^loginform_[\w-]+$|^loginform$/.test(form.id) &&
        visible(form),
    );
    if (
      !guest ||
      document.querySelector(
        '#um strong a[href*="uid="], #inner_stat strong a[href*="uid="]',
      )
    )
      throw new Error(
        "The forum's visible signed-out form is required. No document was shared.",
      );
    const escape = (value) =>
      value.replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
    const linkIdentity = (anchor, kind, key) => {
      if (!anchor?.href) return;
      let target;
      try {
        target = new URL(anchor.href);
      } catch {
        return;
      }
      if (target.origin !== url.origin || target.username || target.password)
        return;
      if (target.pathname === "/forum.php") {
        if (target.searchParams.get("mod") !== kind) return;
        const id = target.searchParams.get(key);
        return /^[1-9]\d*$/.test(id ?? "") ? id : undefined;
      }
      const rewritten =
        kind === "viewthread"
          ? /^\/thread-([1-9]\d*)-\d+-\d+\.html$/
          : /^\/forum-([1-9]\d*)-\d+\.html$/;
      return rewritten.exec(target.pathname)?.[1];
    };
    const linkMatches = (anchor, kind, key, value) =>
      /^[1-9]\d*$/.test(value ?? "") && linkIdentity(anchor, kind, key) === value;
    const target = request.threadTarget;
    if (
      target !== undefined &&
      (!isBoard ||
        !linkMatches({ href: target?.url }, "viewthread", "tid", target?.id))
    )
      throw new Error("The requested thread target is invalid for this board share.");
    const publicResponse = {
      status: nav.responseStatus,
      redirected: false,
      guest: true,
      networkNavigation:
        (nav.type === "navigate" || nav.type === "reload") &&
        nav.transferSize > 0 &&
        !nav.workerStart &&
        !nav.activationStart,
    };
    let html = `<form id="${escape(guest.id)}"></form>`;
    let post;
    if (isBoard) {
      const fid = url.searchParams.get("fid");
      const heading = [...document.querySelectorAll("#ct h1 a, #pt a")].find(
        (a) => visible(a) && linkMatches(a, stage, "fid", fid),
      );
      const topic = [
        ...document.querySelectorAll(
          '#threadlisttableid tbody[id^="normalthread_"], #threadlisttableid tbody[id^="stickthread_"]',
        ),
      ]
        .map((row) => {
          const anchor = row.querySelector("a.xst");
          return { row, anchor, href: anchor?.getAttribute("href") };
        })
        .find(({ row, anchor, href }) => {
          const id = /^(?:normal|stick)thread_([1-9]\d*)$/.exec(row.id)?.[1];
          return (
            id &&
            (!target || id === target.id) &&
            visible(anchor) &&
            anchor.innerText.trim() &&
            href &&
            new URL(href, url.href).href === anchor.href &&
            linkMatches(anchor, "viewthread", "tid", id) &&
            !row.querySelector(".locked, .attach_nopermission") &&
            !/(?:移动|移動)\s*[:：]/.test(row.innerText)
          );
        });
      if (
        target &&
        !topic &&
        heading?.innerText.trim() &&
        visible(document.querySelector("#threadlisttableid"))
      ) {
        share(
          { type: "target-unavailable", ...publicResponse },
          `Report that thread ${target.id} is unavailable in this visible board listing? The checker will stop and no page content will be shared.`,
        );
        return;
      }
      if (!heading?.innerText.trim() || !topic)
        throw new Error(
          "No visible native board heading and linked thread could be shared.",
        );
      html +=
        `<div id="ct"><h1><a href="${escape(url.href)}">${escape(heading.innerText.trim())}</a></h1></div>` +
        `<table id="threadlisttableid"><tbody id="${topic.row.id}"><tr><th><a class="xst" href="${escape(topic.href)}">${escape(topic.anchor.innerText.trim())}</a></th></tr></tbody></table>`;
    } else {
      const heading = document.querySelector("#postlist #thread_subject");
      const tid = url.searchParams.get("tid");
      const subjectId = linkIdentity(heading, stage, "tid");
      const canonicalId = linkIdentity(
        document.querySelector('link[rel="canonical"]'),
        stage,
        "tid",
      );
      if (subjectId && canonicalId && subjectId !== canonicalId)
        throw new Error("The subject and canonical links disagree on the thread ID.");
      const identity = (subjectId ?? canonicalId) === tid;
      const message = [
        ...document.querySelectorAll('#postlist [id^="postmessage_"]'),
      ].find((node) => {
        const id = /^postmessage_([1-9]\d*)$/.exec(node.id)?.[1];
        const wrapper = id && node.closest(`#post_${id}`);
        return (
          wrapper &&
          visible(node) &&
          /[\p{L}\p{N}]/u.test(node.innerText) &&
          !wrapper.querySelector(".locked, .attach_nopermission")
        );
      });
      if (
        !identity ||
        !visible(heading) ||
        !heading.innerText.trim() ||
        !message
      )
        throw new Error(
          "No verified native thread heading and visible unrestricted post could be shared.",
        );
      const id = message.id.slice("postmessage_".length);
      const excerpt = message.innerText
        .replace(/\s+/gu, " ")
        .trim()
        .slice(0, 512);
      post = { id, excerpt };
      html +=
        `<link rel="canonical" href="${escape(url.href)}"><div id="postlist">` +
        `<a id="thread_subject" href="${escape(url.href)}">${escape(heading.innerText.trim())}</a>` +
        `<div id="post_${id}"><div id="postmessage_${id}">${escape(excerpt)}</div></div></div>`;
    }

    share(
      {
        type: "document",
        ...publicResponse,
        html,
        ...(post && { post }),
      },
      `Share the visible public ${target ? `board and thread ${target.id}` : isBoard ? "board and one linked thread" : "thread and one post excerpt"} as a signed-out guest? Confirm this is the same chosen tab for this run.`,
    );
  } catch (error) {
    alert(error.message);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  // URI encoding keeps newlines and URL metacharacters out of the bookmark.
  console.log(
    `javascript:${encodeURIComponent(`(${shareGuestDocument.toString()})()`)}`,
  );
}
