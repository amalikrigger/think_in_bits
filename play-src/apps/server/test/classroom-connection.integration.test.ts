import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isType } from "../../../tools/lib/client";
import {
  answer,
  gameInfo,
  hostViewWhere,
  openSocket,
  playerViewWhere,
  quiz,
  resumeWith,
  single,
  startControllableServer,
  tryJoin,
} from "./classroom-helpers";
import { hostGame, joinAs, type TestServer } from "./harness";
import type { TestHarness } from "wrangler";

// Classroom edge cases on the connection side: what a modified or misbehaving client can send,
// the teacher's laptop refreshing, the server restarting under a live game, and two classes
// playing at once.

let server: TestServer & { harness: TestHarness };
beforeAll(async () => {
  server = await startControllableServer();
}, 60_000);
afterAll(async () => {
  await server?.close();
});

describe("frames a real client never sends", () => {
  it("answers text that is not JSON with an error and keeps the connection usable", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const phone = await openSocket(server, code);
    phone.sendRaw("{not json");
    expect((await phone.waitFor(isType("error"))).code).toBe("bad_message");
    phone.send({ type: "join", nickname: "Ada" });
    expect((await phone.waitFor(isType("welcome"))).nickname).toBe("Ada");
    for (const c of [host, phone]) c.close();
  }, 20_000);

  it.each([
    ["an unknown message type", { type: "become_host" }],
    ["an answer with the wrong field types", { type: "answer", questionIndex: "0", choice: "A" }],
    ["a host command with no kind", { type: "command", command: {} }],
  ])("answers %s with an error and keeps the connection usable", async (_label, frame) => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const phone = await openSocket(server, code);
    phone.sendRaw(JSON.stringify(frame));
    expect((await phone.waitFor(isType("error"))).code).toBe("bad_message");
    phone.send({ type: "join", nickname: "Ada" });
    expect((await phone.waitFor(isType("welcome"))).nickname).toBe("Ada");
    for (const c of [host, phone]) c.close();
  }, 20_000);

  it("accepts a frame of exactly 8 KB and closes the connection on one byte more", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const frameOf = (size: number, nickname: string) => {
      const base = JSON.stringify({ type: "join", nickname, padding: "" });
      return JSON.stringify({ type: "join", nickname, padding: "x".repeat(size - base.length) });
    };
    const atCap = await openSocket(server, code);
    const frame = frameOf(8 * 1024, "Ada");
    expect(frame.length).toBe(8192);
    atCap.sendRaw(frame);
    expect((await atCap.waitFor(isType("welcome"))).nickname).toBe("Ada");

    const overCap = await openSocket(server, code);
    const closed = overCap.whenClosed();
    overCap.sendRaw(frameOf(8 * 1024 + 1, "Bo"));
    expect((await overCap.waitFor(isType("error"))).code).toBe("bad_message");
    expect(await closed).toBe(1009);
    for (const c of [host, atCap]) c.close();
  }, 20_000);

  it("closes a flooding phone with 4008, keeps its seat, and leaves the rest of the class alone", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: flooder, welcome } = await joinAs(server, code, "Flood");
    const { player: bo } = await joinAs(server, code, "Bo");

    const closed = flooder.whenClosed();
    for (let i = 0; i < 60; i++) flooder.send({ type: "pong", id: -i });
    expect((await flooder.waitFor(isType("error"))).code).toBe("rate_limited");
    expect(await closed).toBe(4008);

    const back = await resumeWith(server, code, welcome.token);
    expect(back.reply).toMatchObject({ admitted: true, welcome: { playerId: welcome.playerId } });
    host.command({ kind: "start" });
    await bo.waitForPhase("question", 8000);
    expect((await answer(bo, 0, [0])).accepted).toBe(true);
    expect((await answer(back.connection, 0, [0])).accepted).toBe(true);
    for (const c of [host, bo, back.connection]) c.close();
  }, 30_000);
});

describe("host authentication", () => {
  it("closes a connection that presents a wrong host key, and the real host's game carries on", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");

    const impostor = await openSocket(server, code);
    const closed = impostor.whenClosed();
    impostor.send({ type: "host_auth", key: "guessed-host-key" });
    expect((await impostor.waitFor(isType("error"))).code).toBe("auth_failed");
    expect(await closed).toBe(4001);

    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    for (const c of [host, ada]) c.close();
  }, 20_000);

  it("a student's connection stays a student even if it later sends the right host key", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    ada.send({ type: "host_auth", key: hostKey });
    ada.command({ kind: "start" });
    expect((await ada.waitFor(isType("error"))).code).toBe("not_authenticated");
    expect((await gameInfo(server, code)).phase).toBe("lobby");
    for (const c of [host, ada]) c.close();
  }, 20_000);
});

describe("the teacher's laptop refreshes", () => {
  it("mid-question, the reconnected host sees the same question and progress and can carry on", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1"), single("Q2")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await host.waitForPhase("question", 8000);

    host.close();
    // The question keeps running for the students while the host is away.
    expect((await answer(ada, 0, [0])).accepted).toBe(true);

    const refreshed = await openSocket(server, code);
    refreshed.send({ type: "host_auth", key: hostKey });
    await refreshed.waitFor(isType("host_welcome"));
    const view = await hostViewWhere(refreshed, (v) => v.phase === "question");
    expect(view.questionIndex).toBe(0);
    expect(view.answered).toEqual({ count: 1, total: 2 });
    expect(view.timer?.msRemaining).toBeGreaterThan(0);

    refreshed.press("reveal_now");
    expect((await playerViewWhere(ada, (v) => v.phase === "reveal")).result?.outcome).toBe("correct");
    for (const c of [refreshed, ada]) c.close();
  }, 30_000);
});

describe("the server restarts under a live game", () => {
  it("after hibernating mid-question, the same sockets keep working: answers count and the host follows", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    expect((await answer(ada, 0, [0])).accepted).toBe(true);

    await server.harness.getWorker().evictDurableObject("GameRoom", { name: code, webSockets: "hibernate" });

    expect((await answer(bo, 0, [1])).accepted).toBe(true);
    const reveal = await hostViewWhere(host, (v) => v.phase === "reveal");
    expect(reveal.reveal?.counts).toEqual([1, 1, 0, 0]);
    for (const c of [host, ada, bo]) c.close();
  }, 30_000);

  // Was a bug (found 3 Dec 2026): the restart marked everyone offline and the question closed at once.
  // Dropped players now hold the question open for a short grace (engine DROP_GRACE_MS).
  it("after a restart that drops every socket mid-question, students who reconnect can still answer", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada, welcome: adaSeat } = await joinAs(server, code, "Ada");
    const { player: bo, welcome: boSeat } = await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    expect((await answer(ada, 0, [0])).accepted).toBe(true);

    const allClosed = Promise.all([host, ada, bo].map((c) => c.whenClosed()));
    await server.harness.getWorker().evictDurableObject("GameRoom", { name: code, webSockets: "close" });
    await allClosed;

    const boBack = await resumeWith(server, code, boSeat.token);
    expect(boBack.reply.admitted).toBe(true);
    const adaBack = await resumeWith(server, code, adaSeat.token);
    const hostBack = await openSocket(server, code);
    hostBack.send({ type: "host_auth", key: hostKey });

    expect((await playerViewWhere(boBack.connection, () => true)).phase).toBe("question");
    expect((await answer(boBack.connection, 0, [1])).accepted).toBe(true);
    for (const c of [hostBack, adaBack.connection, boBack.connection]) c.close();
  }, 30_000);

  it("after a restart that drops every socket, students and host reconnect to the same game, seats and scores", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1"), single("Q2")]));
    const { player: ada, welcome: adaSeat } = await joinAs(server, code, "Ada");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    ada.send({ type: "answer", questionIndex: 0, choice: [0] });
    const scored = await playerViewWhere(ada, (v) => v.phase === "reveal");

    const allClosed = Promise.all([host, ada].map((c) => c.whenClosed()));
    await server.harness.getWorker().evictDurableObject("GameRoom", { name: code, webSockets: "close" });
    await allClosed;

    const adaBack = await resumeWith(server, code, adaSeat.token);
    expect(adaBack.reply).toMatchObject({ admitted: true, welcome: { playerId: adaSeat.playerId } });
    expect((await playerViewWhere(adaBack.connection, (v) => v.phase === "reveal")).score).toBe(scored.score);
    const hostBack = await openSocket(server, code);
    hostBack.send({ type: "host_auth", key: hostKey });
    await hostViewWhere(hostBack, (v) => v.phase === "reveal");
    hostBack.press("next");
    await hostBack.waitForPhase("leaderboard");
    hostBack.press("next");
    await adaBack.connection.waitForPhase("question", 8000);
    expect((await answer(adaBack.connection, 1, [0])).accepted).toBe(true);
    for (const c of [hostBack, adaBack.connection]) c.close();
  }, 40_000);
});

describe("two classes at once", () => {
  it("keeps games apart: names, seat tokens, progress, media and results", async () => {
    const a = await hostGame(server, quiz([single("A1")]));
    const b = await hostGame(server, quiz([single("B1")]));
    const { player: adaInA, welcome: seatInA } = await joinAs(server, a.code, "Ada");
    // The same nickname is fine in another class.
    const adaInB = await tryJoin(server, b.code, "Ada");
    expect(adaInB.reply.admitted).toBe(true);
    // A seat token from one game means nothing in another.
    expect((await resumeWith(server, b.code, seatInA.token)).reply).toEqual({ admitted: false, reason: "unknown_token" });

    a.host.command({ kind: "start" });
    await adaInA.waitForPhase("question", 8000);
    expect((await gameInfo(server, b.code)).phase).toBe("lobby");
    adaInA.send({ type: "answer", questionIndex: 0, choice: [0] });
    await a.host.waitForPhase("reveal");
    expect((await gameInfo(server, b.code)).phase).toBe("lobby");

    const upload = await fetch(`${server.api}/api/games/${a.code}/media/diagram.png`, {
      method: "PUT",
      headers: { "X-Host-Key": a.hostKey, "Content-Type": "image/png" },
      body: new Uint8Array([137, 80, 78, 71]),
    });
    expect(upload.status).toBe(200);
    expect((await fetch(`${server.api}/api/games/${b.code}/media/diagram.png`)).status).toBe(404);

    const csvOf = async (game: typeof a) =>
      (await fetch(`${server.api}/api/games/${game.code}/results.csv`, { headers: { "X-Host-Key": game.hostKey } })).text();
    // Game B never started, so its results have no question columns yet.
    expect((await csvOf(b)).split("\r\n")[1]).toBe("1,Ada,,0,0");
    expect((await csvOf(a)).split("\r\n")[1]).toMatch(/^1,Ada,,\d+,1,\d+$/);
    for (const c of [a.host, b.host, adaInA, adaInB.connection]) c.close();
  }, 30_000);
});

describe("a code with no game behind it (never created, or expired)", () => {
  it("reports that it does not exist and refuses sockets", async () => {
    expect(await gameInfo(server, "000000")).toEqual({ exists: false });
    const phone = server.client.connect("000000");
    await expect(phone.opened()).rejects.toThrow();
  });
});

describe("a script opening sockets in bulk", () => {
  it("is refused once a game has its capacity plus headroom in sockets, and the class already in keeps playing", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")], { lobbyCapacity: 1 }));
    const { player: ada } = await joinAs(server, code, "Ada");
    // Capacity 1 + 50 headroom = 51 sockets; the host and Ada hold 2.
    const idle = await Promise.all(Array.from({ length: 49 }, () => openSocket(server, code)));
    await expect(openSocket(server, code)).rejects.toThrow();
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    expect((await answer(ada, 0, [0])).accepted).toBe(true);
    for (const c of [host, ada, ...idle]) c.close();
  }, 60_000);

  it("when full, sockets that never joined within 30 s make way for a student in the same request", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")], { lobbyCapacity: 1 }));
    const idle = await Promise.all(Array.from({ length: 50 }, () => openSocket(server, code)));
    await expect(openSocket(server, code)).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 31_000));
    const { reply } = await tryJoin(server, code, "Ada");
    expect(reply.admitted).toBe(true);
    for (const c of [host, ...idle]) c.close();
  }, 90_000);
});

