import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

assert.match(process.version, /^v26\./);
const archive = resolve(process.argv[2] ?? "dist/tsdm-sdk-0.1.0.tgz");
const bytes = readFileSync(archive);
const hash = (input, algorithm = "sha256", encoding = "hex") =>
  createHash(algorithm).update(input).digest(encoding);
const consumer = readFileSync(
  new URL("../tests/install/admin.mjs", import.meta.url),
);
const sessionConsumer = readFileSync(new URL("../tests/install/native-admin-session.mjs", import.meta.url));
const creditSetConsumer = readFileSync(new URL("../tests/install/native-admin-credit-set.mjs", import.meta.url));
const reportsConsumer = readFileSync(new URL("../tests/install/native-admin-reports.mjs", import.meta.url));
const rewardConsumer = readFileSync(new URL("../tests/install/native-admin-credit-reward.mjs", import.meta.url));
const authoredConsumer = readFileSync(new URL("../tests/install/native-admin-authored-posts.mjs", import.meta.url));
const authoredPins = JSON.parse(readFileSync(new URL("../evidence/admin/native-authored-post-pins.json", import.meta.url)));
const authoredSource = process.env.TSDM_DISCUZ_UPSTREAM;
if (authoredSource) {
  for (const [file, digest] of Object.entries(authoredPins.discuz.files)) {
    assert.equal(hash(readFileSync(join(authoredSource, file))), digest, file);
  }
}
const cwd = mkdtempSync(join(tmpdir(), "tsdm-admin-consumer-"));
const run = (command, args) =>
  execFileSync(command, args, { cwd, encoding: "utf8" });
try {
  writeFileSync(
    join(cwd, "package.json"),
    '{"private":true,"type":"module"}\n',
  );
  run("npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--engine-strict",
    "--no-audit",
    "--no-fund",
    "--cache",
    join(cwd, "cache"),
    archive,
  ]);
  const lock = JSON.parse(readFileSync(join(cwd, "package-lock.json")));
  assert.deepEqual(Object.keys(lock.packages), ["", "node_modules/tsdm-sdk"]);
  const pkg = lock.packages["node_modules/tsdm-sdk"];
  assert.equal(pkg.integrity, `sha512-${hash(bytes, "sha512", "base64")}`);
  const installed = join(cwd, "node_modules", "tsdm-sdk");
  const guide = readFileSync(join(installed, "docs", "admin.md"));
  assert.match(
    readFileSync(join(installed, "README.md"), "utf8"),
    /\]\(docs\/admin\.md\)/,
  );
  for (const link of guide.toString().matchAll(/\]\(([a-z-]+\.md)\)/g))
    readFileSync(join(installed, "docs", link[1]));
  const example = /^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(example);
  writeFileSync(join(cwd, "example.mts"), example[1]);
  const nativeExample = /## Native ACP sessions[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(nativeExample);
  writeFileSync(join(cwd, "native-session-example.mts"), nativeExample[1]);
  const cleanupExample = /### Combine a restriction with Miscellaneous cleanup[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(cleanupExample);
  writeFileSync(join(cwd, "native-cleanup-example.mts"), cleanupExample[1]);
  const restrictionExample = /## Native ACP member restrictions[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(restrictionExample);
  writeFileSync(join(cwd, "native-restriction-example.mts"), restrictionExample[1]);
  const avatarExample = /## Native ACP avatar reset[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(avatarExample);
  writeFileSync(join(cwd, "native-avatar-example.mts"), avatarExample[1]);
  const commentsExample = /## Native ACP post-comment cleanup[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(commentsExample);
  writeFileSync(join(cwd, "native-post-comment-example.mts"), commentsExample[1]);
  const authoredExample = /## Native ACP authored-post inventory[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(authoredExample);
  writeFileSync(join(cwd, "native-authored-post-example.mts"), authoredExample[1]);
  const creditSetExample = /## Native ACP credit editor[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(creditSetExample);
  writeFileSync(join(cwd, "native-credit-set-example.mts"), creditSetExample[1]);
  const reportsExample = /## Native ACP reports[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(reportsExample);
  writeFileSync(join(cwd, "native-reports-example.mts"), reportsExample[1]);
  const rewardExample = /## Native ACP batch credit rewards[\s\S]*?^```ts\n([\s\S]+?)^```$/m.exec(guide.toString());
  assert.ok(rewardExample);
  writeFileSync(join(cwd, "native-credit-reward-example.mts"), rewardExample[1]);
  writeFileSync(join(cwd, "empty-types.d.ts"), "");
  run(process.execPath, [
    resolve("node_modules/typescript/bin/tsc"),
    "--strict",
    "--target",
    "es2024",
    "--lib",
    "es2024",
    "--module",
    "nodenext",
    "--types",
    join(cwd, "empty-types.d.ts"),
    "example.mts",
    "native-session-example.mts",
    "native-cleanup-example.mts",
    "native-restriction-example.mts",
    "native-avatar-example.mts",
    "native-post-comment-example.mts",
    "native-authored-post-example.mts",
    "native-credit-set-example.mts",
    "native-credit-reward-example.mts",
    "native-reports-example.mts",
  ]);
  writeFileSync(join(cwd, "admin.mjs"), consumer);
  const results = JSON.parse(run(process.execPath, ["admin.mjs"]));
  writeFileSync(join(cwd, "native-admin-session.mjs"), sessionConsumer);
  const nativeSession = JSON.parse(run(process.execPath, ["native-admin-session.mjs"]));
  writeFileSync(join(cwd, "native-admin-credit-set.mjs"), creditSetConsumer);
  const nativeCreditSet = JSON.parse(run(process.execPath, ["native-admin-credit-set.mjs"]));
  assert.equal(nativeCreditSet.cases, nativeCreditSet.results.length);
  const creditRequests = nativeCreditSet.results.flatMap(({ requests }) => requests);
  const appAttempts = creditRequests.filter(({ url }) => /tsdmapp/i.test(decodeURIComponent(url))).length;
  assert.equal(appAttempts, 0);
  for (const { requests } of nativeCreditSet.results) {
    assert.ok(requests.filter(({ method }) => method === "POST").length <= 1);
  }
  writeFileSync(join(cwd, "native-admin-reports.mjs"), reportsConsumer);
  const nativeReports = JSON.parse(run(process.execPath, ["native-admin-reports.mjs"]));
  assert.equal(nativeReports.cases, nativeReports.results.length);
  const reportRequests = nativeReports.results.flatMap(({ requests }) => requests);
  const reportAppAttempts = reportRequests.filter(({ url }) => /tsdmapp/i.test(decodeURIComponent(url))).length;
  assert.equal(reportAppAttempts, 0);
  for (const { requests } of nativeReports.results) {
    assert.ok(requests.filter(({ method }) => method === "POST").length <= 1);
  }
  writeFileSync(join(cwd, "native-admin-credit-reward.mjs"), rewardConsumer);
  const nativeCreditReward = JSON.parse(run(process.execPath, ["native-admin-credit-reward.mjs"]));
  assert.equal(nativeCreditReward.cases, nativeCreditReward.results.length);
  const rewardRequests = nativeCreditReward.results.flatMap(({ requests }) => requests);
  const rewardAppAttempts = rewardRequests.filter(({ url }) => /tsdmapp/i.test(decodeURIComponent(url))).length;
  assert.equal(rewardAppAttempts, 0);
  for (const { requests } of nativeCreditReward.results) {
    assert.ok(requests.filter(({ method }) => method === "POST").length <= 1);
  }
  writeFileSync(join(cwd, "native-admin-authored-posts.mjs"), authoredConsumer);
  const nativeAuthoredPosts = JSON.parse(run(process.execPath, ["native-admin-authored-posts.mjs"]));
  assert.equal(nativeAuthoredPosts.cases, nativeAuthoredPosts.results.length);
  const authoredRequests = nativeAuthoredPosts.results.flatMap(({ requests }) => requests);
  const authoredAppAttempts = authoredRequests.filter(({ url }) => /tsdmapp/i.test(decodeURIComponent(url))).length;
  assert.equal(authoredAppAttempts, 0);
  assert.ok(authoredRequests.filter(({ method }) => method === "POST").every(({ effect }) => effect === false));
  console.log(
    JSON.stringify(
      {
        node: process.version,
        package: `tsdm-sdk@${pkg.version}`,
        archiveSHA256: hash(bytes),
        lockfileIntegrity: pkg.integrity,
        consumerSHA256: hash(consumer),
        guideSHA256: hash(guide),
        results,
        nativeSessionSHA256: hash(sessionConsumer),
        nativeSession,
        nativeCreditSetSHA256: hash(creditSetConsumer),
        nativeCreditSet: { ...nativeCreditSet, requests: creditRequests.length,
          posts: creditRequests.filter(({ method }) => method === "POST").length, appAttempts },
        nativeReportsSHA256: hash(reportsConsumer),
        nativeReports: { ...nativeReports, requests: reportRequests.length,
          posts: reportRequests.filter(({ method }) => method === "POST").length, appAttempts: reportAppAttempts },
        nativeCreditRewardSHA256: hash(rewardConsumer),
        nativeCreditReward: { ...nativeCreditReward, requests: rewardRequests.length,
          posts: rewardRequests.filter(({ method }) => method === "POST").length, appAttempts: rewardAppAttempts },
        nativeAuthoredPostsSHA256: hash(authoredConsumer),
        nativeAuthoredPosts: { ...nativeAuthoredPosts, requests: authoredRequests.length, appAttempts: authoredAppAttempts },
      },
      null,
      2,
    ),
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
