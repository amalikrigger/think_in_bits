import type { HostView } from "@bitblitz/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isType } from "../../../tools/lib/client";
import { answer, hostViewWhere, playerViewWhere, quiz, resumeWith, single, sleep, tryJoin } from "./classroom-helpers";
import { hostGame, joinAs, startServer, type TestServer } from "./harness";

// Classroom edge cases on the student side, over real sockets: phones that drop and come back,
// students who arrive late, names that collide, a full room, removed students, and answers
// that arrive twice, late, or for the wrong question.

let server: TestServer;
beforeAll(async () => {
  server = await startServer();
}, 60_000);
afterAll(async () => {
  await server?.close();
});

describe("a student's phone drops and comes back", () => {
  it("resumes the same seat mid-question, sees the answer already sent, and keeps playing", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1"), single("Q2")]));
    const { player: ada, welcome } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    expect((await answer(ada, 0, [0])).accepted).toBe(true);

    ada.close();
    await hostViewWhere(host, (v) => v.players.some((p) => p.nickname === "Ada" && !p.connected));
    // While Ada is away nobody can take her name.
    const impostor = await tryJoin(server, code, "ada");
    expect(impostor.reply).toEqual({ admitted: false, reason: "nickname_taken" });

    const back = await resumeWith(server, code, welcome.token);
    expect(back.reply).toMatchObject({ admitted: true, welcome: { playerId: welcome.playerId, nickname: "Ada" } });
    const resumed = await playerViewWhere(back.connection, (v) => v.phase === "question");
    expect(resumed.answer).toEqual([0]);
    expect((await answer(back.connection, 0, [1])).accepted).toBe(false);

    bo.send({ type: "answer", questionIndex: 0, choice: [1] });
    const reveal = await playerViewWhere(back.connection, (v) => v.phase === "reveal");
    expect(reveal.result?.outcome).toBe("correct");
    expect(reveal.score).toBeGreaterThan(0);
    const hostAfter = await hostViewWhere(host, (v) => v.phase === "reveal");
    expect(hostAfter.players.map((p) => [p.nickname, p.connected])).toEqual([["Ada", true], ["Bo", true]]);

    host.press("next");
    await host.waitForPhase("leaderboard");
    host.press("next");
    await back.connection.waitForPhase("question", 8000);
    expect((await answer(back.connection, 1, [0])).accepted).toBe(true);
    for (const c of [host, bo, back.connection, impostor.connection]) c.close();
  }, 60_000);

  it("can come back after the game has finished and still sees their final score", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada, welcome } = await joinAs(server, code, "Ada");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    ada.send({ type: "answer", questionIndex: 0, choice: [0] });
    const scored = await playerViewWhere(ada, (v) => v.phase === "reveal");
    host.press("next");
    await host.waitForPhase("podium");
    ada.close();

    const atPodium = await resumeWith(server, code, welcome.token);
    expect(atPodium.reply.admitted).toBe(true);
    const podium = await playerViewWhere(atPodium.connection, (v) => v.phase === "podium");
    expect(podium.score).toBe(scored.score);
    atPodium.connection.close();

    host.command({ kind: "end" });
    await host.waitForPhase("ended");
    const afterEnd = await resumeWith(server, code, welcome.token);
    expect(afterEnd.reply.admitted).toBe(true);
    const ended = await playerViewWhere(afterEnd.connection, (v) => v.phase === "ended");
    expect(ended.score).toBe(scored.score);

    // A newcomer, though, is told the game is over.
    const newcomer = await tryJoin(server, code, "Latecomer");
    expect(newcomer.reply).toEqual({ admitted: false, reason: "game_over" });
    for (const c of [host, afterEnd.connection, newcomer.connection]) c.close();
  }, 60_000);

  it("refuses a made-up seat token", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const stranger = await resumeWith(server, code, "not-a-real-token");
    expect(stranger.reply).toEqual({ admitted: false, reason: "unknown_token" });
    for (const c of [host, stranger.connection]) c.close();
  }, 20_000);
});

describe("joining late", () => {
  it("a student who joins during a question can answer it and is scored with everyone else", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);

    const late = await tryJoin(server, code, "Late");
    expect(late.reply.admitted).toBe(true);
    const lateView = await playerViewWhere(late.connection, (v) => v.phase === "question");
    expect(lateView.question?.answers.map((a) => a.text)).toEqual(["A", "B", "C", "D"]);
    // Late's join already sent a 0-answered count; wait for the one her answer causes.
    const progress = host.waitFor((m) => m.type === "answer_progress" && m.count === 1);
    expect((await answer(late.connection, 0, [0])).accepted).toBe(true);
    // Late now counts towards "everyone has answered": the question waits for Ada.
    expect(await progress).toMatchObject({ count: 1, total: 2 });

    ada.send({ type: "answer", questionIndex: 0, choice: [1] });
    const reveal = await playerViewWhere(late.connection, (v) => v.phase === "reveal");
    expect(reveal.result?.outcome).toBe("correct");
    expect(reveal.rank).toBe(1);
    for (const c of [host, ada, late.connection]) c.close();
  }, 30_000);

  it("a student who joins during the reveal waits with 0 points and answers the next question", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1"), single("Q2")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    ada.send({ type: "answer", questionIndex: 0, choice: [0] });
    await host.waitForPhase("reveal");

    const late = await tryJoin(server, code, "Late");
    expect(late.reply.admitted).toBe(true);
    const waiting = await playerViewWhere(late.connection, (v) => v.phase === "reveal");
    expect(waiting).toMatchObject({ score: 0, result: null, rank: null, playerCount: 2 });

    host.press("next");
    await host.waitForPhase("leaderboard");
    host.press("next");
    await late.connection.waitForPhase("question", 8000);
    expect((await answer(late.connection, 1, [0])).accepted).toBe(true);
    for (const c of [host, ada, late.connection]) c.close();
  }, 30_000);
});

describe("nicknames", () => {
  let host: Awaited<ReturnType<typeof hostGame>>["host"];
  let code: string;
  beforeAll(async () => {
    ({ host, code } = await hostGame(server, quiz([single("Q1")])));
    await joinAs(server, code, "Ada");
  }, 20_000);
  afterAll(() => host?.close());

  it.each([
    ["different case", "ADA"],
    ["surrounding spaces", "  Ada  "],
    ["fullwidth letters", "Ａｄａ"],
    ["a hidden zero-width space", "A​da"],
    ["an accent", "Adá"],
  ])("treats a name that differs only by %s as taken", async (_label, nickname) => {
    const { connection, reply } = await tryJoin(server, code, nickname);
    expect(reply).toEqual({ admitted: false, reason: "nickname_taken" });
    connection.close();
  });

  it("lets a student whose name was taken try another on the same connection", async () => {
    const { connection, reply } = await tryJoin(server, code, "Ada");
    expect(reply).toEqual({ admitted: false, reason: "nickname_taken" });
    connection.send({ type: "join", nickname: "Ada 2" });
    expect((await connection.waitFor(isType("welcome"))).nickname).toBe("Ada 2");
    connection.close();
  });

  it("tidies runs of spaces, so the tidied name is the one that is reserved", async () => {
    const first = await tryJoin(server, code, "Big    Bo");
    expect(first.reply).toMatchObject({ admitted: true, welcome: { nickname: "Big Bo" } });
    const second = await tryJoin(server, code, "big bo");
    expect(second.reply).toEqual({ admitted: false, reason: "nickname_taken" });
    for (const c of [first.connection, second.connection]) c.close();
  });

  it.each([
    ["20 characters", "Abcdefghijklmnopqrst", true],
    ["20 emoji", "🦊".repeat(20), true],
    ["21 characters", "Abcdefghijklmnopqrstu", false],
    ["only spaces", "   ", false],
    ["only a zero-width space", "​", false],
  ])("a name of %s is admitted: %s", async (_label, nickname, admitted) => {
    const { connection, reply } = await tryJoin(server, code, nickname);
    expect(reply).toEqual(admitted ? expect.objectContaining({ admitted: true }) : { admitted: false, reason: "nickname_invalid" });
    connection.close();
  });

  it("refuses a rude name, even in leetspeak, but not an innocent word that contains one", async () => {
    const rude = await tryJoin(server, code, "Sh1t Lord");
    expect(rude.reply).toEqual({ admitted: false, reason: "nickname_inappropriate" });
    const innocent = await tryJoin(server, code, "Grape Ape");
    expect(innocent.reply.admitted).toBe(true);
    for (const c of [rude.connection, innocent.connection]) c.close();
  });

  it("does not admit a name far over the limit, and the connection can still join properly", async () => {
    const phone = server.client.connect(code);
    await phone.opened();
    phone.send({ type: "join", nickname: "x".repeat(500) });
    phone.send({ type: "join", nickname: "Short Name" });
    // The first welcome on this connection is for the second, valid name.
    expect((await phone.waitFor(isType("welcome"))).nickname).toBe("Short Name");
    phone.close();
  });
});

describe("a full room", () => {
  it("refuses the student past capacity, keeps a dropped student's seat, and frees a seat on kick", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")], { lobbyCapacity: 2 }));
    await joinAs(server, code, "Ada");
    const { player: bo, welcome: boSeat } = await joinAs(server, code, "Bo");

    expect((await tryJoin(server, code, "Cy")).reply).toEqual({ admitted: false, reason: "room_full" });

    bo.close();
    await hostViewWhere(host, (v) => v.players.some((p) => p.nickname === "Bo" && !p.connected));
    expect((await tryJoin(server, code, "Cy")).reply).toEqual({ admitted: false, reason: "room_full" });
    // Coming back to your own seat is not "joining", so a full room does not block it.
    const boBack = await resumeWith(server, code, boSeat.token);
    expect(boBack.reply.admitted).toBe(true);

    host.command({ kind: "kick", playerId: boSeat.playerId });
    await hostViewWhere(host, (v) => v.players.length === 1);
    expect((await tryJoin(server, code, "Cy")).reply.admitted).toBe(true);
    host.close();
  }, 30_000);
});

describe("the teacher removes a student", () => {
  it("tells the student, closes their phone's connection, and their saved seat no longer works", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada, welcome } = await joinAs(server, code, "Ada");
    await joinAs(server, code, "Bo");

    const closed = ada.whenClosed();
    host.command({ kind: "kick", playerId: welcome.playerId });
    await ada.waitFor(isType("kicked"));
    expect(await closed).toBe(4003);
    expect((await hostViewWhere(host, (v) => v.players.length === 1)).players.map((p) => p.nickname)).toEqual(["Bo"]);

    const comeback = await resumeWith(server, code, welcome.token);
    expect(comeback.reply).toEqual({ admitted: false, reason: "kicked" });
    for (const c of [host, comeback.connection]) c.close();
  }, 30_000);

  it("mid-question, removes their answer from the counts and lets the question close without them", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada, welcome: adaSeat } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    const { welcome: cySeat } = await joinAs(server, code, "Cy");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);
    expect((await answer(ada, 0, [1])).accepted).toBe(true);
    expect((await answer(bo, 0, [0])).accepted).toBe(true);

    host.command({ kind: "kick", playerId: adaSeat.playerId });
    await hostViewWhere(host, (v) => v.players.length === 2);
    // Cy, the only one still to answer, is removed too: everyone left has answered.
    host.command({ kind: "kick", playerId: cySeat.playerId });
    const reveal = (await host.waitForPhase("reveal")) as HostView;
    expect(reveal.reveal?.counts).toEqual([1, 0, 0, 0]);

    host.press("next");
    await host.waitForPhase("podium");
    const csv = await (await fetch(`${server.api}/api/games/${code}/results.csv`, { headers: { "X-Host-Key": hostKey } })).text();
    expect(csv).not.toMatch(/Ada|Cy/);
    expect(csv).toMatch(/Bo/);
    for (const c of [host, bo]) c.close();
  }, 30_000);
});

describe("answers that arrive twice, late, or for the wrong question", () => {
  it("keeps a student's first answer: a repeat or a change of mind is refused", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);

    expect((await answer(ada, 0, [0])).accepted).toBe(true);
    expect(await answer(ada, 0, [0])).toMatchObject({ accepted: false, reason: "already_answered" });
    expect(await answer(ada, 0, [2])).toMatchObject({ accepted: false, reason: "already_answered" });

    bo.send({ type: "answer", questionIndex: 0, choice: [3] });
    const reveal = await playerViewWhere(ada, (v) => v.phase === "reveal");
    expect(reveal.result?.outcome).toBe("correct");
    expect((await hostViewWhere(host, (v) => v.phase === "reveal")).reveal?.counts).toEqual([1, 0, 0, 1]);
    for (const c of [host, ada, bo]) c.close();
  }, 30_000);

  it("a choice that isn't one of the answers is refused without using up the student's answer", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);

    expect(await answer(ada, 0, [7])).toMatchObject({ accepted: false, reason: "invalid_choice" });
    expect(await answer(ada, 0, [0, 1])).toMatchObject({ accepted: false, reason: "invalid_choice" });
    expect((await answer(ada, 0, [0])).accepted).toBe(true);
    for (const c of [host, ada]) c.close();
  }, 30_000);

  it("refuses an answer for a question that is not open yet, or that has already closed", async () => {
    const { host, code } = await hostGame(server, quiz([single("Q1"), single("Q2")]));
    const { player: ada } = await joinAs(server, code, "Ada");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);

    expect(await answer(ada, 1, [0])).toMatchObject({ accepted: false, reason: "not_accepting" });
    expect((await answer(ada, 0, [0])).accepted).toBe(true);
    await host.waitForPhase("reveal");
    host.press("next");
    await host.waitForPhase("leaderboard");
    host.press("next");
    await ada.waitForPhase("question", 8000);

    expect(await answer(ada, 0, [1])).toMatchObject({ accepted: false, reason: "too_late" });
    expect((await answer(ada, 1, [0])).accepted).toBe(true);
    for (const c of [host, ada]) c.close();
  }, 40_000);

  it("near the deadline an answer still scores (about half speed points); after the clock closes it is too late", async () => {
    // 10 s questions; Ada answers ~7 s in, which leaves a 3 s margin for a slow test machine.
    const { host, code } = await hostGame(server, quiz([single("Q1")], {}, { defaults: { timeLimitSec: 10, points: "standard" } }));
    const { player: ada } = await joinAs(server, code, "Ada");
    const { player: bo } = await joinAs(server, code, "Bo");
    host.command({ kind: "start" });
    await ada.waitForPhase("question", 8000);

    await sleep(7000);
    expect((await answer(ada, 0, [0])).accepted).toBe(true);
    // Nobody presses anything: the clock closes the question.
    const boReveal = await playerViewWhere(bo, (v) => v.phase === "reveal", 10_000);
    expect(boReveal.result?.outcome).toBe("no_answer");
    expect(await answer(bo, 0, [0])).toMatchObject({ accepted: false, reason: "too_late" });

    const adaReveal = await playerViewWhere(ada, (v) => v.phase === "reveal");
    // Speed factor 1 − (t/T)/2 with t ≥ 7 s of 10 s: at most 650, and never below 500 while on time.
    expect(adaReveal.result?.points.speed).toBeGreaterThanOrEqual(500);
    expect(adaReveal.result?.points.speed).toBeLessThanOrEqual(660);
    for (const c of [host, ada, bo]) c.close();
  }, 40_000);
});
