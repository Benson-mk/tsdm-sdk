import type {
  ForumTask,
  ForumTaskAction,
  ForumTaskTab,
  MagicCapacity,
  MagicInventoryItem,
  MagicShopItem,
} from "./types.js";
import { id } from "../activity-protocol.js";
import {
  attr,
  byId,
  children,
  descendants,
  element,
  hasClass,
  hiddenInMarkup,
  label,
  visibleLabel,
  type Element,
  type Node,
} from "../html.js";
import { homeRoute, href } from "./protocol.js";
import { taskLink } from "./tasks.js";

const tag = (node: Element, name: string) => node.tagName === name;
const matches = (scope: Node, predicate: (node: Element) => boolean) =>
  descendants(scope, predicate);
function activeTab(scope: Node, base: string, params: Record<string, string>, visibleOnly = false) {
  const visible = (node: Element) => !visibleOnly || !hiddenInMarkup(node);
  return matches(scope, (node) => tag(node, "li") && hasClass(node, "a") && visible(node)).some(
    (tab) =>
      matches(tab, (node) => tag(node, "a") && visible(node)).some((link) =>
        homeRoute(attr(link, "href"), base, params, ["page"]),
      ),
  );
}
const count = (value: string) =>
  /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;
export const nativeMagicEmpty = (node: Element) =>
  tag(node, "p") && hasClass(node, "emp") && ["No Data", "暂无数据", "暫無資料", "沒有相關資料"].includes(visibleLabel(node));

export function nativeMagicPaging(scope: Node, base: string, params: Record<string, string>, page: number) {
  const [pager, ...extra] = matches(scope, (node) => hasClass(node, "pg") && !hiddenInMarkup(node));
  if (!pager) return page === 1 ? { page, pages: 1 } : null;
  const [current, ...others] = matches(pager, (node) => tag(node, "strong") && !hiddenInMarkup(node));
  if (extra.length || others.length || count(visibleLabel(current)) !== page) return null;
  let pages = page;
  for (const link of matches(pager, (node) => tag(node, "a") && !hiddenInMarkup(node))) {
    const route = homeRoute(attr(link, "href"), base, params, ["page"]);
    const index = route && (route.searchParams.has("page") ? count(route.searchParams.get("page")!) : 1);
    if (!index) return null;
    pages = Math.max(pages, index);
  }
  return { page, pages };
}
export function nativeTaskList(doc: Node, base: string, tab: ForumTaskTab) {
  const scope = byId(doc, "ct");
  if (!scope || !activeTab(scope, base, { mod: "task", item: tab }))
    return null;
  const listed: ForumTask[] = [];
  const seen = new Set<string>();
  for (const row of matches(scope, (node) => tag(node, "tr"))) {
    const anchors = matches(row, (node) => tag(node, "a"));
    for (const anchor of anchors) {
      const raw = attr(anchor, "href");
      const target = href(raw, base);
      const taskId = target && id(new URL(target).searchParams.get("id"));
      if (
        !taskId ||
        seen.has(taskId) ||
        !taskLink(raw, base, "view", taskId) ||
        !label(anchor)
      )
        continue;
      seen.add(taskId);
      const actions: ForumTaskAction[] = [];
      if (
        tab !== "doing" &&
        anchors.some((link) =>
          taskLink(attr(link, "href"), base, "apply", taskId),
        )
      )
        actions.push("apply");
      if (
        tab === "doing" &&
        anchors.some((link) =>
          taskLink(attr(link, "href"), base, "draw", taskId),
        )
      )
        actions.push("claim");
      const description = label(
        matches(row, (node) => tag(node, "p") && hasClass(node, "xg2"))[0],
      );
      const reward = label(
        matches(row, (node) => tag(node, "td") && hasClass(node, "xi1"))[0],
      );
      const progressText = label(byId(row, `csc_${taskId}`));
      const progress =
        /^\d+(?:\.\d+)?$/.test(progressText) && Number(progressText) <= 100
          ? Number(progressText)
          : null;
      listed.push(
        Object.freeze({
          id: taskId,
          name: label(anchor),
          description,
          reward: reward ? { text: reward } : null,
          applicants: null,
          progress,
          url: target!,
          actions: Object.freeze(actions),
        }),
      );
    }
  }
  return listed.length ||
    matches(scope, (node) => tag(node, "p") && hasClass(node, "emp")).length
    ? listed
    : null;
}
export function nativeMagicPage(
  doc: Node,
  base: string,
  mode: "shop" | "mybox",
  page: number,
  strict = false,
) {
  const scope = byId(doc, "ct");
  if (!scope || !activeTab(scope, base, { mod: "magic", action: mode }, strict))
    return null;
  const [main, ...otherMain] = matches(scope, (node) => hasClass(node, "mn") && (!strict || !hiddenInMarkup(node)));
  if (!main || (strict && otherMain.length)) return null;
  const [grid, ...otherGrids] = matches(
    main,
    (node) => tag(node, "ul") && hasClass(node, "mgcl") && (!strict || !hiddenInMarkup(node)),
  );
  if (strict && (otherGrids.length || (!grid && matches(main, nativeMagicEmpty).length !== 1))) return null;
  if (
    !grid &&
    !matches(main, (node) => tag(node, "p") && hasClass(node, "emp")).length
  )
    return null;
  const pagination = matches(main, (node) => hasClass(node, "pg"))[0];
  const selected = pagination
    ? count(label(matches(pagination, (node) => tag(node, "strong"))[0]))
    : null;
  if (
    (selected !== null && selected !== page) ||
    (selected === null && page > 1)
  )
    return null;
  const pages = Math.max(
    page,
    ...(pagination
      ? matches(pagination, (node) => tag(node, "a")).flatMap((link) => {
          const route = homeRoute(
            attr(link, "href"),
            base,
            { mod: "magic", action: mode },
            ["page"],
          );
          const index = count(route?.searchParams.get("page") ?? "");
          return index ? [index] : [];
        })
      : []),
  );
  const strictPaging = strict && nativeMagicPaging(main, base, { mod: "magic", action: mode }, page);
  if (strict && !strictPaging) return null;
  const summary = label(matches(main, (node) => hasClass(node, "tbmu"))[0]);
  const caps = /(\d+)\s*\/\s*(\d+)/.exec(summary);
  const used = count(caps?.[1] ?? ""),
    max = count(caps?.[2] ?? "");
  const capacity: MagicCapacity | null =
    used !== null && max !== null ? { used, max } : null;
  const shop: MagicShopItem[] = [],
    inventory: MagicInventoryItem[] = [];
  const seen = new Set<string>();
  for (const row of grid
    ? children(grid)
        .filter(element)
        .filter((node) => tag(node, "li"))
    : []) {
    const box = matches(row, (node) => hasClass(node, "mg_img"))[0];
    const identifier = box
      ? /^magic_([A-Za-z0-9_-]+(?::[A-Za-z0-9_-]+)?)$/.exec(
          attr(box, "id"),
        )?.[1]
      : null;
    const paragraphs = children(row)
      .filter(element)
      .filter((node) => tag(node, "p"));
    const name =
      paragraphs[0] &&
      label(matches(paragraphs[0], (node) => tag(node, "strong"))[0]);
    if (!box || !identifier || !name || seen.has(identifier)) {
      if (strict) return null;
      continue;
    }
    seen.add(identifier);
    const picture = matches(box, (node) => tag(node, "img"))[0];
    const description = label(
      matches(row, (node) => hasClass(node, "tip_c"))[0],
    );
    const imageURL = picture ? href(attr(picture, "src"), base) : null;
    const common = { identifier, name, description, imageURL };
    if (strict && hiddenInMarkup(row)) return null;
    const links = matches(row, (node) => tag(node, "a") && (!strict || !hiddenInMarkup(node)));
    if (mode === "shop") {
      const priceNode =
        paragraphs[1] &&
        matches(
          paragraphs[1],
          (node) => tag(node, "strong") && hasClass(node, "xs2"),
        )[0];
      const price = count(label(priceNode));
      const available =
        price !== null &&
        links.some((link) =>
          homeRoute(attr(link, "href"), base, {
            mod: "magic",
            action: "shop",
            operation: "buy",
            mid: identifier,
          }),
        );
      shop.push(
        Object.freeze({ ...common, id: null, price, credit: null, available }),
      );
    } else {
      const ids = links.flatMap((link) => {
        const raw = attr(link, "href");
        const url = homeRoute(raw, base, { mod: "magic", action: "mybox" }, [
          "operation",
          "magicid",
        ]);
        const magicId = id(url?.searchParams.get("magicid"));
        const operation = url?.searchParams.get("operation");
        return magicId &&
          operation &&
          ["use", "give", "sell", "drop"].includes(operation)
          ? [{ magicId, operation }]
          : [];
      });
      const first = ids[0];
      if (!first || ids.some((entry) => entry.magicId !== first.magicId)) {
        if (strict) return null;
        continue;
      }
      const numbers = paragraphs[1]
        ? matches(
            paragraphs[1],
            (node) => tag(node, "font") || tag(node, "span"),
          ).map(label)
        : [];
      const quantity = count(numbers[0] ?? "");
      if (strict && !quantity) return null;
      inventory.push(
        Object.freeze({
          ...common,
          id: first.magicId,
          count: quantity,
          weight: count(numbers[1] ?? ""),
          available:
            quantity !== null &&
            quantity > 0 &&
            ids.some((entry) => entry.operation === "use"),
        }),
      );
    }
  }
  if (strict && grid && !shop.length && !inventory.length) return null;
  return { capacity, page, pages: strictPaging ? strictPaging.pages : pages, shop, inventory };
}
