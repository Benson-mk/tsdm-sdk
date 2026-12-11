import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

const editor = "/home.php?mod=spacecp&ac=blog";
const list = uid => `/home.php?mod=space&uid=${uid}&do=blog&view=me`;
const detail = (uid, id) => `/home.php?mod=space&uid=${uid}&do=blog&id=${id}`;
const names = { "1": "labfounder", "2": "labmember" };
const command = (subject, message, privacy) => ({ action: "publish-blog", subject, message, privacy });
const compact = value => value.replace(/\s+/g, " ").trim();
const value = (form, key) => form?.match(new RegExp(`<input\\b[^>]*\\bname="${key}"[^>]*\\bvalue="([^"]*)"`, "i"))?.[1];
const optionsOf = (form, name) => [...(form?.match(new RegExp(`<select\\b[^>]*\\bname="${name}"[^>]*>([\\s\\S]*?)</select>`, "i"))?.[1] ?? "")
  .matchAll(/<option\b[^>]*\bvalue="([^"]*)"/gi)].map(([, option]) => option);
const stockForm = body => body.match(/<form id="ttHtmlEditor"\s[^>]*>[\s\S]*?<\/form>/i)?.[0];
const escapeText = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export async function exerciseSpaceBlog({ origin, sessions, fixture }) {
  const observations = [];
  const failures = [];
  const trace = [];
  const independentGets = [];
  let appRequests = 0;
  let displaced = null;
  let withholdPrivacy = false;
  let offer = null;
  let responseFault = null;
  const state = () => fixture("observe");
  const url = path => `${origin}${path}`;

  const sdk = Object.fromEntries(Object.entries(sessions).map(([actor, session]) => [actor, createSpaceClient({
    origin, mode: "native", session: () => `stock-blog-${actor}`,
    transport: {
      async request(address, request) {
        const target = new URL(address);
        const query = target.searchParams;
        if (target.pathname === "/plugin.php" || ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => query.has(key))) {
          appRequests++;
          throw Error("Unexpected App request");
        }
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/home.php");
        const editorRoute = query.get("mod") === "spacecp" && query.get("ac") === "blog";
        assert.ok(editorRoute || (query.get("mod") === "space" && query.get("do") === "blog"));
        assert.ok(request.method === "GET" || (editorRoute && request.method === "POST"));
        assert.equal(request.fresh, true);
        assert.equal(request.effect === true, request.method === "POST");
        const call = { actor, method: request.method, route: target.pathname + target.search };
        trace.push(call);
        const substitute = displaced && query.get("id") === displaced.requested;
        const reply = await session.request(substitute ? detail(query.get("uid"), displaced.actual) : address, request);
        if (substitute) {
          call.served = displaced.actual;
          displaced = null;
        }
        call.status = reply.status;
        let body = reply.body;
        if (editorRoute && request.method === "GET") {
          if (withholdPrivacy) {
            const changed = body.replace(/<option value="3"[^>]*>[^<]*<\/option>/, "");
            assert.notEqual(changed, body);
            body = changed;
            withholdPrivacy = false;
          }
          const form = stockForm(body);
          if (form) {
            call.form = {
              action: form.match(/\baction="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&"),
              privacy: optionsOf(form, "friend"), categories: optionsOf(form, "classid"),
              submit: value(form, "blogsubmit"),
            };
            offer = { actor, token: value(form, "formhash"), form: call.form };
          }
        }
        let location = reply.headers.location;
        if (responseFault === "privacy" && query.has("id")) {
          const changed = body.replace('<span class="y">Visible to Self Only</span>', '<span class="y">Visible to Friends Only</span>');
          assert.notEqual(changed, body);
          body = changed;
          call.changedPrivacy = true;
          responseFault = null;
        }
        if (request.method === "POST") {
          const form = new URLSearchParams(request.body);
          call.fields = Object.fromEntries([...form].filter(([key]) => key !== "formhash"));
          call.offeredHash = Boolean(offer?.token && offer.actor === actor && offer.token === form.get("formhash"));
          call.location = location ?? null;
          if (responseFault === "opaque") {
            assert.ok(location);
            call.withheldLocation = true;
            location = undefined;
            responseFault = null;
          }
          if (typeof responseFault === "object" && responseFault?.destination) {
            assert.ok(location);
            location = responseFault.destination;
            call.substitutedLocation = location;
            responseFault = null;
          }
        }
        return {
          status: reply.status, url: address, body, contentType: reply.headers["content-type"] ?? "",
          redirect: reply.headers.location ? "opaque" : "none",
          headers: location === undefined ? {} : { location },
        };
      },
    },
  })]));

  async function check(name, run) {
    try {
      await run();
      observations.push(name);
    } catch (error) {
      failures.push({ name, error: error.message });
    }
  }
  async function stock(actor, path) {
    const response = await sessions[actor].request(path);
    independentGets.push({ actor, path, status: response.status });
    assert.equal(response.status, 200);
    return response.body;
  }
  async function checkList(actor, owner, expected) {
    const path = list(owner);
    const ids = expected.map(row => row.blogid).sort();
    await check(`stock list ${actor}→${owner} [${ids}]`, async () => {
      const body = await stock(actor, path);
      assert.deepEqual([...body.matchAll(/id="blog_article_(\d+)"/g)].map(([, id]) => id).sort(), ids);
      for (const row of expected) assert.ok(body.includes(row.subject));
    });
    await check(`SDK list ${actor}→${owner} [${ids}]`, async () => {
      const page = await sdk[actor].read(url(path));
      assert.equal(page.kind, "page", JSON.stringify(page));
      assert.equal(page.view, "blogs");
      assert.equal(page.owner?.id, owner);
      assert.deepEqual(page.account, { kind: "member", id: actor, name: names[actor] });
      assert.deepEqual(page.entries.map(row => row.id).sort(), ids);
      assert.equal(page.next, null);
      for (const row of expected) {
        const actual = page.entries.find(entry => entry.id === row.blogid);
        assert.equal(actual.title, row.subject);
        assert.deepEqual(actual.author, { id: owner, name: names[owner] });
        assert.equal(actual.url, url(detail(owner, row.blogid)));
        assert.equal(actual.privacy, row.friend === "3" ? "Visible to Self Only" : null);
      }
    });
  }
  async function checkArticle(actor, row, expectedText) {
    const path = detail(row.uid, row.blogid);
    await check(`stock detail ${actor}→${row.blogid}`, async () => {
      const body = await stock(actor, path);
      const article = body.match(/<div id="blog_article"[^>]*>([\s\S]*?)<\/div>/)?.[1];
      assert.ok(article);
      assert.equal(article.trim(), row.message);
      assert.match(body, new RegExp(`id="quickcommentform_${row.blogid}"`));
    });
    await check(`SDK detail ${actor}→${row.blogid}`, async () => {
      const page = await sdk[actor].read(url(path));
      assert.equal(page.kind, "page", JSON.stringify(page));
      assert.equal(page.view, "blog");
      assert.equal(page.owner?.id, row.uid);
      assert.equal(page.account?.id, actor);
      assert.equal(page.entries.length, 1);
      const [article] = page.entries;
      assert.equal(article.id, row.blogid);
      assert.equal(article.title, row.subject);
      assert.equal(article.url, url(path));
      assert.equal(article.author?.id, row.uid);
      assert.equal(article.text, compact(expectedText));
      assert.equal(article.privacy, row.friend === "3" ? "Visible to Self Only" : null);
    });
  }
  async function checkDenied(actor, path, forbidden) {
    await check(`stock withholding at ${path}`, async () => {
      const body = await stock(actor, path);
      assert.doesNotMatch(body, /id="blog_article"/);
      assert.ok(!body.includes(forbidden));
    });
    await check(`SDK withholding at ${path}`, async () => {
      const result = await sdk[actor].read(url(path));
      assert.notEqual(result.kind, "page");
      assert.ok(!JSON.stringify(result).includes(forbidden));
    });
  }
  async function publish(actor, input, persistedMessage, expectedReceipt = "confirmed") {
    const name = input.subject;
    const previous = state();
    const first = trace.length;
    let handle;
    await check(`prepare ${name}`, async () => {
      handle = await sdk[actor].prepare({ accountId: actor, source: null, command: input });
      assert.equal(handle.kind, "prepared", JSON.stringify(handle));
      assert.deepEqual(handle, { kind: "prepared", action: "publish-blog", accountId: actor, targetId: null });
      assert.equal(trace[first].route, editor);
      assert.ok(trace.slice(first).every(call => call.method === "GET"));
      assert.deepEqual(state(), previous);
    });
    if (handle?.kind !== "prepared") return null;
    const before = trace.length;
    let result;
    await check(`deliberate and one-shot ${name}`, async () => {
      assert.equal((await sdk[actor].submit(handle, { deliberate: false })).kind, "invalid");
      assert.equal(trace.length, before);
      result = await sdk[actor].submit(handle, { deliberate: true });
      const after = trace.length;
      assert.equal((await sdk[actor].submit(handle, { deliberate: true })).kind, "stale");
      assert.equal(trace.length, after);
      assert.deepEqual(trace.slice(before).filter(call => call.method === "POST"), [trace[before]]);
    });
    await check(`offered controls ${name}`, () => {
      const post = trace[before];
      const form = trace[first].form;
      assert.ok(form);
      assert.equal(post.route, `/${form.action}`);
      assert.equal(post.offeredHash, true);
      assert.ok(form.privacy.includes(input.privacy) && form.categories.includes("0"));
      assert.deepEqual(post.fields, {
        plaintext: "1", blogsubmit: form.submit, subject: input.subject, message: escapeText(input.message),
        classid: "0", friend: input.privacy, tags: "",
      });
    });
    const current = state();
    const row = current.find(item => !previous.some(before => before.blogid === item.blogid));
    await check(`persisted metadata and content ${name}`, () => {
      assert.ok(row);
      assert.match(row.blogid, /^[1-9]\d*$/);
      assert.deepEqual(current, [...previous, {
        blogid: row.blogid, uid: actor, username: names[actor], subject: input.subject, friend: input.privacy,
        status: "0", classid: "0", body_uid: actor, message: persistedMessage, target_ids: "",
      }]);
    });
    await check(`stock redirect identifies SQL article ${name}`, () => {
      const post = trace[before];
      assert.equal(post.status, 301);
      assert.ok(post.location);
      const forward = new URL(post.location, origin);
      assert.equal(forward.searchParams.get("quickforward"), "1");
      forward.searchParams.delete("quickforward");
      assert.equal(forward.href, url(detail(actor, row.blogid)));
    });
    await check(`${expectedReceipt} SDK destination ${name}`, () => {
      assert.equal(result?.kind, expectedReceipt, JSON.stringify(result));
      if (expectedReceipt !== "confirmed") return;
      assert.equal(result.action, "publish-blog");
      assert.equal(result.destination, url(detail(actor, row.blogid)));
    });
    return row;
  }

  assert.deepEqual(state(), []);
  await checkList("1", "1", []);
  await checkList("2", "1", []);
  await checkList("2", "2", []);
  await check("privacy choice withheld from the offered form", async () => {
    const start = trace.length;
    withholdPrivacy = true;
    const result = await sdk["1"].prepare({ accountId: "1", source: null, command: command("Withheld", "No write", "3") });
    assert.equal(withholdPrivacy, false);
    assert.equal(result.kind, "incomplete");
    assert.deepEqual(trace.slice(start).map(call => call.method), ["GET"]);
    assert.deepEqual(state(), []);
  });
  withholdPrivacy = false;
  const publicInput = command("Public stock article", "Keep <b> & plain\nSecond line", "0");
  const privateInput = command("Owner only article", "Owner only body marker", "3");
  const publicRow = await publish("1", publicInput, "Keep &lt;b&gt; &amp; plain<br />\nSecond line");
  const privateRow = await publish("1", privateInput, privateInput.message);

  if (publicRow && privateRow) {
    await checkList("1", "1", [publicRow, privateRow]);
    await checkList("2", "1", [publicRow]);
    await checkList("2", "2", []);
    await checkArticle("1", publicRow, publicInput.message);
    await checkArticle("2", publicRow, publicInput.message);
    await checkArticle("1", privateRow, privateInput.message);
    await checkDenied("2", detail("1", privateRow.blogid), privateInput.message);
    await checkDenied("2", detail("2", publicRow.blogid), "Second line");
    await checkDenied("2", detail("1", "99999"), "Second line");
    await check("another served article cannot be relabeled as the requested detail", async () => {
      displaced = { requested: publicRow.blogid, actual: privateRow.blogid };
      const result = await sdk["1"].read(url(detail("1", publicRow.blogid)));
      assert.equal(displaced, null);
      assert.notEqual(result.kind, "page");
    });
  }
  responseFault = "opaque";
  await publish("1", command("Opaque control", "A local receipt control", "0"), "A local receipt control", "uncertain");
  assert.equal(responseFault, null);
  if (publicRow) {
    responseFault = { destination: `home.php?mod=space&uid=1&do=blog&quickforward=1&id=${publicRow.blogid}` };
    await publish("1", command("Earlier target control", "Different from the earlier article", "0"), "Different from the earlier article", "uncertain");
    assert.equal(responseFault, null);
  }
  responseFault = "privacy";
  const privateControl = command("Privacy readback control", "Local privacy test body", "3");
  const start = trace.length;
  await publish("1", privateControl, privateControl.message, "uncertain");
  await check("privacy label verification was exercised when readback was attempted", () => {
    const reads = trace.slice(start).filter(call => call.method === "GET" && new URL(call.route, origin).searchParams.has("id"));
    if (reads.length) assert.deepEqual(reads.map(call => call.changedPrivacy), [true]);
  });
  assert.equal(appRequests, 0);
  return { appRequests, observations, failures, trace, independentGets, persisted: state() };
}
