import assert from "node:assert/strict";
import { createSpaceClient } from "tsdm-sdk";

const wallPath = (uid, cid) => `/home.php?mod=space&uid=${uid}&do=wall${cid ? `&cid=${cid}` : ""}`;
const postCommand = (memberId, message) => ({ action: "post-wall", memberId, message });
const callbacks = body => [...body.matchAll(/<script\b[^>]*>([^<]*(?:succeed|error)handle_[^<]*)<\/script>/g)]
  .map(([, script]) => script);
const stockForm = body => body.match(/<form\b[^>]*\bid="(?:quickcommentform|replycommentform|deletecommentform)_\d*"[^>]*>[\s\S]*?<\/form>/i)?.[0];
const formValue = (form, key) => form?.match(new RegExp(`<input\\b[^>]*\\bname="${key}"[^>]*\\bvalue="([^"]*)"`, "i"))?.[1] ?? null;

export async function exerciseSpaceWall({ origin, sessions, fixture }) {
  const trace = [];
  const observations = [];
  const failures = [];
  let appRequests = 0;
  let fault = null;
  const state = () => fixture("observe");
  const names = { "1": "labfounder", "2": "labmember" };
  const url = (uid, cid) => `${origin}${wallPath(uid, cid)}`;

  const client = session => createSpaceClient({
    origin, mode: "native", session: () => "stock-wall-session",
    transport: {
      async request(address, options) {
        const target = new URL(address);
        if (target.pathname === "/plugin.php" || ["tsdmapp", "tsdmv", "tsdmform", "nodoc"].some(key => target.searchParams.has(key))) {
          appRequests++;
          throw Error("Unexpected App request");
        }
        assert.equal(target.origin, origin);
        assert.equal(target.pathname, "/home.php");
        const p = target.searchParams;
        assert.ok((p.get("mod") === "space" && p.get("do") === "wall") || (p.get("mod") === "spacecp" && p.get("ac") === "comment"));
        assert.equal(options.fresh, true);
        assert.equal(options.effect === true, options.method === "POST");
        const fields = new URLSearchParams(options.body);
        const call = {
          method: options.method, op: p.get("op"), uid: p.get("uid"), cid: p.get("cid"),
          fields: Object.fromEntries([...fields].filter(([key]) => key !== "formhash")),
        };
        trace.push(call);
        const response = await session.request(address, options);
        let body = response.body;
        call.status = response.status;
        if (options.method === "GET") {
          const form = stockForm(body);
          if (form) {
            call.form = { id: form.match(/\bid="([^"]+)"/)?.[1], keys: Object.fromEntries(
              ["id", "idtype", "cid", "handlekey", "commentsubmit", "deletesubmit", "quickcomment"].map(key => [key, formValue(form, key)]),
            ), action: form.match(/\baction="([^"]+)"/)?.[1] };
            call.token = formValue(form, "formhash");
          }
        } else {
          call.callbacks = callbacks(body);
          const offered = trace.slice(0, -1).reverse().find(item => item.form?.keys.handlekey === fields.get("handlekey"));
          call.formHashMatches = Boolean(offered?.token && offered.token === fields.get("formhash"));
        }
        if (fault?.matches(call)) {
          const changed = fault.change(body);
          assert.notEqual(changed, body, "Wire fault must match the stock markup");
          body = changed;
          fault = null;
        }
        return {
          status: response.status, url: address, body,
          contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none",
        };
      },
    },
  });
  const sdk = Object.fromEntries(Object.entries(sessions).map(([id, session]) => [id, client(session)]));

  async function check(name, run) {
    try {
      await run();
      observations.push(name);
    } catch (error) {
      failures.push({ name, error: error.message });
    }
  }
  async function independent(name, owner, expected, cid) {
    await check(`${name} on stock HTML and SDK readback`, async () => {
      const page = await sessions[owner].request(wallPath(owner, cid));
      assert.equal(page.status, 200);
      assert.match(page.body, /id="comment_ul"/);
      assert.deepEqual([...page.body.matchAll(/<dl id="comment_(\d+)_li"/g)].map(([, id]) => id).sort(), expected.map(row => row.cid).sort());
      for (const row of expected) {
        assert.match(page.body, new RegExp(`id="author_${row.cid}"[^>]*>${row.author}<`));
        assert.ok(page.body.includes(row.message));
      }
      const result = await sdk[owner].read(url(owner, cid));
      assert.equal(result.kind, "page", JSON.stringify(result));
      assert.equal(result.view, "wall");
      assert.equal(result.owner?.id, owner);
      assert.deepEqual(result.entries.map(row => row.id).sort(), expected.map(row => row.cid).sort());
      for (const row of expected) {
        const actual = result.entries.find(item => item.id === row.cid);
        assert.equal(actual.author?.id, row.authorid);
        assert.equal(actual.author?.name, row.author);
        assert.equal(actual.text.replace(/\s+/g, ""), row.message.replace(/<[^>]+>|\s+/g, ""));
      }
      assert.equal(result.next, null);
    });
  }
  async function dispatch(name, accountId, owner, command, receiptKind = "confirmed") {
    const mark = trace.length;
    const handle = await sdk[accountId].prepare({ accountId, source: url(owner), command });
    assert.equal(handle.kind, "prepared", `${name}: ${JSON.stringify(handle)}`);
    assert.equal(handle.targetId, command.commentId ?? command.memberId);
    const offered = trace.slice(mark);
    assert.ok(offered.every(call => call.method === "GET"));
    const count = trace.length;
    assert.equal((await sdk[accountId].submit(handle, { deliberate: false })).kind, "invalid");
    assert.equal(trace.length, count);
    const result = await sdk[accountId].submit(handle, { deliberate: true });
    assert.equal((await sdk[accountId].submit(handle, { deliberate: true })).kind, "stale");
    assert.equal(trace.length, count + 1);
    const post = trace[count];
    assert.equal(post.method, "POST");
    await check(`${name} qualifies receipt`, () => {
      assert.equal(result.kind, receiptKind);
      if (receiptKind === "confirmed") assert.equal(result.action, command.action);
    });
    await check(`${name} uses the offered form and target`, () => {
      const reply = command.action === "reply-wall";
      const remove = command.action === "delete-wall";
      const modal = reply ? "reply" : remove ? "delete" : null;
      const form = offered.find(call => call.op === modal && call.form)?.form;
      assert.ok(form, "Preparation must load the exact form");
      assert.equal(post.formHashMatches, true);
      assert.equal(post.fields.handlekey, form.keys.handlekey);
      if (remove) {
        assert.equal(post.op, "delete");
        assert.equal(post.cid, command.commentId);
        assert.equal(post.fields.deletesubmit, "true");
      } else {
        assert.equal(post.op, null);
        assert.equal(post.fields.id, owner);
        assert.equal(post.fields.idtype, "uid");
        assert.equal(post.fields.commentsubmit, "true");
        assert.equal(post.fields.message, command.message);
        if (reply) {
          assert.equal(post.fields.cid, command.commentId);
          assert.equal(form.keys.cid, command.commentId);
          assert.equal(form.keys.id, owner);
        } else assert.equal(post.fields.quickcomment, "true");
      }
    });
    return post;
  }

  function expectedRow(cid, owner, writer, message) {
    return { cid, uid: owner, id: owner, idtype: "uid", authorid: writer, author: names[writer], message, status: "0" };
  }
  async function created(name, callback, prior, owner, writer, message, find = message) {
    const current = state();
    const row = current.find(item => item.message.endsWith(find));
    assert.ok(row, `${name}: expected an observable new row`);
    const expected = expectedRow(row.cid, owner, writer, message);
    await check(`${name} stored the exact wall, author and content`, () => assert.deepEqual(current, [...prior, expected]));
    await check(`${name} callback carries the independently observed CID`, () => {
      assert.equal(callback.callbacks.length, 1);
      assert.ok(callback.callbacks[0].includes(`'cid':'${row.cid}'`));
    });
    await independent(name, owner, [...prior.filter(item => item.uid === owner), expected]);
    await independent(`${name} focused read`, owner, [expected], row.cid);
    return row;
  }
  async function blocked(name, accountId, owner, command, mutate) {
    const before = state();
    const count = trace.filter(call => call.method === "POST").length;
    fault = mutate ?? null;
    await check(name, async () => {
      const result = await sdk[accountId].prepare({ accountId, source: url(owner), command });
      assert.equal(fault, null, "The offered form must be loaded");
      assert.equal(result.kind, "incomplete");
      assert.equal(trace.filter(call => call.method === "POST").length, count);
      assert.deepEqual(state(), before);
    });
    fault = null;
  }

  assert.deepEqual(state(), []);
  await independent("empty founder wall", "1", []);
  await independent("empty member wall", "2", []);
  await blocked("a quick form with a different wall ID is rejected", "2", "1", postCommand("1", "Wrong form control"), {
    matches: call => call.method === "GET" && call.uid === "1", change: body => body.replace(/<form id="quickcommentform_1"[\s\S]*?<\/form>/, form => form.replace('name="id" value="1"', 'name="id" value="2"')),
  });

  const control = "Keep the wall owner note";
  const controlPost = await dispatch("owner control", "1", "1", postCommand("1", control));
  const kept = await created("owner control", controlPost, [], "1", "1", control);
  await blocked("a member cannot prepare deletion without a stock delete control", "2", "1", { action: "delete-wall", commentId: kept.cid });

  const sourceText = "Stock wall opening";
  const sourcePost = await dispatch("new wall post", "2", "1", postCommand("1", sourceText));
  const original = await created("new wall post", sourcePost, [kept], "1", "2", sourceText);
  const destinationText = "Keep the recipient wall note";
  const destPost = await dispatch("recipient wall control", "1", "2", postCommand("2", destinationText));
  const other = await created("recipient wall control", destPost, [kept, original], "2", "1", destinationText);

  const replyText = "Stock wall reply text";
  const replyCommand = { action: "reply-wall", commentId: original.cid, message: replyText };
  await blocked("a reply form with a different source owner is rejected", "1", "1", replyCommand, {
    matches: call => call.method === "GET" && call.op === "reply", change: body => body.replace('name="id" value="1"', 'name="id" value="2"'),
  });
  const quoted = `<div class="quote"><blockquote><b>labmember</b>: ${sourceText}</blockquote></div>${replyText}`;
  const reply = await dispatch("quoted reply", "1", "1", replyCommand);
  const replyRow = await created("quoted reply", reply, [kept, original, other], "2", "1", quoted, replyText);
  await independent("source wall after quoted reply", "1", [kept, original]);

  const remove = { action: "delete-wall", commentId: replyRow.cid };
  await dispatch("delete quoted reply", "2", "2", remove);
  await check("delete removes the exact CID and preserves all other rows", () => assert.deepEqual(state(), [kept, original, other]));
  await independent("recipient after delete", "2", [other]);
  await independent("source wall after delete", "1", [kept, original]);
  await check("focused deleted CID has no stock row", async () => {
    const html = await sessions["2"].request(wallPath("2", replyRow.cid));
    assert.equal(html.status, 200);
    assert.match(html.body, /id="comment_ul"/);
    assert.doesNotMatch(html.body, /<dl id="comment_\d+_li"/);
  });

  fault = { matches: call => call.method === "POST" && call.op === "delete", change: body => body.replace(`'cid':'${original.cid}'`, `'cid':'${kept.cid}'`) };
  await dispatch("delete with mismatched receipt CID", "1", "1", { action: "delete-wall", commentId: original.cid }, "uncertain");
  assert.equal(fault, null);
  await check("mismatched receipt did not change the stored delete target", () => assert.deepEqual(state(), [kept, other]));
  await independent("source wall final", "1", [kept]);
  await independent("recipient wall final", "2", [other]);
  assert.equal(appRequests, 0);
  return { appRequests, observations, failures, trace: trace.map(({ token, ...call }) => call), final: state() };
}
