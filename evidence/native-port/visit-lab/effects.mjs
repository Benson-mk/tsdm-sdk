import assert from "node:assert/strict";

const nativePaths = new Set(["/home.php"]);
const appKeys = /^(?:tsdmapp|tsdmv|tsdmform|nodoc)$/i;
const postPath = "/home.php?mod=magic&action=mybox&infloat=yes&inajax=1";
const bagPath = "/home.php?mod=magic&action=mybox";
const logPath = "/home.php?mod=magic&action=log&operation=uselog";
const xml = /^(?:application|text)\/xml\b/;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const listed = (response, member) => new RegExp(`uid=${member.uid}(?:['"&][^>]*>)${escape(member.username)}<`).test(response.body);

export async function runEffects({ seeds, session, login, origin, trace, blockedSDK, fixture, createTaskMagicClient }) {
  const { actor, friends, noFriends, magicid } = seeds;
  const homePath = member => `/home.php?mod=space&uid=${member.uid}&do=home`;
  const formPath = `/home.php?mod=magic&action=mybox&operation=use&magicid=${magicid}&infloat=yes&handlekey=magics&inajax=1&ajaxtarget=fwin_content_magics`;
  const controls = [["visit", "Visited the following friend spaces"], ["poke", "Greeted the following friends"], ["comment", "Left messages on the following friend spaces"]];
  const sdkMode = process.env.TSDM_VISIT_REPLAY === "sdk";
  const loseLastResponse = process.env.TSDM_VISIT_LOSE_LAST_RESPONSE === "1";
  let discarded = false;
  const results = [];
  const shapes = {};
  async function send(jar, path, options = {}, provenance = "browser") {
    const url = new URL(path, origin);
    if (url.origin !== origin || !nativePaths.has(url.pathname) || [...url.searchParams.keys()].some(key => appKeys.test(key))) {
      blockedSDK.push(url.pathname + url.search);
      throw Error("Attempted a request outside the native Visit route");
    }
    const response = await jar.request(url.href, options);
    trace.push({ method: options.method ?? "GET", path: url.pathname + url.search, status: response.status, provenance });
    return response;
  }
  function sdk(jar, member, transform = (_url, reply) => reply, getContinuity = () => "stock-visit-login") {
    return createTaskMagicClient({ origin, session: () => ({ memberId: String(member.uid), continuity: getContinuity() }), transport: {
      async request(url, options) {
        let response = await send(jar, url, options, "sdk");
        if (options.method === "POST") {
          const params = new URLSearchParams(options.body);
          checkBody(params, member.uid !== noFriends.uid);
          if (loseLastResponse && member.uid === actor.uid && params.get("visitway") === "comment") {
            assert.equal(discarded, false);
            discarded = true;
            throw Error("Synthetic loss after the stock server responded");
          }
        }
        response = transform(new URL(url), response);
        return { status: response.status, url, body: response.body, contentType: response.headers["content-type"] ?? "",
          redirect: response.headers.location ? "opaque" : "none" };
      },
    } });
  }
  function checkBody(params, checkOptions) {
    assert.match(params.get("formhash"), /^[a-f0-9]{8}$/);
    assert.deepEqual(params.getAll("operation"), ["use", "use"]);
    assert.deepEqual(params.getAll("magicid"), [String(magicid), String(magicid)]);
    assert.deepEqual(params.getAll("usesubmit"), ["yes"]);
    assert.equal(params.get("handlekey"), "magics");
    if (checkOptions) {
      assert.equal(params.get("visitpoke"), params.get("visitway") === "poke" ? "4" : "1");
      assert.equal(params.get("visitmsg"), params.get("visitway") === "comment" ? "I'm here again" : "Just visiting");
    }
  }
  async function rawPrepare(jar, member = actor) {
    const bag = await send(jar, bagPath);
    assert.match(bag.body, /image\/magic\/visit\.gif/);
    assert.match(bag.body, new RegExp(`operation=(drop|sell)&(?:amp;)?magicid=${magicid}\\b`));
    assert.doesNotMatch(bag.body, new RegExp(`operation=use&(?:amp;)?magicid=${magicid}\\b`));
    const home = await send(jar, homePath(member));
    assert.match(home.body, /id="a_magic_visit" href="home\.php\?mod=magic&(?:amp;)?mid=visit"/);
    const rendered = await send(jar, formPath);
    assert.equal(rendered.status, 200);
    assert.match(rendered.headers["content-type"], xml);
    const form = rendered.body.match(/<form id="magicform"[\s\S]*?<\/form>/)?.[0];
    assert.ok(form, "Stock Visit form must be rendered inside the XML window");
    assert.match(form, /method="post" action="home\.php\?mod=magic&(?:amp;)?action=mybox&(?:amp;)?infloat=yes"/);
    const hash = form.match(/name="formhash" value="([a-f0-9]{8})"/)?.[1];
    assert.ok(hash);
    assert.deepEqual([...form.matchAll(/name="visitway"[^>]*value="(visit|poke|comment)"/g)].map(entry => entry[1]), ["visit", "poke", "comment"]);
    assert.match(form, /name="visitpoke" value="4"/);
    assert.match(form, /name="visitmsg" id="visitmsg_4"[^>]*value="I'm here again"/);
    shapes.form = [...form.matchAll(/<(?:input|button)\b[^>]*\bname="([^"\n]+)"[^>]*>/g)].map(entry => entry[1]);
    return hash;
  }
  async function rawWrite(jar, hash, mode) {
    const params = new URLSearchParams([
      ["formhash", hash], ["handlekey", "magics"], ["operation", "use"], ["magicid", String(magicid)], ["visitway", mode],
      ["visitmsg", mode === "comment" ? "I'm here again" : "Just visiting"], ["visitpoke", mode === "poke" ? "4" : "1"],
      ["usesubmit", "yes"], ["operation", "use"], ["magicid", String(magicid)],
    ]);
    checkBody(params, true);
    const response = await send(jar, postPath, { method: "POST", body: params.toString(), referer: origin + formPath });
    assert.equal(response.status, 200);
    assert.match(response.headers["content-type"], xml);
    return response;
  }
  const start = fixture("observe");
  const client = sdkMode ? sdk(session, actor) : null;
  const observers = [];
  for (const friend of friends) observers.push(await login(friend.username));
  const lonely = await login(noFriends.username);
  let stale;
  if (client) {
    assert.equal(typeof client.prepareVisitMagic, "function", "The installed SDK exposes contextual Visit preparation");
    const mismatched = sdk(session, actor, (url, reply) => url.searchParams.get("operation") !== "use" ? reply : ({
      ...reply, body: reply.body.replace(`name="magicid" value="${magicid}"`, 'name="magicid" value="999"'),
    }));
    assert.deepEqual(await mismatched.prepareVisitMagic(), { kind: "invalid-response" });
    let continuity = "original-session";
    const replaced = sdk(session, actor, (_url, response) => response, () => continuity);
    const old = await replaced.prepareVisitMagic();
    assert.equal(old.kind, "visit-magic-form");
    continuity = "replacement-session";
    assert.deepEqual(await replaced.confirmVisitMagic(old.form, { method: "visit" }, true), { kind: "session-changed" });
    assert.equal(trace.filter(row => row.method === "POST").length, 0);
    const duplicate = await client.prepareVisitMagic();
    assert.equal(duplicate.kind, "visit-magic-form");
    stale = duplicate.form;
  }
  for (const [mode, title] of controls) {
    const number = 3 - results.length;
    const prior = fixture("observe");
    if (client) {
      const prepared = await client.prepareVisitMagic();
      assert.equal(prepared.kind, "visit-magic-form");
      const { form } = prepared;
      assert.equal(form.count, number);
      assert.deepEqual(form.methods.map(item => item.value), ["visit", "poke", "comment"]);
      assert.equal(form.pokeIcons.length, 13);
      assert.equal(form.messages.length, 6);
      assert.deepEqual(fixture("observe"), prior);
      const sentBefore = trace.filter(row => row.method === "POST").length;
      assert.deepEqual(await client.confirmVisitMagic(form, { method: "visit" }, false), { kind: "not-confirmed" });
      assert.deepEqual(await client.confirmVisitMagic(form, { method: "poke", icon: "999" }, true), { kind: "invalid-input" });
      assert.equal(trace.filter(row => row.method === "POST").length, sentBefore);
      const choice = mode === "poke" ? { method: mode, icon: "4" } : mode === "comment" ? { method: mode, message: "I'm here again" } : { method: mode };
      const result = await client.confirmVisitMagic(form, choice, true);
      const lost = loseLastResponse && mode === "comment";
      assert.equal(result.kind, lost ? "uncertain" : "used", JSON.stringify(result));
      assert.equal(result.method, mode);
      assert.equal(result.remainingCount, number - 1);
      if (lost) assert.equal(result.recipients, null);
      else assert.deepEqual([...result.recipients].sort((a, b) => Number(a.memberId) - Number(b.memberId)),
        friends.map(friend => ({ memberId: String(friend.uid), username: friend.username })));
      assert.deepEqual(await client.confirmVisitMagic(form, choice, true), { kind: "invalid-input" });
      if (mode === "visit") assert.deepEqual(await client.confirmVisitMagic(stale, { method: "visit" }, true), { kind: "refused", code: "visit-offer-changed" });
      assert.equal(trace.filter(row => row.method === "POST").length, sentBefore + 1);
    } else {
      const hash = await rawPrepare(session);
      assert.deepEqual(fixture("observe"), prior);
      const receipt = await rawWrite(session, hash, mode);
      assert.ok(receipt.body.includes(title));
      for (const friend of friends) assert.match(receipt.body, new RegExp(`uid=${friend.uid}" title="${friend.username}"`));
      shapes[mode] = receipt.body.match(/var html =[\s\S]*?setMenuPosition\('fwin_magics', 'fwin_magics', '00'\);/)?.[0]
        ?.replace(/<img[^>]+>/g, "[avatar]") ?? null;
    }
    const after = fixture("observe");
    const spent = after.logs.at(-1);
    assert.deepEqual(after.logs.slice(0, -1), prior.logs);
    assert.deepEqual({ ...spent, dateline: 0 }, {
      uid: actor.uid, magicid, action: 2, dateline: 0, amount: 1, credit: 0, price: 0, targetid: actor.uid, idtype: "uid", targetuid: 0,
    });
    assert.deepEqual(after.inventory.filter(item => item.uid === actor.uid), number > 1 ? [{ uid: actor.uid, magicid, num: number - 1 }] : []);
    assert.deepEqual(after.inventory.filter(item => item.uid !== actor.uid), [{ uid: noFriends.uid, magicid, num: 1 }]);
    assert.deepEqual(after.catalog, start.catalog);
    const afterReadback = [];
    for (const [index, friend] of friends.entries()) {
      if (mode === "visit") {
        assert.deepEqual(after.visitors.find(row => row.uid === friend.uid && row.vuid === actor.uid), {
          uid: friend.uid, vuid: actor.uid, vusername: actor.username, dateline: spent.dateline,
        });
        const response = await send(observers[index], "/home.php?mod=space&do=friend&view=visitor");
        assert.ok(listed(response, actor), "The recipient's native visitor page shows the exact actor");
      } else if (mode === "poke") {
        assert.deepEqual(after.pokes.find(row => row.uid === friend.uid), {
          uid: friend.uid, fromuid: actor.uid, fromusername: actor.username, note: "", iconid: 4, dateline: spent.dateline,
        });
        const response = await send(observers[index], "/home.php?mod=spacecp&ac=poke");
        assert.ok(listed(response, actor) && response.body.includes("image/poke/jy.gif"), "The recipient's native inbox shows the exact poke");
      } else {
        const comment = after.comments.find(row => row.uid === friend.uid);
        assert.deepEqual({ ...comment, cid: 0 }, {
          cid: 0, uid: friend.uid, id: friend.uid, idtype: "uid", authorid: actor.uid, author: actor.username, message: "I'm here again", dateline: spent.dateline,
        });
        const response = await send(observers[index], `/home.php?mod=space&uid=${friend.uid}&do=wall`);
        assert.match(response.body, new RegExp(`<dd id="comment_${comment.cid}"[^>]*>I'm here again</dd>`));
      }
      afterReadback.push(friend.uid);
    }
    const logPage = await send(session, logPath);
    assert.match(logPage.body, /summary="Use Log"/);
    assert.ok(logPage.body.includes(seeds.magicName));
    const notes = after.notifications.filter(row => row.type === mode);
    assert.deepEqual(notes.map(row => row.uid), mode === "visit" ? [] : friends.map(friend => friend.uid));
    if (mode === "visit") assert.deepEqual(after.notifications, start.notifications);
    if (mode === "poke") assert.deepEqual(after.promptCategories, friends.map(friend => ({ uid: friend.uid, data: 'a:1:{s:4:"poke";i:1;}' })));
    else assert.deepEqual(after.promptCategories, prior.promptCategories);
    for (const note of notes) {
      const shape = { unread: note.new, authorId: note.authorid, author: note.author, dateline: note.dateline,
        category: note.category, fromId: note.from_id, fromType: note.from_idtype, count: note.from_num };
      assert.deepEqual(shape, { unread: 1, authorId: actor.uid, author: actor.username, dateline: spent.dateline,
        ...(mode === "poke" ? { category: 2, fromId: actor.uid, fromType: "pokequery", count: 1 }
          : { category: 0, fromId: 0, fromType: "", count: 0 }) });
    }
    assert.deepEqual(after.members, prior.members.map(member => ({ ...member,
      newprompt: member.newprompt + Number(mode !== "visit" && friends.some(friend => friend.uid === member.uid)),
    })));
    const unchanged = mode === "visit" ? ["pokes", "comments"] : mode === "poke" ? ["visitors", "comments"] : ["visitors", "pokes"];
    for (const projection of unchanged) assert.deepEqual(after[projection], prior[projection]);
    results.push({ mode, recipients: afterReadback, remaining: number - 1, exactUseLog: spent, notices: notes.map(({ uid, category, from_num }) => [uid, category, from_num]) });
  }
  const after = fixture("observe");
  if (sdkMode) {
    assert.deepEqual(await client.prepareVisitMagic(), { kind: "refused", code: "visit-not-owned" });
    const other = sdk(lonely, noFriends);
    const prepared = await other.prepareVisitMagic();
    assert.equal(prepared.kind, "visit-magic-form");
    assert.equal((await other.confirmVisitMagic(prepared.form, { method: "visit" }, true)).kind, "refused");
  } else {
    const form = await rawPrepare(lonely, noFriends);
    const refusal = await rawWrite(lonely, form, "visit");
    assert.match(refusal.body, /this magic item is only effective for your friends/i);
    shapes.refusal = refusal.body.match(/errorhandle_magics[^;]*;/)?.[0] ?? null;
  }
  assert.deepEqual(fixture("observe"), after);
  assert.deepEqual(blockedSDK, []);
  return { mode: sdkMode ? "installed-sdk" : "stock-browser-wire", results, noFriendsUnchanged: true, transmittedAppRequests: 0, discardedDeliveredResponse: discarded, shapes };
}
