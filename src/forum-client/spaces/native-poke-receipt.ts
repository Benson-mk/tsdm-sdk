import { unwrap } from "../account-forms.js";
import { attr, descendants, text, type Node } from "../html.js";
import type { HostResponse } from "../types.js";
import { forumURL } from "./routes.js";

export function nativePokeReceipt(
  response: HostResponse, doc: Node, url: URL,
  { key, uid, from, ignore }: { key: string; uid: string; from: "" | "notice"; ignore: boolean },
): boolean {
  if (
    !/^(?:text|application)\/xml\b/i.test(response.contentType) ||
    unwrap(response.body) === response.body
  ) return false;
  const [script, extra] = descendants(doc, (node) => node.tagName === "script");
  if (
    !script || extra || attr(script, "type") !== "text/javascript" ||
    attr(script, "reload") !== "1" || attr(script, "src")
  ) return false;
  if (!/^\w+$/.test(key) || !/^\d+$/.test(uid)) return false;

  // Discuz chooses the callback from the forwarding URL. Ignore has no
  // forward and reports success through errorhandle plus the right dialog.
  const handler = `${ignore ? "error" : "succeed"}handle_${key}`;
  const literal = String.raw`(?:[^'\\\r\n]|\\['"\\])*`;
  const forward = ignore ? "" : String.raw`'(?<forward>${literal})',\s*`;
  const username = ignore ? "" : `'username':'${literal}',`;
  const callback = new RegExp(
    String.raw`^\s*if\(typeof ${handler}=='function'\)\s*\{${handler}\(${forward}'(?<message>${literal})',\s*\{${username}'uid':'${uid}','from':'${from}'\}\);\}\s*` +
    String.raw`hideWindow\('${key}'\);showDialog\('\k<message>',\s*'right', null, null, 0, null, null, null, null, (?:null|\d+), null\);\s*$`,
  );
  const result = callback.exec(script.childNodes.map(text).join(""));
  const href = result?.groups?.forward;
  return Boolean(result?.groups?.message &&
    (ignore || (href && forumURL(href.replaceAll("&amp;", "&"), url.origin))));
}
