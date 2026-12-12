import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

assert.match(process.version, /^v26\./);
const archive = resolve(process.argv[2] ?? "dist/tsdm-sdk-0.1.0.tgz");
const directory = mkdtempSync(join(tmpdir(), "tsdm-moderator-panel-"));
const source = new URL(
  "../tests/install/moderator-queues.mjs",
  import.meta.url,
);
const nativeQueueSource = new URL("../tests/install/native-modcp.mjs", import.meta.url);
const nativeReportsSource = new URL("../tests/install/native-modcp-reports.mjs", import.meta.url);
const nativeSearchSource = new URL("../tests/install/native-modcp-search.mjs", import.meta.url);
const digest = (bytes, algorithm = "sha256", encoding = "hex") =>
  createHash(algorithm).update(bytes).digest(encoding);
const run = (file, args) =>
  execFileSync(file, args, { cwd: directory, encoding: "utf8" });
try {
  writeFileSync(
    join(directory, "package.json"),
    '{"private":true,"type":"module"}\n',
  );
  copyFileSync(source, join(directory, "consumer.mjs"));
  run("npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--engine-strict",
    "--no-audit",
    "--no-fund",
    "--cache",
    join(directory, "cache"),
    archive,
  ]);
  const lock = JSON.parse(
    readFileSync(join(directory, "package-lock.json"), "utf8"),
  );
  const bytes = readFileSync(archive);
  assert.deepEqual(Object.keys(lock.packages), ["", "node_modules/tsdm-sdk"]);
  const installed = lock.packages["node_modules/tsdm-sdk"];
  assert.equal(
    installed.integrity,
    "sha512-" + digest(bytes, "sha512", "base64"),
  );
  const { results } = JSON.parse(run(process.execPath, ["consumer.mjs"]));
  const docs = join(directory, "node_modules", "tsdm-sdk", "docs");
  const guide = readFileSync(join(docs, "moderator-queues.md"), "utf8");
  assert.equal(
    guide,
    readFileSync(
      new URL("../docs/moderator-queues.md", import.meta.url),
      "utf8",
    ),
  );
  assert.match(
    readFileSync(join(docs, "../README.md"), "utf8"),
    /\]\(docs\/moderator-queues.md\)/,
  );
  for (const link of ["account.md", "../README.md#tasks"]) {
    assert.ok(guide.includes(`](${link})`));
    const [name, fragment] = link.split("#");
    const text = readFileSync(join(docs, name), "utf8");
    if (fragment) assert.match(text, /^## Tasks$/m);
  }
  const snippet = /^```ts\n([\s\S]+?)^```$/m.exec(guide)?.[1];
  assert.ok(snippet);
  writeFileSync(join(directory, "guide.ts"), snippet);
  writeFileSync(
    join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        target: "ES2023",
        lib: ["ES2023"],
        types: [],
        strict: true,
        exactOptionalPropertyTypes: true,
      },
      files: ["guide.ts"],
    }),
  );
  const tsc = new URL("../node_modules/typescript/bin/tsc", import.meta.url)
    .pathname;
  run(process.execPath, [tsc, "--project", "tsconfig.json"]);
  copyFileSync(
    new URL("../tests/install/moderator-queues-guide.mjs", import.meta.url),
    join(directory, "guide-run.mjs"),
  );
  results.push(JSON.parse(run(process.execPath, ["guide-run.mjs"])));
  copyFileSync(nativeSearchSource, join(directory, "native-modcp-search.mjs"));
  const nativeSearch = JSON.parse(run(process.execPath, ["native-modcp-search.mjs"]));
  assert.equal(nativeSearch.cases, nativeSearch.results.length);
  assert.equal(nativeSearch.cases, nativeSearch.searchCases + nativeSearch.deleteCases);
  copyFileSync(nativeReportsSource, join(directory, "native-modcp-reports.mjs"));
  const nativeReports = JSON.parse(run(process.execPath, ["native-modcp-reports.mjs"]));
  assert.equal(nativeReports.cases, nativeReports.results.length);
  copyFileSync(nativeQueueSource, join(directory, "native-modcp.mjs"));
  const nativeQueue = JSON.parse(run(process.execPath, ["native-modcp.mjs"]));
  assert.equal(nativeQueue.cases, nativeQueue.results.length);
  for (const { requests } of [...nativeSearch.results, ...nativeReports.results, ...nativeQueue.results]) {
    for (const { url } of requests) assert.doesNotMatch(decodeURIComponent(url), /tsdmapp|tsdmform|tsdmv|nodoc/i);
  }
  console.log(
    JSON.stringify(
      {
        node: process.version,
        package: installed.version,
        archiveSHA256: digest(bytes),
        consumerSHA256: digest(readFileSync(source)),
        nativeSearchConsumerSHA256: digest(readFileSync(nativeSearchSource)),
        nativeSearch,
        nativeReportsConsumerSHA256: digest(readFileSync(nativeReportsSource)),
        nativeReports,
        nativeQueueConsumerSHA256: digest(readFileSync(nativeQueueSource)),
        nativeQueue,
        guideSHA256: digest(guide),
        typescript: run(process.execPath, [tsc, "--version"]).trim(),
        results,
      },
      null,
      2,
    ),
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
