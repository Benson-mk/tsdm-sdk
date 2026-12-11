import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function localHttps(backend) {
  assert.match(backend, /^127\.0\.0\.1:[1-9]\d*$/);
  const directory = mkdtempSync(join(tmpdir(), "tsdm-stock-tls-"));
  let key;
  let cert;
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", join(directory, "key.pem"), "-out", join(directory, "cert.pem")], { stdio: "ignore" });
    key = readFileSync(join(directory, "key.pem"));
    cert = readFileSync(join(directory, "cert.pem"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const proxy = https.createServer({ key, cert }, (incoming, outgoing) => {
    const request = http.request(`http://${backend}${incoming.url}`, {
      method: incoming.method,
      headers: { ...incoming.headers, "x-forwarded-proto": "https" },
    }, (reply) => {
      outgoing.writeHead(reply.statusCode, reply.headers);
      reply.pipe(outgoing);
    });
    request.on("error", () => { outgoing.writeHead(502).end(); });
    incoming.pipe(request);
  });
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const origin = `https://127.0.0.1:${proxy.address().port}`;
  function session(initial = new Map()) {
    const cookies = new Map(initial);
    return {
      copy() { return session(cookies); },
      forgetCookiesWithSuffix(suffix) {
        for (const name of cookies.keys()) {
          if (name.endsWith(suffix)) cookies.delete(name);
        }
      },
      async request(path, { method = "GET", body, referer = origin } = {}) {
        const url = new URL(path, origin);
        assert.equal(url.origin, origin);
        const headers = { cookie: Array.from(cookies).map(([name, value]) => `${name}=${value}`).join("; "), referer };
        if (body !== undefined) {
          headers["content-type"] = "application/x-www-form-urlencoded";
          headers["content-length"] = Buffer.byteLength(body);
        }
        return new Promise((resolve, reject) => {
          const sent = https.request(url, { method, headers, ca: cert }, (received) => {
            for (const header of received.headers["set-cookie"] ?? []) {
              const pair = header.split(";", 1)[0];
              const separator = pair.indexOf("=");
              cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
            }
            const chunks = [];
            received.on("data", chunk => chunks.push(chunk));
            received.on("error", reject);
            received.on("end", () => resolve({ status: received.statusCode, headers: received.headers, body: Buffer.concat(chunks).toString("utf8") }));
          });
          sent.on("error", reject);
          sent.setTimeout(30000, () => sent.destroy(new Error("Local stock forum timed out")));
          sent.end(body);
        });
      },
    };
  }
  return { origin, session, close() { proxy.close(); proxy.closeAllConnections(); } };
}
