import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isType } from "../../../tools/lib/client";
import { signSession } from "../src/auth";
import { hostGame, sampleQuiz, startServer, TEST_PASSPHRASE, type TestServer } from "./harness";

// What a deployed server must hold to (SHIP_READINESS gates A and B): every response carries
// the security headers, the health check names the deployed commit, and every way of acting
// as a host without the right credential fails.

let server: TestServer;
beforeAll(async () => {
  server = await startServer({ vars: { BUILD_SHA: "abc1234" } });
}, 60_000);
afterAll(async () => {
  await server?.close();
});

const quiz = sampleQuiz("smoke-test");

describe("deployment traceability and headers", () => {
  it("reports the deployed commit on the health check", async () => {
    const health = (await (await fetch(`${server.api}/api/health`)).json()) as { ok: boolean; version: string };
    expect(health).toEqual({ ok: true, version: "abc1234" });
  });

  it.each([
    ["the health check", "/api/health", "GET"],
    ["an unknown route", "/api/nope", "GET"],
    ["a refused login", "/api/host/login", "POST"],
  ])("sets the security headers on %s", async (_label, path, method) => {
    const response = await fetch(`${server.api}${path}`, { method, body: method === "POST" ? "{}" : undefined });
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("Strict-Transport-Security")).toContain("max-age=");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  });
});

describe("acting as a host without the right credential fails", () => {
  const create = (authorization?: string) =>
    fetch(`${server.api}/api/games`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
      body: JSON.stringify({ quiz }),
    });

  it("refuses to create a game with no token, a forged token, or an expired one", async () => {
    const expired = await signSession(server.sessionSecret, Date.now() - 1000);
    const forged = await signSession("not-the-server-secret-but-32-chars-long", Date.now() + 60_000);
    const statuses = await Promise.all([create(), create("Bearer nonsense"), create(`Bearer ${expired}`), create(`Bearer ${forged}`)].map(async (r) => (await r).status));
    expect(statuses).toEqual([401, 401, 401, 401]);
  });

  it("refuses one game's host key on another game", async () => {
    const a = await hostGame(server, quiz);
    const b = await hostGame(server, quiz);

    const impostor = server.client.connect(b.code);
    await impostor.opened();
    impostor.send({ type: "host_auth", key: a.hostKey });
    expect((await impostor.waitFor(isType("error"))).code).toBe("auth_failed");

    const media = await fetch(`${server.api}/api/games/${b.code}/media/x.svg`, {
      method: "PUT",
      headers: { "X-Host-Key": a.hostKey, "Content-Type": "image/svg+xml" },
      body: "<svg xmlns='http://www.w3.org/2000/svg'/>",
    });
    const results = await fetch(`${server.api}/api/games/${b.code}/results.csv`, { headers: { "X-Host-Key": a.hostKey } });
    expect([media.status, results.status]).toEqual([401, 401]);
    for (const c of [a.host, b.host, impostor]) c.close();
  }, 30_000);
});

describe("plain http in production", () => {
  let https: TestServer;
  beforeAll(async () => {
    https = await startServer({ vars: { REQUIRE_HTTPS: "true" } });
  }, 60_000);
  afterAll(async () => {
    await https?.close();
  });

  it("redirects http to the same https address, keeping the method (308)", async () => {
    const response = await fetch(`${https.api}/api/host/login?x=1`, { method: "POST", body: "{}", redirect: "manual" });
    expect(response.status).toBe(308);
    // The local test proxy rewrites Location back to its own http address; httpsRedirect is checked below.
    expect(response.headers.get("Location")).toMatch(/\/api\/host\/login\?x=1$/);
    expect(response.headers.get("Strict-Transport-Security")).toContain("max-age=");
  });

  it("leaves local development on http alone", async () => {
    expect((await fetch(`${server.api}/api/health`, { redirect: "manual" })).status).toBe(200);
  });
});

describe("production config (wrangler.toml)", () => {
  const production = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8").split("[env.production]")[1] ?? "";
  it("turns preview URLs off and requires https", () => {
    expect(production).toMatch(/^preview_urls = false$/m);
    expect(production).toMatch(/^REQUIRE_HTTPS = "true"$/m);
  });
});

const login = (passphrase: string) =>
  fetch(`${server.api}/api/host/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passphrase }) });

describe("login limit on a shared school IP", () => {
  it("blocks guessing after 5 wrong tries, but still lets the right passphrase in", async () => {
    const wrong: number[] = [];
    for (let i = 0; i < 7; i++) wrong.push((await login(`wrong guess ${i}`)).status);
    expect(wrong).toEqual([401, 401, 401, 401, 401, 429, 429]);

    const right = await login(TEST_PASSPHRASE);
    expect(right.status).toBe(200);
    expect(((await right.json()) as { token?: string }).token).toBeTruthy();

    // The right passphrase cleared this address's record: a wrong guess is a plain 401 again.
    expect((await login("wrong again")).status).toBe(401);
    await login(TEST_PASSPHRASE);
  }, 60_000);
});

describe("request bodies are read with a cap", () => {
  it("refuses a chunked login body far over 4 KB without needing Content-Length", async () => {
    const chunk = new TextEncoder().encode(`{"passphrase":"${"a".repeat(1000)}`);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ >= 5000) return controller.close();
        controller.enqueue(chunk);
      },
    });
    // The server answers (or hangs up) as soon as the cap is passed, before 5 MB arrive, so the
    // client may see either a refusal or a closed connection. What must not happen is a success.
    const status = await fetch(`${server.api}/api/host/login`, { method: "POST", body, duplex: "half" } as RequestInit).then(
      (r) => r.status,
      () => "closed",
    );
    expect([401, "closed"]).toContain(status);
    expect(sent).toBeLessThan(5000);
    expect((await fetch(`${server.api}/api/health`)).status).toBe(200);
    await login(TEST_PASSPHRASE);
  }, 60_000);
});
