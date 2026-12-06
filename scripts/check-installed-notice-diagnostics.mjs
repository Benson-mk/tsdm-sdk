import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

assert.match(process.version, /^v26\./);
assert.ok(process.argv[2], "Pass the exact SDK candidate archive");
const archive = resolve(process.argv[2]);
const suite = process.argv[3] === "--quiet" ? "quiet" : "diagnostics";
const consumerFile = `${suite}.mts`;
const root = fileURLToPath(new URL("../", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "tsdm-notice-diagnostics-"));
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const run = (command, args) => execFileSync(command, args, { cwd, encoding: "utf8" });
try {
  const consumer = join(root, "tests/notices", consumerFile);
  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}\n');
  copyFileSync(consumer, join(cwd, consumerFile));
  run("npm", ["install", "--offline", "--ignore-scripts", "--engine-strict", "--no-audit",
    "--no-fund", "--cache", join(cwd, "cache"), archive]);
  const lock = JSON.parse(readFileSync(join(cwd, "package-lock.json"), "utf8"));
  assert.deepEqual(Object.keys(lock.packages), ["", "node_modules/tsdm-sdk"]);
  assert.equal(lock.packages["node_modules/tsdm-sdk"].integrity,
    "sha512-" + createHash("sha512").update(readFileSync(archive)).digest("base64"));
  const observed = JSON.parse(run(process.execPath, [consumerFile]));
  const guide = readFileSync(join(cwd, "node_modules/tsdm-sdk/docs/notices.md"), "utf8");
  const example = guide.match(/^```ts\n([\s\S]+?)^```$/m)?.[1];
  assert.ok(example, "Packed notice guide TypeScript example");
  writeFileSync(join(cwd, "notice-guide.ts"), example);
  const tsc = join(root, "node_modules/typescript/bin/tsc");
  run(process.execPath, [tsc, "--strict", "--noEmit", "--module", "NodeNext",
    "--lib", "ES2023", "--typeRoots", join(root, "node_modules/@types"), "--types", "node", consumerFile, "notice-guide.ts"]);
  const pollOnly = run(process.execPath, ["notice-guide.ts"]).trim();
  const acknowledge = run(process.execPath, ["notice-guide.ts", "--acknowledge"]).trim();
  assert.equal(pollOnly, "[ '26771' ] complete exhausted");
  assert.equal(acknowledge, `${pollOnly}\ncleared`);
  const quietAcknowledge = suite === "quiet"
    ? run(process.execPath, ["notice-guide.ts", "--quiet-required", "--acknowledge"]).trim()
    : undefined;
  if (suite === "quiet") assert.equal(quietAcknowledge, `${pollOnly}\nroute=quiet\ncleared`);
  console.log(JSON.stringify({
    node: process.version,
    npm: run("npm", ["--version"]).trim(),
    typescript: run(process.execPath, [tsc, "--version"]).trim(),
    archiveSHA256: hash(archive),
    inputs: { runner: hash(fileURLToPath(import.meta.url)), consumer: hash(consumer) },
    guideOutput: { pollOnly, acknowledge, quietAcknowledge },
    observed,
  }, null, 2));
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
