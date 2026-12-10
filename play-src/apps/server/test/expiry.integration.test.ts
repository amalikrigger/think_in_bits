import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestHarness } from "wrangler";
import { classLogLines, gameInfo, openSocket, quiz, reply, single, startControllableServer } from "./classroom-helpers";
import { hostGame, joinAs, type TestServer } from "./harness";

// The idle expiry deletes a game and its nicknames (personal data). In production it is 6 hours;
// this server shortens it with the IDLE_EXPIRY_MS var so the real alarm path runs in seconds.

const EXPIRY_MS = 3000;

let server: TestServer & { harness: TestHarness };
beforeAll(async () => {
  server = await startControllableServer({ vars: { IDLE_EXPIRY_MS: String(EXPIRY_MS) } });
}, 60_000);
afterAll(async () => {
  await server?.close();
});

describe("a game left idle past its expiry", () => {
  it("deletes all storage, closes every socket with 4000, reports exists:false and refuses phones coming back", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    const upload = await fetch(`${server.api}/api/games/${code}/media/diagram.png`, {
      method: "PUT",
      headers: { "X-Host-Key": hostKey, "Content-Type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71]),
    });
    expect(upload.status).toBe(200);
    // deleteAll drops the room's key-value table; reading its rows directly is not allowed.
    const storage = await server.harness.getWorker().getDurableObjectStorage("GameRoom", { name: code });
    const tables = async () => (await storage.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE name = '_cf_KV'")).length;
    expect(await tables()).toBe(1);

    const closes = await Promise.all([host.whenClosed(EXPIRY_MS + 5000), ada.whenClosed(EXPIRY_MS + 5000)]);
    expect(closes).toEqual([4000, 4000]);

    expect(await tables()).toBe(0);
    expect(await gameInfo(server, code)).toEqual({ exists: false });
    expect((await fetch(`${server.api}/api/games/${code}/media/diagram.png`)).status).toBe(404);
    expect((await fetch(`${server.api}/api/games/${code}/results.csv`, { headers: { "X-Host-Key": hostKey } })).status).toBe(401);
    // A phone retrying with its saved seat cannot even open a socket.
    await expect(openSocket(server, code)).rejects.toThrow();
    expect(classLogLines(server.harness).find((l) => l.event === "game_expired" && l.game === code)).toMatchObject({ players: 1 });
  }, 20_000);

  it("activity pushes the expiry back", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const ada = await openSocket(server, code);
    // Keep the game active for longer than one expiry period.
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, EXPIRY_MS / 2));
      host.command({ kind: "lock", locked: i % 2 === 0 });
    }
    expect((await gameInfo(server, code)).exists).toBe(true);
    const answer = reply(ada);
    ada.send({ type: "join", nickname: "Ada" });
    expect((await answer).admitted).toBe(true);
    for (const c of [host, ada]) c.close();
  }, 20_000);
});
