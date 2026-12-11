import assert from "node:assert/strict";

const inbox = "/home.php?mod=space&do=notice";
const postView = `${inbox}&view=mypost&type=post`;
const systemView = `${inbox}&view=system`;
const policy = "native-quiet-required";

export async function exerciseNoticePages({ origin, pageSession, pageClient, ackClient, fixture, overlap }) {
  const state = () => fixture("ack-observe");
  const seed = name => fixture("seed-notice-page", name);
  const poll = () => ackClient.pollUnreadNotices({ since: 0, coverage: "account", policy });
  const dispatch = path => {
    const handoff = pageClient.prepareNativeNoticePage(new URL(path, origin).href);
    assert.equal(handoff.kind, "handoff");
    return pageClient.openNativeNoticePage(handoff);
  };
  const page = async path => {
    const result = await dispatch(path);
    assert.equal(result.kind, "notices", `${path}: ${JSON.stringify(result)}`);
    assert.equal(result.readEffect, "possible");
    return result;
  };
  const ignore = async path => {
    assert.equal(pageClient.prepareNativeNoticePage(new URL(path, origin).href).kind, "not-prepared");
    const response = await pageSession.request(path);
    assert.equal(response.status, 200);
    assert.match(response.body, /Native notice page fixture/);
  };
  const unread = snapshot => snapshot.rows.filter(row => Number(row.new) === 1);
  const readFlags = snapshot => snapshot.rows.filter(row => Number(row.new) === 0);
  const summary = [];
  function expectPrompt(snapshot, total, categories, other) {
    assert.equal(Number(snapshot.prompts.newprompt), total);
    assert.equal(Number(snapshot.prompts.newpm), 7);
    assert.deepEqual(snapshot.category, categories);
    assert.deepEqual(snapshot.other, other);
  }

  seed("paged");
  const original = state();
  const other = original.other;
  const second = await page(`${postView}&page=2&isread=1`);
  assert.equal(second.pages.current, "2");
  assert.deepEqual(second.entries.map(row => row.id), original.rows.filter(row => row.type === "post").slice(0, 2).reverse().map(row => String(row.id)));
  let after = state();
  assert.deepEqual(unread(after).map(row => row.type), ["rate", "system"]);
  assert.equal(readFlags(after).length, 32);
  assert.ok(readFlags(after).every(row => Number(row.from_num) === 0));
  expectPrompt(after, 2, { rate: 1, system: 1 }, other);
  const implicit = await page(`${inbox}&view=mypost`);
  assert.deepEqual(implicit.entries.map(row => row.id), after.rows.filter(row => row.type === "rate").map(row => String(row.id)));
  after = state();
  assert.deepEqual(unread(after).map(row => row.type), ["system"]);
  expectPrompt(after, 1, { system: 1 }, other);
  await ignore(`${inbox}&ignore=all`);
  after = state();
  assert.equal(unread(after).length, 0);
  assert.equal(after.rows.length, original.rows.length);
  expectPrompt(after, 0, [], other);
  summary.push("page-two-clears-off-page", "implicit-badged-subtype", "explicit-ignore-all");

  seed("implicit-paged");
  const beforeImplicit = state();
  const selected = await page(`${inbox}&view=mypost`);
  assert.equal(selected.pages.current, "1");
  assert.equal(selected.entries.length, 30);
  const next = selected.pages.links.find(link => new URL(link.url).searchParams.get("page") === "2");
  assert.ok(next, "The selected native subtype must retain a second-page link");
  assert.equal(new URL(next.url).searchParams.get("type"), "rate");
  const remaining = await page(next.url);
  assert.equal(remaining.pages.current, "2");
  assert.deepEqual(remaining.entries.map(row => row.id), beforeImplicit.rows.filter(row => row.type === "rate").slice(0, 1).map(row => String(row.id)));
  after = state();
  assert.deepEqual(unread(after).map(row => row.type), ["system"]);
  expectPrompt(after, 1, { system: 1 }, other);
  summary.push("implicit-subtype-pagination");

  seed("read-first-page");
  const history = await page(postView);
  assert.equal(history.entries.length, 30);
  after = state();
  assert.deepEqual(unread(after).map(row => row.type), ["post", "system"]);
  expectPrompt(after, 1, { system: 1 }, other);
  summary.push("read-only-visible-page-removes-bucket");

  seed("category");
  assert.equal((await page(systemView)).entries.length, 2);
  after = state();
  assert.deepEqual(unread(after).map(row => row.type), ["post"]);
  expectPrompt(after, 2, { post: 1, magic: 1 }, other);
  seed("category");
  await ignore(`${systemView}&ignore=all`);
  after = state();
  assert.equal(unread(after).length, 0);
  expectPrompt(after, 2, { post: 1, magic: 1 }, other);
  summary.push("category-row-scope-and-bucket", "ignore-with-category-retains-other-buckets");

  seed("follow-only");
  assert.equal((await page(systemView)).entries.length, 0);
  after = state();
  assert.deepEqual(unread(after).map(row => row.type), ["follow"]);
  expectPrompt(after, 0, { follow: 1 }, other);
  summary.push("follow-only-total-fallback");

  for (const pageFirst of [true, false]) {
    seed("overlap");
    const proof = await poll();
    assert.equal(proof.accountCoverage, "exhausted");
    assert.equal(proof.rows.length, 2);
    const staged = fixture("place-notice-page-cutoff", String(proof.nextSince));
    const open = () => page(systemView);
    const acknowledge = () => ackClient.acknowledgeAllUnreadNotices(proof);
    const { results, waits } = await overlap(staged.id, ...(pageFirst ? [open, acknowledge] : [acknowledge, open]));
    assert.deepEqual(waits, ["grouped-notice-row", "recipient-member-row"]);
    assert.deepEqual(results[pageFirst ? 1 : 0], { kind: pageFirst ? "cleared" : "newer-unread" });
    assert.deepEqual(results[pageFirst ? 0 : 1].entries.map(row => row.id), [staged.id]);
    const committed = state();
    assert.deepEqual(unread(committed).map(row => row.type), pageFirst ? [] : ["post"]);
    expectPrompt(committed, pageFirst ? 0 : 1, pageFirst ? [] : { post: 1 }, other);
    summary.push(pageFirst ? "category-commits-before-cutoff" : "cutoff-defers-before-category");
  }

  seed("overlap");
  const prior = state();
  fixture("inject-ack-failure");
  const rejected = await dispatch(inbox);
  assert.equal(rejected.kind, "unavailable");
  assert.equal(rejected.readEffect, "unknown");
  assert.deepEqual(state(), prior);
  fixture("remove-ack-failure");
  summary.push("notice-page-storage-failure-rolls-back");
  return summary;
}
