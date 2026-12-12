import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function localHttps(compose, project) {
  const directory = mkdtempSync(join(tmpdir(), "tsdm-stock-tls-"));
  let key;
  let cert;
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1,DNS:forum.test", "-keyout", join(directory, "key.pem"), "-out", join(directory, "cert.pem")], { stdio: "ignore" });
    key = readFileSync(join(directory, "key.pem"));
    cert = readFileSync(join(directory, "cert.pem"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const proxy = https.createServer({ key, cert }, async (incoming, outgoing) => {
    try {
      assert.match(incoming.url, /^\/(?!\/)/);
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const raw = execFileSync('docker', ['compose', '-f', compose, '-p', project, 'exec', '-T', 'forum', 'php', '/fixture/loopback.php'], {
        input: JSON.stringify({ path: incoming.url, method: incoming.method,
          body: Buffer.concat(chunks).toString('utf8'), headers: incoming.headers }),
        encoding: 'utf8', timeout: 35000, maxBuffer: 8 * 1024 * 1024,
      });
      const reply = JSON.parse(raw);
      const headers = reply.headers.flatMap(line => {
        const separator = line.indexOf(':');
        if (separator < 1 || /^(?:connection|content-length|transfer-encoding):/i.test(line)) return [];
        return [line.slice(0, separator), line.slice(separator + 1).trim()];
      });
      outgoing.writeHead(reply.status, headers).end(reply.body);
    } catch {
      outgoing.writeHead(502).end();
    }
  });
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const origin = `https://127.0.0.1:${proxy.address().port}`;
  function session() {
    const cookies = new Map();
    return {
      cookieWithSuffix(suffix) {
        const matches = [...cookies].filter(([name]) => name.endsWith(suffix));
        assert.ok(matches.length <= 1, "The fixture jar has an ambiguous cookie");
        return matches[0]?.join("=");
      },
      forgetCookiesWithSuffix(suffix) {
        for (const name of cookies.keys()) {
          if (name.endsWith(suffix)) cookies.delete(name);
        }
      },
      async request(path, { method = "GET", body, headers: requestHeaders, referer = origin } = {}) {
        const url = new URL(path, origin);
        assert.equal(url.origin, origin);
        const headers = { ...requestHeaders, cookie: Array.from(cookies).map(([name, value]) => `${name}=${value}`).join("; "), referer };
        if (body !== undefined) {
          headers["content-type"] ??= "application/x-www-form-urlencoded";
          headers["content-length"] = Buffer.byteLength(body);
        }
        return new Promise((resolve, reject) => {
          const sent = https.request(url, { method, headers, ca: cert }, (received) => {
            for (const header of received.headers["set-cookie"] ?? []) {
              const pair = header.split(";", 1)[0];
              const separator = pair.indexOf("=");
              const name = pair.slice(0, separator);
              const expiry = header.match(/;\s*expires=([^;]+)/i)?.[1];
              const maxAge = header.match(/;\s*max-age=(-?\d+)/i)?.[1];
              if (maxAge !== undefined ? Number(maxAge) <= 0 : expiry && Date.parse(expiry) <= Date.now()) {
                cookies.delete(name);
              } else {
                cookies.set(name, pair.slice(separator + 1));
              }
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
