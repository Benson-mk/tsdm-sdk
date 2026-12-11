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
  ]);
  writeFileSync(join(cwd, "admin.mjs"), consumer);
  const results = JSON.parse(run(process.execPath, ["admin.mjs"]));
  writeFileSync(join(cwd, "native-admin-session.mjs"), sessionConsumer);
  const nativeSession = JSON.parse(run(process.execPath, ["native-admin-session.mjs"]));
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
      },
      null,
      2,
    ),
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
