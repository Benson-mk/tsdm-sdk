import { id } from "../activity-protocol.js";
import { attr, children, descendants, documentFrom, element, hasClass, label, text, type Node } from "../html.js";
import type { NoticeSession } from "../notice-transport.js";
import { nativeMagicPage } from "./native.js";
import { home, homeRoute, type taskMagicHost } from "./protocol.js";

export const magicWindowParams = {
  infloat: "yes",
  handlekey: "magics",
  inajax: "1",
  ajaxtarget: "fwin_content_magics",
};
export const magicUseAction = { mod: "magic", action: "mybox", infloat: "yes" };

function literalMarkup(source: string): string | null {
  if (source.length > 65536) return null;
  const literal =
    /\s*(?:'((?:[^'\\\r\n]|\\['"\\])*)'|"((?:[^"\\\r\n]|\\['"\\])*)")\s*/y;
  let result = "";
  while (true) {
    const portion = literal.exec(source);
    if (!portion) return null;
    result += (portion[1] ?? portion[2]!).replace(/\\(['"\\])/g, "$1");
    if (literal.lastIndex === source.length) return result;
    if (source[literal.lastIndex++] !== "+") return null;
  }
}

export function contextualMagicReceipt(
  doc: Node,
  source: string,
  limit: number,
) {
  const scripts = descendants(doc, (node) => node.tagName === "script").map(
    (node) => children(node).map(text).join(""),
  );
  const receipts = scripts.flatMap((script) => {
    const match =
      /^\s*var html = ([\s\S]*?);\s*\$\('hkey_magics'\)\.innerHTML = html;\s*\$\('hbtn_magics'\)\.style\.display = 'none';\s*setMenuPosition\('fwin_magics', 'fwin_magics', '00'\);\s*$/.exec(
        script,
      );
    return match ? [match[1]!] : [];
  });
  if (receipts.length !== 1) return null;
  const markup = literalMarkup(receipts[0]!);
  if (!markup) return null;
  const fragment = documentFrom(markup);
  const [list, ...extra] = descendants(
    fragment,
    (node) => node.tagName === "ul" && hasClass(node, "mls"),
  );
  if (!list || extra.length) return null;
  const rows = children(list).filter(element);
  if (rows.length === 0 || rows.length > limit) return null;
  const recipients = new Map<string, { memberId: string; username: string }>();
  const ids = new Set<string>();
  for (const row of rows) {
    const anchors = descendants(row, (node) => node.tagName === "p").flatMap(
      (p) => descendants(p, (node) => node.tagName === "a"),
    );
    const anchor = anchors[0];
    if (row.tagName !== "li" || anchors.length !== 1 || !anchor) return null;
    const username = label(anchor);
    const destination = homeRoute(
      attr(anchor, "href"),
      source,
      { mod: "space" },
      ["uid"],
    );
    const memberId = id(destination?.searchParams.get("uid"));
    if (
      !memberId ||
      ids.has(memberId) ||
      recipients.has(username) ||
      !username ||
      attr(anchor, "title") !== username
    )
      return null;
    ids.add(memberId);
    recipients.set(username, { memberId, username });
  }
  const heading = label(descendants(fragment, (node) => node.tagName === "p")[0]);
  return { heading, recipients };
}

export async function readContextualMagicCard(
  host: ReturnType<typeof taskMagicHost>,
  owner: NoticeSession,
  identifier: string,
) {
  for (let page = 1; page <= 100; page++) {
    const address = home(host.origin, {
      mod: "magic",
      action: "mybox",
      ...(page > 1 && { page: String(page) }),
    });
    const loaded = await host.read(address, owner);
    if (loaded.kind !== "page") return loaded;
    const listed =
      loaded.identified &&
      !loaded.page.data &&
      nativeMagicPage(loaded.page.doc, address, "mybox", page, true);
    if (!listed) return { kind: "invalid-response" } as const;
    const item = listed.inventory.find(
      (entry) => entry.identifier === identifier,
    );
    if (item || page === listed.pages)
      return { kind: "inventory" as const, item };
  }
  return { kind: "invalid-response" } as const;
}
