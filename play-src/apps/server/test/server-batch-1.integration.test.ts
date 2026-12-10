import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TestHarness } from "wrangler";
import { LIVENESS_GRACE_MS } from "@bitblitz/engine";
import { isType } from "../../../tools/lib/client";
import { CLIENT_LOG_MAX } from "../src/rate-limit";
import {
  answer,
  classLogLines,
  gameInfo,
  hostViewWhere,
  openSocket,
  playerViewWhere,
  quiz,
  resumeWith,
  single,
  sleep,
  startControllableServer,
  tryJoin,
} from "./classroom-helpers";
import { hostGame, joinAs, type TestServer } from "./harness";

// Server behaviour added after the first real class (10 Dec 2026): one socket per seat, the
// teacher screen going away, one join rule, the class log, the media index and client error
// reports.

let server: TestServer & { harness: TestHarness };
beforeAll(async () => {
  server = await startControllableServer();
}, 60_000);
afterAll(async () => {
  await server?.close();
});

const linesFor = (code: string) => classLogLines(server.harness).filter((l) => l.game === code);

describe("one socket per seat (close code 4004)", () => {
  it("closes a resumed player's older socket with 4004 'replaced', and the player stays connected", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: oldTab, welcome } = await joinAs(server, code, "Ada");
    const closed = new Promise<{ code: number; reason: string }>((resolve) =>
      (oldTab as unknown as { socket: WebSocket }).socket.addEventListener("close", (e) => resolve({ code: e.code, reason: e.reason })),
    );

    const back = await resumeWith(server, code, welcome.token);
    expect(back.reply).toMatchObject({ admitted: true, welcome: { playerId: welcome.playerId } });
    expect(await closed).toEqual({ code: 4004, reason: "replaced" });

    // The old socket's close must not count as Ada leaving.
    await sleep(300);
    const view = await hostViewWhere(host, (v) => v.players.length === 1);
    expect(view.players[0]!.connected).toBe(true);
    // And the new socket is the one that plays: her answer closes the question at once.
    host.command({ kind: "start" });
    await back.connection.waitForPhase("question", 8000);
    expect((await answer(back.connection, 0, [0])).accepted).toBe(true);
    await host.waitForPhase("reveal", 3000);
    for (const c of [host, back.connection]) c.close();
  }, 30_000);

  it("closing the newest socket still marks the player as gone", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: oldTab, welcome } = await joinAs(server, code, "Ada");
    const oldClosed = oldTab.whenClosed();
    const back = await resumeWith(server, code, welcome.token);
    expect(await oldClosed).toBe(4004);
    await hostViewWhere(host, (v) => v.players[0]?.connected === true);

    back.connection.close();
    const view = await hostViewWhere(host, (v) => v.players[0]?.connected === false);
    expect(view.players).toHaveLength(1);
    host.close();
  }, 20_000);

  it("leaves other players' sockets alone", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada, welcome } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    const adaClosed = ada.whenClosed();
    const back = await resumeWith(server, code, welcome.token);
    expect(await adaClosed).toBe(4004);
    host.command({ kind: "start" });
    await bo.waitForPhase("question", 8000);
    expect((await answer(bo, 0, [0])).accepted).toBe(true);
    for (const c of [host, bo, back.connection]) c.close();
  }, 30_000);
});

describe("the teacher screen going away (host_disconnected)", () => {
  // Autoplay with a 2 s reveal; Ada's answer closes the question and starts the reveal timer.
  const autoplayQuiz = () => quiz([single("Q1"), single("Q2")], { autoplay: true, revealSec: 2, leaderboardEvery: 50 });

  async function toReveal(hostCount: number) {
    const game = await hostGame(server, autoplayQuiz());
    const extraHosts = [];
    for (let i = 1; i < hostCount; i++) {
      const tab = await openSocket(server, game.code);
      tab.send({ type: "host_auth", key: game.hostKey });
      await tab.waitFor(isType("host_welcome"));
      extraHosts.push(tab);
    }
    const { player: ada } = await joinAs(server, game.code, "Ada");
    game.host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    await answer(ada, 0, [0]);
    await ada.waitForPhase("reveal", 3000);
    return { ...game, extraHosts, ada };
  }

  it("holds the reveal timer when the last host socket closes, and carries on when the teacher is back", async () => {
    const { host, code, hostKey, ada } = await toReveal(1);
    host.close();
    await sleep(3500);
    expect(ada.lastView()?.phase).toBe("reveal");
    expect(linesFor(code).some((l) => l.event === "host_away")).toBe(true);

    const back = await openSocket(server, code);
    back.send({ type: "host_auth", key: hostKey });
    await back.waitFor(isType("host_welcome"));
    await ada.waitForPhase("countdown", 4000);
    for (const c of [back, ada]) c.close();
  }, 40_000);

  it("does not hold anything when one of two host tabs closes", async () => {
    const { host, extraHosts, ada, code } = await toReveal(2);
    extraHosts[0]!.close();
    await ada.waitForPhase("countdown", 4000);
    expect(linesFor(code).some((l) => l.event === "host_away")).toBe(false);
    for (const c of [host, ada]) c.close();
  }, 40_000);
});

describe("liveness pings", () => {
  it("pings every phone again when the teacher skips during a countdown, so nobody counts as silent", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1"), single("Q2")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await hostViewWhere(host, (v) => v.phase === "countdown" && v.questionIndex === 0, 8000);
    // Let the first countdown's pongs land, so only a fresh ping can mark Bo as seen after the skip.
    await sleep(500);
    host.press("skip");
    await hostViewWhere(host, (v) => v.phase === "countdown" && v.questionIndex === 1);
    await ada.waitFor((m) => m.type === "view" && m.view.phase === "question", 8000);

    // Bo has not answered but answered the new countdown's ping: the question still waits for him.
    const progress = host.waitFor((m) => m.type === "answer_progress" && m.count === 1);
    expect((await answer(ada, 1, [0])).accepted).toBe(true);
    expect(await progress).toMatchObject({ count: 1, total: 2 });
    await sleep(500);
    expect(host.lastView()?.phase).toBe("question");
    for (const c of [host, ada, bo]) c.close();
  }, 30_000);

  // Review finding (10 Dec 2026): a room that restarts mid-countdown forgets the pings it sent, so
  // the phones' pongs carry ids it doesn't know. They must still count as signs of life.
  it("counts a pong for a ping the room no longer remembers as the phone being awake", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    bo.autoPong = false;
    host.command({ kind: "start" });
    await hostViewWhere(host, (v) => v.phase === "countdown", 8000);
    bo.send({ type: "pong", id: 987_654_321 }); // an id this room never sent
    await ada.waitFor((m) => m.type === "view" && m.view.phase === "question", 8000);
    expect((await answer(ada, 0, [0])).accepted).toBe(true);
    // Past the liveness grace Bo would count as silent and Ada's answer would close the question.
    await sleep(LIVENESS_GRACE_MS + 1000);
    expect(host.lastView()?.phase).toBe("question");
    for (const c of [host, ada, bo]) c.close();
  }, 30_000);
});

describe("the game lookup uses the engine's join rule", () => {
  it("reports a full room as not joinable, as the join itself would refuse", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")], { lobbyCapacity: 1 }));
    expect((await gameInfo(server, code)).joinable).toBe(true);
    const { player: ada } = await joinAs(server, code, "Ada");
    expect((await gameInfo(server, code)).joinable).toBe(false);
    expect((await tryJoin(server, code, "Bo")).reply).toEqual({ admitted: false, reason: "room_full" });
    for (const c of [host, ada]) c.close();
  }, 20_000);
});

describe("the class log", () => {
  const NICKNAMES = ["Zephyrine", "Quillon"];

  it("logs the start, each question close with its reason and counts, drops and resumes, and never a nickname", async () => {
    const { host, code } = await hostGame(
      server,
      quiz([single("Q1"), single("Q2"), single("Q3")], {}, { defaults: { timeLimitSec: 5, points: "standard" } }),
    );
    const { player: zeph, welcome } = await joinAs(server, code, NICKNAMES[0]!);
    const { player: quill } = await joinAs(server, code, NICKNAMES[1]!);
    host.command({ kind: "start" });

    // Q1: everyone answers.
    await zeph.waitForPhase("question", 8000);
    await answer(zeph, 0, [0]);
    await answer(quill, 0, [1]);
    await hostViewWhere(host, (v) => v.phase === "reveal");
    host.press("next");
    await hostViewWhere(host, (v) => v.phase === "leaderboard");
    host.press("next");

    // Q2: the teacher reveals early.
    await hostViewWhere(host, (v) => v.phase === "question" && v.questionIndex === 1, 8000);
    await answer(zeph, 1, [0]);
    host.press("reveal_now");
    await hostViewWhere(host, (v) => v.phase === "reveal");
    host.press("next");
    await hostViewWhere(host, (v) => v.phase === "leaderboard");
    host.press("next");

    // Q3: nobody answers and the clock runs out. Zeph drops and comes back first.
    await hostViewWhere(host, (v) => v.phase === "question" && v.questionIndex === 2, 8000);
    zeph.close();
    await hostViewWhere(host, (v) => v.players.some((p) => !p.connected));
    const back = await resumeWith(server, code, welcome.token);
    expect(back.reply.admitted).toBe(true);
    await hostViewWhere(host, (v) => v.phase === "reveal", 10_000);

    const lines = linesFor(code);
    expect(lines.find((l) => l.event === "game_created")).toMatchObject({ questions: 3 });
    expect(lines.find((l) => l.event === "game_started")).toMatchObject({ players: 2, sockets: 2 });
    const closes = lines.filter((l) => l.event === "question_closed");
    expect(closes).toEqual([
      { event: "question_closed", game: code, question: 0, reason: "all_answered", answered: 2, expected: 2, sockets: 2 },
      { event: "question_closed", game: code, question: 1, reason: "teacher", answered: 1, expected: 2, sockets: 2 },
      { event: "question_closed", game: code, question: 2, reason: "timer", answered: 0, expected: 2, sockets: 2 },
    ]);
    expect(lines.find((l) => l.event === "player_dropped")).toMatchObject({ phase: "question", connected: 1, players: 2 });
    expect(lines.find((l) => l.event === "player_resumed")).toMatchObject({ phase: "question", connected: 2, players: 2 });

    const everything = server.harness.getLogs().map((l) => l.message).join("\n");
    for (const nickname of NICKNAMES) expect(everything).not.toContain(nickname);
    for (const c of [host, quill, back.connection]) c.close();
  }, 60_000);

  it("logs a full room, a flood and a failed host login", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")], { lobbyCapacity: 1 }));
    const { player: ada } = await joinAs(server, code, "Ada");
    await tryJoin(server, code, "Bo");

    const impostor = await openSocket(server, code);
    impostor.send({ type: "host_auth", key: "guessed" });
    await impostor.whenClosed();

    const flooder = await openSocket(server, code);
    const closed = flooder.whenClosed();
    for (let i = 0; i < 60; i++) flooder.send({ type: "pong", id: -i });
    expect(await closed).toBe(4008);

    const events = linesFor(code).map((l) => l.event);
    expect(events).toEqual(expect.arrayContaining(["room_full", "host_auth_failed", "flood_closed"]));
    expect(linesFor(code).find((l) => l.event === "room_full")).toMatchObject({ limit: "players" });
    for (const c of [host, ada]) c.close();
  }, 30_000);
});

describe("the media index", () => {
  const upload = (code: string, hostKey: string, name: string) =>
    fetch(`${server.api}/api/games/${code}/media/${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: { "X-Host-Key": hostKey, "Content-Type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71]),
    });

  async function hostMediaNames(code: string, hostKey: string): Promise<string[]> {
    const tab = await openSocket(server, code);
    const media = tab.waitFor(isType("media"));
    tab.send({ type: "host_auth", key: hostKey });
    const names = (await media).names;
    tab.close();
    return [...names].sort();
  }

  it("lists every uploaded name to a reconnecting host, a replaced file once", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    expect(await hostMediaNames(code, hostKey)).toEqual([]);
    expect((await upload(code, hostKey, "a.png")).status).toBe(200);
    expect((await upload(code, hostKey, "b.png")).status).toBe(200);
    expect((await upload(code, hostKey, "a.png")).status).toBe(200);
    expect(await hostMediaNames(code, hostKey)).toEqual(["a.png", "b.png"]);
    // The index is in storage, not memory: it survives the room restarting.
    host.close();
    await server.harness.getWorker().evictDurableObject("GameRoom", { name: code, webSockets: "close" });
    expect(await hostMediaNames(code, hostKey)).toEqual(["a.png", "b.png"]);
  }, 30_000);

  it("still refuses the 41st file", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    for (let i = 0; i < 40; i++) expect((await upload(code, hostKey, `f${i}.png`)).status).toBe(200);
    expect((await upload(code, hostKey, "one-more.png")).status).toBe(400);
    expect((await upload(code, hostKey, "f0.png")).status).toBe(200);
    host.close();
  }, 30_000);
});

describe("POST /api/client-log", () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${server.api}/api/client-log`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("accepts a valid report with 204 and logs one client_error line with only the known fields", async () => {
    server.harness.clearLogs();
    const report = { role: "player", code: "123456", message: "boom", stack: "at x", path: "/play/123456", nickname: "Zephyrine" };
    const response = await post(report, { "CF-Connecting-IP": "198.51.100.1" });
    expect(response.status).toBe(204);
    const line = classLogLines(server.harness).find((l) => l.event === "client_error");
    expect(line).toMatchObject({ role: "player", code: "123456", message: "boom", stack: "at x", path: "/play/123456" });
    expect(line).not.toHaveProperty("nickname");
  });

  it.each([
    ["not JSON", "{oops"],
    ["an array", [{ role: "host", message: "x" }]],
    ["no role", { message: "x" }],
    ["an unknown role", { role: "admin", message: "x" }],
    ["no message", { role: "host" }],
    ["a message over 500 characters", { role: "host", message: "x".repeat(501) }],
    ["a stack over 2000 characters", { role: "host", message: "x", stack: "s".repeat(2001) }],
    ["a path over 200 characters", { role: "host", message: "x", path: "/".repeat(201) }],
    ["a code that is not 6 digits", { role: "player", message: "x", code: "12345" }],
    ["a body over 4 KB", { role: "host", message: "x", padding: "p".repeat(5000) }],
  ])("refuses %s with 400", async (_label, body) => {
    expect((await post(body, { "CF-Connecting-IP": "198.51.100.2" })).status).toBe(400);
  });

  it("accepts the longest allowed fields", async () => {
    const body = { role: "host", message: "m".repeat(500), stack: "s".repeat(2000), path: "p".repeat(200) };
    expect((await post(body, { "CF-Connecting-IP": "198.51.100.3" })).status).toBe(204);
  });

  it(`limits one address to ${CLIENT_LOG_MAX} reports a minute, without affecting another`, async () => {
    const from = (ip: string) => post({ role: "host", message: "loop" }, { "CF-Connecting-IP": ip });
    for (let i = 0; i < CLIENT_LOG_MAX; i++) expect((await from("198.51.100.4")).status).toBe(204);
    const over = await from("198.51.100.4");
    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe("60");
    expect((await from("198.51.100.5")).status).toBe(204);
  });

  it("follows the same CORS rules as the other routes", async () => {
    const allowed = "http://localhost:5173";
    const preflight = await fetch(`${server.api}/api/client-log`, {
      method: "OPTIONS",
      headers: { Origin: allowed, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(allowed);
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toContain("Content-Type");

    const ok = await post({ role: "host", message: "x" }, { Origin: allowed, "CF-Connecting-IP": "198.51.100.6" });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(allowed);

    const foreign = await post({ role: "host", message: "x" }, { Origin: "https://evil.example", "CF-Connecting-IP": "198.51.100.6" });
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
