import assert from "node:assert/strict";
import { createMemberClient } from "tsdm-sdk";

const settings = "/home.php?mod=spacecp";
const mentions = "/misc.php?mod=getatuser&inajax=1";

// Detect a hidden App capability request, viewer leakage, a replaced session,
// and a stock names result that disagrees with the actor's underlying links.
export async function nativeMentionsInstalled({ origin, member, observer, state }) {
  const expected = { follow: [[2, 3, "labthird"]], friend: [[2, 1, "labfounder"]] };
  assert.deepEqual(state("seed-native-stock-mentions"), expected);
  const trace = [];
  let continuity = "disposable-owner";
  let replaceAfterRead = false;
  const client = (jar, viewer, session) => createMemberClient({ origin, session, transport: {
    async request(destination, options) {
      const url = new URL(destination);
      const route = url.pathname + url.search;
      trace.push({ viewer, route, method: options.method, effect: options.effect });
      assert.equal(url.origin, origin);
      assert.ok([settings, mentions].includes(route), `Unexpected route ${route}`);
      assert.deepEqual(options, { fresh: true, session: session(), method: "GET", effect: false });
      const response = await jar.request(url.href);
      assert.equal(response.status, 200);
      if (replaceAfterRead && route === mentions) continuity = "replacement-owner";
      return { status: response.status, url: destination, redirect: "none", body: response.body, contentType: response.headers["content-type"] };
    },
  } });
  const native = { representation: "native" };
  const owner = client(member, "2", () => continuity);
  const other = client(observer, "3", () => "disposable-other");
  const actual = await owner.readNativeMentionNames("2", native);
  assert.deepEqual(actual, { kind: "native", names: ["labthird", "labfounder"] }, JSON.stringify(trace));
  const empty = await other.readNativeMentionNames("3", native);
  assert.deepEqual(empty, { kind: "native", names: [] }, JSON.stringify(trace));
  const wrongViewer = await other.readNativeMentionNames("2", native);
  assert.deepEqual(wrongViewer, { kind: "stale" });
  replaceAfterRead = true;
  const replaced = await owner.readNativeMentionNames("2", native);
  assert.deepEqual(replaced, { kind: "stale" });
  assert.deepEqual(
    trace.map(({ viewer, route }) => [viewer, route]),
    [["2", settings], ["2", mentions], ["2", settings],
      ["3", settings], ["3", mentions], ["3", settings],
      ["3", settings], ["2", settings], ["2", mentions]],
  );
  assert.deepEqual(state("observe-native-stock-mentions"), expected);
  return { stockMentions: { trace, appAttempts: 0, actual, empty, wrongViewer, replaced, sourceRecords: expected } };
}
