import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { createServer, request } from "node:https";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

assert.match(process.version, /^v26\./);
const script = fileURLToPath(import.meta.url);
if (process.argv[2] !== "--consumer") {
  assert.ok(
    [3, 4].includes(process.argv.length),
    "Pass the versioned SDK tarball and optional --legacy",
  );
  const legacy = process.argv[3] === "--legacy";
  assert.ok(process.argv.length === 3 || legacy);
  const archive = resolve(process.argv[2]);
  const cwd = mkdtempSync(join(tmpdir(), "tsdm-sign-in-consumer-"));
  try {
    writeFileSync(
      join(cwd, "package.json"),
      '{"private":true,"type":"module"}\n',
    );
    execFileSync(
      "npm",
      [
        "install",
        "--offline",
        "--ignore-scripts",
        "--engine-strict",
        "--no-audit",
        "--no-fund",
        "--cache",
        join(cwd, "cache"),
        archive,
      ],
      { cwd },
    );
    copyFileSync(script, join(cwd, "sign-in.mjs"));
    const typeConsumers = ["sign-in-legacy.ts"];
    if (!legacy) typeConsumers.push("sign-in-diagnostics.ts");
    for (const consumer of typeConsumers) {
      copyFileSync(
        join(dirname(script), "../tests/install", consumer),
        join(cwd, consumer),
      );
    }
    const compiler = spawnSync(
      process.execPath,
      [
        join(dirname(script), "../node_modules/typescript/bin/tsc"),
        "--ignoreConfig",
        "--strict",
        "--noEmit",
        "--module",
        "NodeNext",
        "--lib",
        "ES2023",
        ...typeConsumers,
      ],
      { cwd, encoding: "utf8" },
    );
    if (compiler.error) throw compiler.error;
    if (compiler.status !== 0)
      process.stderr.write(compiler.stdout + compiler.stderr);
    const child = spawnSync(
      process.execPath,
      ["sign-in.mjs", "--consumer", ...(legacy ? ["--legacy"] : [])],
      {
        cwd,
        encoding: "utf8",
      },
    );
    if (child.error) throw child.error;
    if (child.stderr) process.stderr.write(child.stderr);
    const bytes = readFileSync(archive);
    const installed = JSON.parse(
      readFileSync(join(cwd, "node_modules/tsdm-sdk/package.json"), "utf8"),
    );
    const lock = JSON.parse(
      readFileSync(join(cwd, "package-lock.json"), "utf8"),
    );
    const integrity =
      "sha512-" + createHash("sha512").update(bytes).digest("base64");
    assert.equal(lock.packages["node_modules/tsdm-sdk"].integrity, integrity);
    console.log(
      JSON.stringify(
        {
          archive: basename(archive),
          version: installed.version,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          integrity,
          node: process.version,
          legacyTypecheck: compiler.status === 0,
          ...(!legacy && { diagnosticsTypecheck: compiler.status === 0 }),
          scenarios: JSON.parse(child.stdout),
        },
        null,
        2,
      ),
    );
    process.exitCode = compiler.status === 0 && child.status === 0 ? 0 : 1;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
} else {
  const { createAccountClient } = await import("tsdm-sdk");
  const credentials = {
    loginField: "username",
    identifier: "fictional-member",
    password: "fictional-password",
  };
  const status = (uid) => ({ ok: 1, uid, version: "fixture", api: 4 });
  const challenge = {
    status: 503,
    headers: { "CF-Mitigated": "challenge", "CF-Ray": "abcd-Fixture" },
  };
  const legacy = process.argv[3] === "--legacy";
  const end = (outcome, stage, loginDispatch) => ({
    ...outcome,
    ...(!legacy && {
      challenge: {
        stage,
        loginDispatch,
        diagnostics: { requestId: "abcd-Fixture" },
      },
    }),
  });
  const loginForm =
    '<form name="login" method="post" action="/member.php?mod=logging&amp;action=login&amp;loginsubmit=yes&amp;handlekey=login&amp;loginhash=fictional"><input name="formhash" value="abcdef12"></form>';
  const loginSuccess =
    "<script>succeedhandle_login('/', 'Welcome', {'username':'fictional-member','uid':'31'});</script>";
  const healthyOrder = [
    "GET initial-status",
    "GET login-form",
    "POST login-submit",
    "GET final-status",
  ];
  const scenarios = [
    {
      name: "initial status challenge",
      faults: { "initial-status": challenge },
      expected: end({ kind: "unavailable" }, "initial-identity", "none"),
      order: ["GET initial-status", "GET initial-native"],
    },
    {
      name: "initial native identity challenge",
      faults: {
        "initial-status": { status: 503 },
        "initial-native": challenge,
      },
      expected: end({ kind: "unavailable" }, "initial-identity", "none"),
      order: ["GET initial-status", "GET initial-native"],
    },
    {
      name: "status challenge with native guest and host stopping before credentials",
      faults: {
        "initial-status": challenge,
        "initial-native": {
          status: 200,
          body: "<script>var discuz_uid = '0';</script>",
        },
      },
      stopOnRecoveredChallenge: true,
      expected: end({ kind: "guest" }, "initial-identity", "none"),
      order: ["GET initial-status", "GET initial-native"],
    },
    {
      name: "rate-limited status with native guest",
      faults: {
        "initial-status": { status: 429 },
        "initial-native": {
          status: 200,
          body: "<script>var discuz_uid = '0';</script>",
        },
      },
      identityOnly: true,
      expected: { kind: "guest" },
      order: ["GET initial-status", "GET initial-native"],
    },
    {
      name: "rate-limited status with native identity challenge",
      faults: {
        "initial-status": { status: 429 },
        "initial-native": challenge,
      },
      expected: end({ kind: "rate-limited" }, "initial-identity", "none"),
      order: ["GET initial-status", "GET initial-native"],
    },
    {
      name: "login form challenge",
      faults: { "login-form": { ...challenge, status: 403 } },
      expected: end(
        {
          kind: "browser",
          reason: "login",
          destination: "/member.php?mod=logging&action=login",
        },
        "login-form",
        "none",
      ),
      order: healthyOrder.slice(0, 2),
    },
    {
      name: "credential POST challenge",
      faults: { "login-submit": challenge },
      expected: end({ kind: "uncertain" }, "login-submit", "possible"),
      order: healthyOrder.slice(0, 3),
    },
    {
      name: "plain 503 after credential dispatch",
      faults: { "login-submit": { status: 503 } },
      expected: { kind: "uncertain" },
      order: healthyOrder.slice(0, 3),
    },
    {
      name: "rate limit after credential dispatch",
      faults: {
        "login-submit": { status: 429, headers: { "Retry-After": "5" } },
      },
      expected: { kind: "uncertain" },
      order: healthyOrder.slice(0, 3),
    },
    {
      name: "final identity rate limit",
      faults: { "final-status": { status: 429 } },
      expected: { kind: "rate-limited" },
      order: [...healthyOrder, "GET final-native"],
    },
    {
      name: "final status challenge",
      faults: { "final-status": challenge },
      expected: end({ kind: "unavailable" }, "final-identity", "possible"),
      order: [...healthyOrder, "GET final-native"],
    },
    {
      name: "final native identity challenge",
      faults: { "final-status": { status: 503 }, "final-native": challenge },
      expected: end({ kind: "unavailable" }, "final-identity", "possible"),
      order: [...healthyOrder, "GET final-native"],
    },
    {
      name: "final status challenge with successful native identity",
      faults: {
        "final-status": challenge,
        "final-native": {
          status: 200,
          body: "<script>var discuz_uid = '31';</script>",
        },
      },
      expected: end({ kind: "member", id: "31" }, "final-identity", "possible"),
      order: [...healthyOrder, "GET final-native"],
    },
    {
      name: "healthy sign-in",
      faults: {},
      expected: { kind: "member", id: "31" },
      order: healthyOrder,
    },
    {
      name: "plain 503",
      faults: {
        "initial-status": { status: 503 },
        "initial-native": { status: 503 },
      },
      expected: { kind: "unavailable" },
      order: ["GET initial-status", "GET initial-native"],
    },
    {
      name: "rate limit",
      faults: {
        "initial-status": { status: 429, headers: { "Retry-After": "5" } },
      },
      expected: { kind: "rate-limited" },
      order: ["GET initial-status", "GET initial-native"],
    },
  ];
  const directory = mkdtempSync(join(tmpdir(), "tsdm-sign-in-tls-"));
  const results = [];
  try {
    // Generate a disposable trust anchor for this loopback origin only.
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        "key.pem",
        "-out",
        "cert.pem",
      ],
      { cwd: directory, stdio: "pipe" },
    );
    const key = readFileSync(join(directory, "key.pem"));
    const cert = readFileSync(join(directory, "cert.pem"));
    for (const {
      name,
      faults,
      expected,
      order,
      identityOnly,
      stopOnRecoveredChallenge,
    } of scenarios) {
      const requests = [];
      let loginPosts = 0;
      let expectedPost = false;
      const server = createServer({ key, cert }, async (incoming, outgoing) => {
        const url = new URL(incoming.url, "https://127.0.0.1");
        let route = "unexpected";
        let body = "";
        if (
          url.pathname === "/plugin.php" &&
          url.searchParams.get("action") === "status"
        ) {
          route = loginPosts ? "final-status" : "initial-status";
          body = JSON.stringify(status(loginPosts ? 31 : 0));
        } else if (
          url.pathname === "/home.php" &&
          url.searchParams.get("mod") === "spacecp"
        ) {
          route = loginPosts ? "final-native" : "initial-native";
        } else if (
          url.pathname === "/member.php" &&
          url.searchParams.get("action") === "login"
        ) {
          if (incoming.method === "POST") {
            route = "login-submit";
            loginPosts++;
            let submitted = "";
            for await (const chunk of incoming) submitted += chunk;
            const fields = new URLSearchParams(submitted);
            expectedPost =
              fields.get("username") === credentials.identifier &&
              fields.get("password") === credentials.password;
            body = loginSuccess;
          } else {
            route = "login-form";
            body = loginForm;
          }
        }
        requests.push(`${incoming.method} ${route}`);
        const fault = faults[route];
        outgoing
          .writeHead(fault?.status ?? 200, fault?.headers)
          .end(fault?.body ?? (fault ? "<html>Fixture response</html>" : body));
      });
      await new Promise((ready, reject) =>
        server.once("error", reject).listen(0, "127.0.0.1", ready),
      );
      try {
        const origin = `https://127.0.0.1:${server.address().port}`;
        const client = createAccountClient({
          origin,
          session: () => "fictional-jar",
          transport: {
            request(url, { method, body, fresh, effect, session }) {
              assert.equal(fresh, true);
              assert.equal(session, "fictional-jar");
              assert.equal(effect, method === "POST");
              assert.equal(new URL(url).origin, origin);
              return new Promise((respond, reject) => {
                const sent = request(
                  url,
                  {
                    method,
                    ca: cert,
                    ...(body !== undefined && {
                      headers: {
                        "Content-Type": "application/x-www-form-urlencoded",
                      },
                    }),
                  },
                  async (response) => {
                    try {
                      response.setEncoding("utf8");
                      let body = "";
                      for await (const chunk of response) body += chunk;
                      respond({
                        url,
                        status: response.statusCode,
                        redirect: "none",
                        contentType: "text/html",
                        headers: response.headersDistinct,
                        body,
                      });
                    } catch (error) {
                      reject(error);
                    }
                  },
                );
                sent.on("error", reject).end(body);
              });
            },
          },
        });
        async function signIn() {
          const initial = await client.readIdentity();
          if (initial.kind !== "guest" || identityOnly) return initial;
          // On the legacy run, observe the same read without a diagnostic-aware host.
          if (stopOnRecoveredChallenge && (legacy || initial.challenge))
            return initial;
          const form = await client.openLoginForm();
          if (form.kind !== "login-form") return form;
          const submitted = await client.submitLogin(form, credentials);
          assert.deepEqual(await client.submitLogin(form, credentials), {
            kind: "invalid",
          });
          if (submitted.kind !== "signed-in") return submitted;
          return client.readIdentity({ stage: "final-identity" });
        }
        const outcome = await signIn();
        const expectedPosts = order.filter((step) =>
          step.startsWith("POST"),
        ).length;
        let pass = true;
        try {
          const publicOutcome =
            outcome.kind === "browser" &&
            outcome.destination === origin + expected.destination
              ? { ...outcome, destination: expected.destination }
              : outcome;
          assert.deepEqual(publicOutcome, expected);
          assert.deepEqual(requests, order);
          assert.equal(loginPosts, expectedPosts);
          assert.equal(expectedPost, expectedPosts === 1);
        } catch (error) {
          pass = false;
          console.error(`${name}: ${error.message}`);
        }
        results.push({
          name,
          kind: outcome.kind,
          challenge: outcome.challenge,
          requests,
          loginPosts,
          pass,
        });
      } finally {
        await new Promise((closed) => server.close(closed));
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  console.log(JSON.stringify(results));
  process.exitCode = results.every(({ pass }) => pass) ? 0 : 1;
}
