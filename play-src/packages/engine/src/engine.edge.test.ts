import { describe, expect, it } from "vitest";
import { PHASES, type HostCommand, type Phase, type QuizSettingsInput } from "@bitblitz/schema";
import { DROP_GRACE_MS, step } from "./engine";
import { COUNTDOWN_MS, type EngineEvent, type GameState, type OutgoingMessage } from "./state";
import { Harness, sampleQuiz } from "./test-harness";
import { standings } from "./views";

// Edge cases for the game flow in PLAN.md "Game flow and settings" and "Points system",
// beyond engine.test.ts. The sample quiz is:
//   Q1 single, 20 s, correct slot 0 · Q2 true/false, 10 s, correct "True" (slot 0) ·
//   Q3 multi, double points, 20 s, correct slots 0 and 1.

const game = (settings: QuizSettingsInput = {}) => new Harness(sampleQuiz({ settings }));

/** From a reveal, press Next until the next question's countdown has run and it is open. */
function toNextQuestion(g: Harness) {
  while (g.state.phase === "reveal" || g.state.phase === "leaderboard") g.press("next");
  g.advance(COUNTDOWN_MS);
}

function rejection(messages: OutgoingMessage[]) {
  return messages.find((m) => m.message.type === "command_rejected" || m.message.type === "join_rejected")?.message;
}

describe("class size", () => {
  it("zero players: the teacher can still close an empty lobby, and nobody can join afterwards", () => {
    const g = game();
    g.host({ kind: "end" });
    expect(g.state.phase).toBe("ended");
    expect(g.joinResult("Ada")).toEqual({ type: "join_rejected", reason: "game_over" });
  });

  it("one player: plays every question to a podium of one, ranked first with nobody to chase", () => {
    const g = game({ fastestFinger: false });
    const solo = g.join("Solo");
    g.startAndOpenFirstQuestion();
    g.answer(solo, [0]); // the only player has answered, so the reveal comes at once
    expect(g.state.phase).toBe("reveal");
    toNextQuestion(g);
    g.answer(solo, [0]);
    toNextQuestion(g);
    g.answer(solo, [0, 1]);
    g.press("next");

    expect(g.state.phase).toBe("podium");
    expect(g.hostView().podium).toEqual([expect.objectContaining({ nickname: "Solo", rank: 1, score: 1000 + 1050 + 2100 })]);
    expect(g.playerView(solo)).toMatchObject({ rank: 1 });
  });

  it("a full room of 300 (the largest capacity) gets unique generated names, refuses the 301st, and plays", () => {
    const g = game({ lobbyCapacity: 300, generatedNicknamesOnly: true, fastestFinger: false });
    const ids: string[] = [];
    for (let i = 0; i < 300; i++) {
      const welcome = g.send({ type: "join", connectionId: `c${i}`, nickname: "whatever", token: `t${i}` })[0]!.message;
      expect(welcome.type, `join ${i}`).toBe("welcome");
      if (welcome.type === "welcome") ids.push(welcome.playerId);
    }
    const names = Object.values(g.state.players).map((p) => p.nickname.toLowerCase());
    expect(new Set(names).size).toBe(300);
    expect(g.send({ type: "join", connectionId: "c300", nickname: "x", token: "t300" })[0]!.message).toEqual({
      type: "join_rejected",
      reason: "room_full",
    });

    g.startAndOpenFirstQuestion();
    for (const id of ids.slice(0, 299)) g.answer(id, [0]);
    expect(g.state.phase).toBe("question"); // one still to answer
    g.answer(ids[299]!, [1]);
    expect(g.state.phase).toBe("reveal");
    g.press("next");
    const board = g.hostView().leaderboard!;
    expect(board.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(board.every((e) => e.score === 1000)).toBe(true);
  }, 30_000); // 300 players: about 2 s on CI

  it("kicking someone from a full room frees a place", () => {
    const g = game({ lobbyCapacity: 2 });
    g.join("Ada");
    const bo = g.join("Bo");
    expect(g.joinResult("Cy")).toMatchObject({ reason: "room_full" });
    g.host({ kind: "kick", playerId: bo });
    expect(g.joinResult("Cy").type).toBe("welcome");
  });
});

describe("players who never answer", () => {
  it("score nothing, lose their streak, and rank below a classmate who tried and also scored nothing", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada"); // always right
    const bo = g.join("Bo"); // always wrong, but answers
    const cy = g.join("Cy"); // right on Q1, silent on Q2
    const dee = g.join("Dee"); // never answers
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.answer(bo, [1]);
    g.answer(cy, [0]);
    g.advance(20_000);
    toNextQuestion(g);
    g.answer(ada, [0]);
    g.advance(1_000);
    g.answer(bo, [1]);
    g.advance(10_000); // Cy and Dee stay silent; the clock closes Q2

    expect(g.playerView(cy).result).toMatchObject({ outcome: "no_answer", streak: 0, points: { total: 0 } });
    expect(g.playerView(ada).result).toMatchObject({ outcome: "correct", streak: 2 });
    expect(g.playerView(dee).result).toMatchObject({ outcome: "no_answer", points: { total: 0 } });
    g.press("next");
    const order = g.hostView().leaderboard!.map((e) => e.nickname);
    expect(order.indexOf("Bo")).toBeLessThan(order.indexOf("Dee"));
  });

  it("a question nobody answers closes on the clock and resets everyone's streak", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.answer(bo, [0]);
    toNextQuestion(g);
    g.advance(10_000);
    expect(g.state.phase).toBe("reveal");
    expect(g.hostView().reveal!.counts).toEqual([0, 0]);
    expect([g.state.players[ada]!.streak, g.state.players[bo]!.streak]).toEqual([0, 0]);
  });
});

describe("joining late and leaving mid-question", () => {
  it("a student who drops mid-question and reconnects before the clock can still answer and be scored", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.send({ type: "disconnect", playerId: bo });
    g.advance(4_000);
    g.send({ type: "resume", connectionId: "bo-again", token: "token-Bo" });
    expect(g.answer(bo, [0])).toMatchObject({ accepted: true });
    g.answer(ada, [1]);
    expect(g.playerView(bo).result).toMatchObject({ outcome: "correct", points: { speed: 900 } });
  });

  it("a student who answered and then dropped keeps their answer", () => {
    const g = game();
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.send({ type: "disconnect", playerId: ada });
    g.answer(bo, [1]);
    expect(g.state.phase).toBe("reveal");
    expect(g.state.records[0]!.results[ada]).toMatchObject({ outcome: "correct" });
  });

  it("a student who drops and never comes back keeps earlier points and is scored as no answer", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.answer(bo, [0]);
    toNextQuestion(g);
    g.send({ type: "disconnect", playerId: bo });
    g.answer(ada, [0]); // the only connected player has answered
    expect(g.state.phase).toBe("question"); // Bo's grace to reconnect
    g.advance(DROP_GRACE_MS);
    expect(g.state.phase).toBe("reveal");
    expect(g.state.players[bo]!.score).toBe(1000);
    expect(g.state.records[1]!.results[bo]).toMatchObject({ outcome: "no_answer", streak: 0 });
  });

  it("a late joiner on the reveal gets no result for a question they never saw, then plays the next one", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    const late = g.join("Late");
    expect(g.playerView(late)).toMatchObject({ phase: "reveal", result: null, rank: null, score: 0 });
    toNextQuestion(g);
    g.answer(late, [0]);
    g.answer(ada, [1]);
    expect(g.playerView(late).result).toMatchObject({ outcome: "correct", points: { speed: 1000 } });
  });

  it("when everyone has dropped out, the question waits for the clock instead of revealing at 0 of 0", () => {
    const g = game();
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.send({ type: "disconnect", playerId: ada });
    g.send({ type: "disconnect", playerId: bo });
    expect(g.state.phase).toBe("question");
    g.advance(20_000);
    expect(g.state.phase).toBe("reveal");
  });

  it("when the teacher removes everyone mid-game, the game still finishes, with an empty podium", () => {
    const g = game();
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.answer(bo, [0]);
    toNextQuestion(g);
    g.host({ kind: "kick", playerId: ada });
    g.host({ kind: "kick", playerId: bo });
    g.advance(10_000);
    expect(g.state.phase).toBe("reveal");
    g.host({ kind: "end" });
    expect(g.state.phase).toBe("podium");
    expect(g.hostView().podium).toEqual([]);
    g.press("next");
    expect(g.state.phase).toBe("ended");
  });

  it("a student who disconnects in the lobby is still in the game when it starts", () => {
    const g = game();
    const ada = g.join("Ada");
    g.send({ type: "disconnect", playerId: ada });
    g.host({ kind: "start" });
    expect(g.state.phase).toBe("countdown");
    expect(Object.keys(g.state.players)).toEqual([ada]);
  });
});

describe("timer edges", () => {
  it("the countdown opens the question at exactly 3 s, not a millisecond before", () => {
    const g = game();
    g.join("Ada");
    g.host({ kind: "start" });
    g.advance(COUNTDOWN_MS - 1);
    expect(g.state.phase).toBe("countdown");
    g.advance(1);
    expect(g.state.phase).toBe("question");
  });

  it("with no latency measured, the question closes exactly at its time limit", () => {
    const g = game();
    g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.advance(19_999);
    expect(g.state.phase).toBe("question");
    g.advance(1);
    expect(g.state.phase).toBe("reveal");
  });

  it("an answer sent while the teacher has paused is not accepted, and the pause is not charged to the student", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.advance(2_000);
    g.host({ kind: "pause" });
    g.advance(60_000);
    expect(g.answer(ada, [0])).toMatchObject({ accepted: false, reason: "not_accepting" });
    g.host({ kind: "resume" });
    g.answer(ada, [0]);
    expect(g.playerView(ada).result).toMatchObject({ points: { speed: 950 } }); // t = 2 s
  });

  it("the time-limit override replaces every question's own limit", () => {
    const g = game({ timeLimitOverrideSec: 5 });
    g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.advance(5_000);
    expect(g.state.phase).toBe("reveal");
  });

  it("autoplay waits revealSec on the reveal and leaderboardSec on the leaderboard, to the millisecond", () => {
    const g = game({ autoplay: true, revealSec: 2, leaderboardSec: 3 });
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.advance(1_999);
    expect(g.state.phase).toBe("reveal");
    g.advance(1);
    expect(g.state.phase).toBe("leaderboard");
    g.advance(2_999);
    expect(g.state.phase).toBe("leaderboard");
    g.advance(1);
    expect(g.state.phase).toBe("countdown");
  });

  it("with autoplay on, a whole game runs from start to podium with no presses", () => {
    const g = game({ autoplay: true });
    g.join("Ada");
    g.host({ kind: "start" });
    g.advance(10 * 60_000);
    expect(g.state.phase).toBe("podium"); // the podium waits for the teacher to finish
  });
});

describe("the teacher skipping and ending", () => {
  it("skip is refused in the lobby, on the podium and after the end", () => {
    const g = game();
    const ada = g.join("Ada");
    expect(rejection(g.press("skip"))).toMatchObject({ reason: "not_allowed_in_phase" });
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.host({ kind: "end" });
    expect(g.state.phase).toBe("podium");
    expect(rejection(g.press("skip"))).toMatchObject({ reason: "not_allowed_in_phase" });
    g.press("next");
    expect(rejection(g.press("skip"))).toMatchObject({ reason: "not_allowed_in_phase" });
  });

  it("skipping the last question after earlier ones were scored goes to the podium", () => {
    const g = game();
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    toNextQuestion(g);
    g.answer(ada, [0]);
    toNextQuestion(g);
    g.press("skip");
    expect(g.state.phase).toBe("podium");
  });

  it("skipping every question ends the game with no podium and a review that lists them all as skipped", () => {
    const g = game();
    g.join("Ada");
    g.host({ kind: "start" });
    g.press("skip"); // Q1, during its countdown
    g.advance(COUNTDOWN_MS);
    g.press("skip"); // Q2, while open
    g.press("skip"); // Q3, during its countdown
    expect(g.state.phase).toBe("ended");
    expect(g.hostView().review!.map((r) => r.skipped)).toEqual([true, true, true]);
  });

  it("ending during a question drops it unscored; points from earlier questions stand", () => {
    const g = game({ fastestFinger: false });
    const ada = g.join("Ada");
    g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.advance(20_000);
    toNextQuestion(g);
    g.answer(ada, [0]); // Bo has not answered, so Q2 is still open
    g.host({ kind: "end" });
    expect(g.state.phase).toBe("podium");
    expect(g.state.players[ada]!.score).toBe(1000);
  });

  it("End after the game is over is refused", () => {
    const g = game();
    g.host({ kind: "end" });
    expect(rejection(g.host({ kind: "end" }))).toMatchObject({ reason: "not_allowed_in_phase" });
  });

  it("nobody can join once the podium is showing", () => {
    const g = game();
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    g.host({ kind: "end" });
    expect(g.joinResult("Late")).toEqual({ type: "join_rejected", reason: "game_over" });
  });

  it("Reveal now before anyone answers scores everyone as no answer", () => {
    const g = game();
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.press("reveal_now");
    expect(g.playerView(ada).result).toMatchObject({ outcome: "no_answer", points: { total: 0 } });
  });

  it("Start is refused once the game is running", () => {
    const g = game();
    g.join("Ada");
    g.host({ kind: "start" });
    expect(rejection(g.host({ kind: "start" }))).toMatchObject({ reason: "not_allowed_in_phase" });
  });
});

describe("ties on the leaderboard and podium (rule 9)", () => {
  it("three students tied on score and time are placed by join order, each with their own rank", () => {
    const g = game({ fastestFinger: false });
    const [a, b, c] = [g.join("Ann"), g.join("Ben"), g.join("Cat")];
    g.startAndOpenFirstQuestion();
    g.advance(1_000);
    g.answer(c, [0]);
    g.answer(b, [0]);
    g.answer(a, [0]);
    g.host({ kind: "end" });
    expect(g.hostView().podium!.map((e) => [e.nickname, e.rank, e.score])).toEqual([
      ["Ann", 1, 975],
      ["Ben", 2, 975],
      ["Cat", 3, 975],
    ]);
  });

  it("a fourth student tied with third place is not on the podium", () => {
    const g = game({ fastestFinger: false });
    const ids = ["Ann", "Ben", "Cat", "Dan"].map((n) => g.join(n));
    g.startAndOpenFirstQuestion();
    for (const id of ids) g.answer(id, [0]);
    g.host({ kind: "end" });
    expect(g.hostView().podium!.map((e) => e.nickname)).toEqual(["Ann", "Ben", "Cat"]);
  });

  it("with fastest finger on, identical answers in the same millisecond still rank the earlier joiner first", () => {
    const g = game();
    const a = g.join("Ann");
    const b = g.join("Ben");
    g.startAndOpenFirstQuestion();
    g.answer(b, [0]);
    g.answer(a, [0]);
    expect([g.playerView(a).result?.fastestPlace, g.playerView(b).result?.fastestPlace]).toEqual([1, 2]);
    expect(g.playerView(a).result?.rank).toBe(1);
  });
});

describe("question types in play", () => {
  it("true/false takes exactly one of its two slots", () => {
    const g = game();
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    toNextQuestion(g);
    expect(g.answer(ada, [2])).toMatchObject({ accepted: false, reason: "invalid_choice" });
    expect(g.answer(ada, [0, 1])).toMatchObject({ accepted: false, reason: "invalid_choice" });
    expect(g.answer(ada, [1])).toMatchObject({ accepted: true });
  });

  it("multi-select takes any non-empty selection, and refuses an empty one", () => {
    const g = game();
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    g.answer(ada, [0]);
    toNextQuestion(g);
    g.answer(ada, [0]);
    toNextQuestion(g);
    expect(g.answer(ada, [])).toMatchObject({ accepted: false, reason: "invalid_choice" });
    expect(g.answer(ada, [3, 2, 1, 0])).toMatchObject({ accepted: true });
  });

  it("a fractional or negative slot is refused, and a repeated pick on single choice counts once", () => {
    const g = game();
    const ada = g.join("Ada");
    g.startAndOpenFirstQuestion();
    expect(g.answer(ada, [0.5])).toMatchObject({ reason: "invalid_choice" });
    expect(g.answer(ada, [-1])).toMatchObject({ reason: "invalid_choice" });
    expect(g.answer(ada, [0, 0])).toMatchObject({ accepted: true });
    expect(g.hostView().reveal!.counts).toEqual([1, 0, 0, 0]);
  });

  it("an answer from someone who is not (or no longer) in the game is ignored", () => {
    const g = game();
    const ada = g.join("Ada");
    const bo = g.join("Bo");
    g.startAndOpenFirstQuestion();
    g.host({ kind: "kick", playerId: bo });
    expect(g.send({ type: "answer", playerId: bo, questionIndex: 0, choice: [0] })).toEqual([]);
    expect(g.send({ type: "answer", playerId: "p999", questionIndex: 0, choice: [0] })).toEqual([]);
    expect(g.state.phase).toBe("question");
    void ada;
  });
});

// ---------- the state machine under random play ----------

const ALLOWED_NEXT: Record<Phase, Phase[]> = {
  lobby: ["countdown", "ended"],
  countdown: ["question", "countdown", "podium", "ended"],
  question: ["reveal", "countdown", "podium", "ended"],
  reveal: ["leaderboard", "countdown", "podium"],
  leaderboard: ["countdown", "podium"],
  podium: ["ended"],
  ended: [],
};

function generator(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!;
  return { int, pick, chance: (p: number) => next() < p };
}

/** Checks the rules that must hold after every single step, whatever happened. */
function checkStep(before: GameState, after: GameState, event: EngineEvent, messages: OutgoingMessage[], where: string) {
  expect(PHASES, where).toContain(after.phase);
  if (after.phase !== before.phase) expect(ALLOWED_NEXT[before.phase], `${where}: ${before.phase} → ${after.phase}`).toContain(after.phase);

  if (["countdown", "question", "reveal", "leaderboard"].includes(after.phase)) {
    expect(after.questionIndex, where).toBeGreaterThanOrEqual(0);
    expect(after.questionIndex, where).toBeLessThan(after.plan.length);
  }
  if (after.phase === "question") expect(after.open?.index, where).toBe(after.questionIndex);
  // The game never stalls: a running countdown or question always has a timer to fire.
  if ((after.phase === "countdown" || after.phase === "question") && !after.paused) expect(after.timer, where).not.toBeNull();

  // With the teacher screen away, reveal and leaderboard never move on by themselves, and a
  // held timer only exists then.
  if (before.hostConnected === false && event.type === "tick" && (before.phase === "reveal" || before.phase === "leaderboard")) {
    expect(after.phase, `${where}: autoplay ran with no teacher screen`).toBe(before.phase);
  }
  if (after.heldTimer) {
    expect(after.hostConnected, where).toBe(false);
    expect(["reveal", "leaderboard"], where).toContain(after.phase);
    expect(after.timer, where).toBeNull();
    expect(after.heldTimer.remainingMs, where).toBeGreaterThanOrEqual(0);
    expect(after.heldTimer.remainingMs, where).toBeLessThanOrEqual(after.heldTimer.totalMs);
  }

  const scoredThisStep = before.phase === "question" && after.phase === "reveal";
  for (const p of Object.values(after.players)) {
    const who = `${where}, ${p.nickname}`;
    expect(Number.isInteger(p.score) && p.score >= 0, `${who}: score ${p.score}`).toBe(true);
    expect(Number.isInteger(p.streak) && p.streak >= 0, `${who}: streak ${p.streak}`).toBe(true);
    expect(Number.isFinite(p.totalResponseMs) && p.totalResponseMs >= 0, `${who}: time ${p.totalResponseMs}`).toBe(true);
    expect(Number.isFinite(p.lastSeenAt), `${who}: last seen ${p.lastSeenAt}`).toBe(true);
    const earlier = before.players[p.id];
    if (earlier) {
      const gained = p.score - earlier.score;
      expect(gained, who).toBeGreaterThanOrEqual(0);
      if (!scoredThisStep) expect(gained, `${who}: points outside a reveal`).toBe(0);
      expect(gained, who).toBeLessThanOrEqual(2000 * 5 + 100 + 250);
    }
  }

  // Ranks follow the scores: the board is in score order, numbered 1, 2, 3… without gaps.
  const ranked = standings(after);
  for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1]!.score, where).toBeGreaterThanOrEqual(ranked[i]!.score);
  // Every screen that hears the answer count in one step hears the same numbers.
  const counts = messages.flatMap((m) => (m.message.type === "answer_progress" ? [JSON.stringify(m.message)] : []));
  expect(new Set(counts).size, `${where}: answer counts disagree`).toBeLessThanOrEqual(1);
  for (const m of messages) {
    if (m.message.type === "view" && m.message.view.role === "player") {
      const view = m.message.view;
      expect(view.reveal !== null, `${where}: phone reveal in ${view.phase}`).toBe(view.phase === "reveal");
      expect(view.answered !== null, `${where}: phone count in ${view.phase}`).toBe(view.phase === "question");
      if (view.answered) expect(view.answered.count, where).toBeLessThanOrEqual(view.answered.total);
    }
    if (m.to.kind === "host" && m.message.type === "view" && m.message.view.role === "host") {
      for (const board of [m.message.view.leaderboard, m.message.view.podium]) {
        if (!board) continue;
        expect(board.map((e) => e.rank), where).toEqual(board.map((_, i) => i + 1));
        expect(board.map((e) => e.playerId), where).toEqual(ranked.slice(0, board.length).map((p) => p.id));
      }
    }
    // No answer key reaches a phone before the question is scored: only a reveal view carries it.
    const phoneReveal = m.message.type === "view" && m.message.view.role === "player" && m.message.view.phase === "reveal";
    if (m.to.kind !== "host" && !phoneReveal) expect(JSON.stringify(m.message), where).not.toMatch(/"correct"\s*:/);
  }
}

class CheckedHarness extends Harness {
  steps = 0;
  /** Steps that ended with an autoplay timer held for a missing teacher screen. */
  heldSteps = 0;
  label = "";
  override send(event: EngineEvent): OutgoingMessage[] {
    const before = this.state;
    const messages = super.send(event);
    this.steps += 1;
    checkStep(before, this.state, event, messages, `${this.label} step ${this.steps} (${JSON.stringify(event)})`);
    if (this.state.heldTimer) this.heldSteps += 1;
    return messages;
  }
}

/** Plays one random game: students joining, dropping, answering anything; the teacher pressing anything. */
function playRandomGame(seed: number): { state: GameState; log: unknown[]; heldSteps: number } {
  const r = generator(seed);
  const quiz = sampleQuiz({
    settings: {
      autoplay: r.chance(0.5),
      revealSec: 2,
      leaderboardSec: 2,
      multiPenalty: r.chance(0.5),
      pointsMultiplier: r.pick([0, 0.5, 1, 2, 5]),
      leaderboardEvery: r.int(1, 3),
      lateJoin: r.chance(0.7),
      shuffleQuestions: r.chance(0.5),
      shuffleAnswers: r.chance(0.5),
      fastestFinger: r.chance(0.7),
      streaks: r.chance(0.7),
      lobbyCapacity: r.int(1, 8),
      teams: { enabled: r.chance(0.3), size: 2 },
    },
  });
  const g = new CheckedHarness(quiz, seed);
  g.label = `seed ${seed}`;
  const tokens: string[] = [];
  const ids = () => [...new Set([...Object.keys(g.state.players), "p1", "p2", "p3"])];
  const seen = () => ({ phase: g.state.phase, questionIndex: g.state.questionIndex });

  for (let i = 0; i < 120; i++) {
    const roll = r.int(0, 99);
    if (roll < 12) {
      const token = `tok${tokens.length}`;
      tokens.push(token);
      const welcome = g.send({ type: "join", connectionId: `c${i}`, nickname: `Kid${tokens.length}`, token })[0]?.message;
      // Some phones fall asleep in a pocket and never answer the countdown ping.
      if (welcome?.type === "welcome" && r.chance(0.3)) g.silent.add(welcome.playerId);
    } else if (roll < 17) {
      g.send({ type: "disconnect", playerId: r.pick(ids()) });
    } else if (roll < 21 && tokens.length) {
      g.send({ type: "resume", connectionId: `r${i}`, token: r.pick(tokens) });
    } else if (roll < 45) {
      const choice = Array.from({ length: r.int(0, 3) }, () => r.int(-1, 5));
      g.send({ type: "answer", playerId: r.pick(ids()), questionIndex: g.state.questionIndex + r.int(-1, 1), choice });
    } else if (roll < 50) {
      g.send({ type: "latency", playerId: r.pick(ids()), rttMs: r.pick([-5, Number.NaN, 0, 40, 900, 5_000, Infinity]) });
    } else if (roll < 54) {
      // The projector's laptop lid closes and opens again.
      g.send({ type: r.chance(0.5) ? "host_disconnected" : "host_connected" });
    } else if (roll < 75) {
      const stale = { phase: r.pick(PHASES), questionIndex: r.int(-1, 3) };
      const commands: HostCommand[] = [
        { kind: "start" },
        { kind: "next", seen: r.chance(0.85) ? seen() : stale },
        { kind: "skip", seen: r.chance(0.85) ? seen() : stale },
        { kind: "reveal_now", seen: seen() },
        { kind: "pause" },
        { kind: "resume" },
        { kind: "end" },
        { kind: "kick", playerId: r.pick(ids()) },
        { kind: "lock", locked: r.chance(0.5) },
        { kind: "update_settings", patch: { autoplay: r.chance(0.5) } },
        { kind: "update_settings", patch: { pointsMultiplier: r.pick([0, 1, 2]) } },
        { kind: "rename", playerId: r.pick(ids()), nickname: `Renamed${i}` },
      ];
      // End is rare, so most games get deep into the quiz.
      const command = r.pick(commands);
      if (command.kind !== "end" || r.chance(0.2)) g.host(command);
    } else {
      g.advance(r.pick([0, 1, 500, 2_000, 3_000, 9_999, 10_000, 20_000, 25_000]));
    }
  }

  // However it went, the teacher can always bring the game to its end.
  if (g.state.phase !== "ended") g.host({ kind: "end" });
  if (g.state.phase === "podium") g.press("next");
  expect(g.state.phase, `seed ${seed}`).toBe("ended");
  return { state: g.state, log: g.log, heldSteps: g.heldSteps };
}

describe("the state machine under 300 random games", () => {
  it("only moves along the plan's phases, never stalls, never takes points away, ranks by score and never leaks answers", () => {
    let playedToTheLastQuestion = 0;
    let gamesWithAHeldTimer = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { state, heldSteps } = playRandomGame(seed);
      if (state.records.filter((r) => !r.skipped).length === state.plan.length) playedToTheLastQuestion += 1;
      if (heldSteps > 0) gamesWithAHeldTimer += 1;
    }
    // A sanity check on the generator itself: plenty of games get through the whole quiz, and
    // plenty hold autoplay for a missing teacher screen.
    expect(playedToTheLastQuestion).toBeGreaterThan(50);
    expect(gamesWithAHeldTimer).toBeGreaterThan(20);
  }, 30_000); // generated cases: well under 2 s here, slower on CI runners

  it("is deterministic: the same seed and events give the same game, message for message", () => {
    for (const seed of [5, 77, 202]) expect(playRandomGame(seed)).toEqual(playRandomGame(seed));
  });

  it("step() never changes the state it was given", () => {
    const g = game();
    g.join("Ada");
    const frozen = structuredClone(g.state);
    step(g.state, { type: "host_command", command: { kind: "start" } }, g.now);
    expect(g.state).toEqual(frozen);
  });
});
