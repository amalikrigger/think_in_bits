import { describe, expect, it } from "vitest";
import {
  judge,
  oneWayLatencyMs,
  responseTimeMs,
  scoreQuestion,
  speedFactor,
  type ScoringAnswer,
  type ScoringInput,
} from "./scoring";
import type { PointsLevel, QuestionType } from "@bitblitz/schema";

// Edge cases and invariants for PLAN.md "Points system", beyond the rule-by-rule table in
// scoring.test.ts. T = 20 s unless a test says otherwise.
const T = 20_000;

/** A small deterministic generator, so a failing property prints a reproducible case. */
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
  return { next, int, pick, chance: (p: number) => next() < p };
}

function singleAnswer(overrides: Partial<ScoringInput> & { t: number; choice?: number[] }) {
  const { t, choice = [0], ...rest } = overrides;
  return scoreQuestion({
    type: "single",
    correct: [0],
    points: "standard",
    multiplier: 1,
    timeLimitMs: T,
    fastestFinger: false,
    streaks: false,
    multiPenalty: false,
    streaksBefore: {},
    playerIds: ["a"],
    answers: [{ playerId: "a", choice, responseMs: t, receivedAt: 1_000_000 + Math.max(0, t), joinSeq: 0 }],
    ...rest,
  }).a!;
}

describe("speed points at the edges of the clock (rules 2–4)", () => {
  it.each([
    ["fastest possible (t = 0)", "standard", 0, 1000],
    ["1 ms in", "standard", 1, 1000],
    ["slowest on-time answer (t = T)", "standard", T, 500],
    ["1 ms before the deadline", "standard", T - 1, 500],
    ["1 ms after the deadline", "standard", T + 1, 0],
    ["long after the deadline", "standard", 10 * T, 0],
    ["double, at t = T", "double", T, 1000],
    ["double, 1 ms late", "double", T + 1, 0],
  ] as const)("%s on a %s question → %s speed points", (_label, points, t, expected) => {
    expect(singleAnswer({ points, t }).points.speed).toBe(expected);
  });

  it("a negative fair time (latency larger than the wait) counts as an instant answer, not a bonus", () => {
    expect(singleAnswer({ t: -5_000 }).points.speed).toBe(1000);
  });

  it("an on-time answer to the shortest allowed question (5 s) at its deadline still scores half", () => {
    expect(singleAnswer({ timeLimitMs: 5_000, t: 5_000 }).points.speed).toBe(500);
  });

  // BUG: (low; not reachable through the engine today, because step() drops non-finite latency
  // samples and the clock is the server's own.) Expected: a NaN response time is treated as
  // not on time and scores 0. Actual: speed and total come back NaN, because the late answer's
  // fraction 0 is multiplied by speedFactor(NaN) = NaN. One NaN added to a player's score would
  // stay forever and break the leaderboard sort for the whole class.
  it.skip("a NaN response time scores nothing rather than NaN points", () => {
    const result = singleAnswer({ t: Number.NaN });
    expect(result.points).toEqual({ speed: 0, first: 0, streak: 0, total: 0 });
  });

  it("speed factor never leaves [0.5, 1], whatever time it is given", () => {
    for (const t of [-1e9, -1, 0, 1, T / 3, T, T + 1, 1e12, Number.POSITIVE_INFINITY]) {
      const factor = speedFactor(t, T);
      expect(factor, `t = ${t}`).toBeGreaterThanOrEqual(0.5);
      expect(factor, `t = ${t}`).toBeLessThanOrEqual(1);
    }
  });

  it("answering sooner never scores fewer speed points", () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let t = 0; t <= T; t += 37) {
      const speed = singleAnswer({ t }).points.speed;
      expect(speed, `t = ${t}`).toBeLessThanOrEqual(previous);
      previous = speed;
    }
  });
});

describe("points multiplier (settings)", () => {
  it.each([
    [0, 0],
    [0.5, 500],
    [1, 1000],
    [2, 2000],
    [5, 5000],
  ])("×%s on a standard question answered instantly → %s speed points", (multiplier, expected) => {
    expect(singleAnswer({ multiplier, t: 0 }).points.speed).toBe(expected);
  });

  it("a fractional multiplier still gives whole points", () => {
    const result = singleAnswer({ multiplier: 1.37, t: 3_333 });
    expect(Number.isInteger(result.points.speed)).toBe(true);
  });

  it("2× doubles base points but not the bonuses (per-question maximum 2000 + 100 + 250)", () => {
    const result = singleAnswer({ multiplier: 2, fastestFinger: true, streaks: true, streaksBefore: { a: 10 }, t: 0 });
    expect(result.points).toEqual({ speed: 2000, first: 100, streak: 250, total: 2350 });
  });

  it("0× on a double question is still a no-points round", () => {
    const result = singleAnswer({ points: "double", multiplier: 0, fastestFinger: true, streaks: true, streaksBefore: { a: 2 }, t: 0 });
    expect(result).toMatchObject({ outcome: "correct", streak: 2, fastestPlace: null, points: { total: 0 } });
  });
});

describe("fastest finger at the edges (rule 6)", () => {
  const race = (answers: Array<Pick<ScoringAnswer, "playerId" | "choice" | "responseMs" | "receivedAt"> & { joinSeq?: number }>) =>
    scoreQuestion({
      type: "single",
      correct: [0],
      points: "standard",
      multiplier: 1,
      timeLimitMs: T,
      fastestFinger: true,
      streaks: false,
      multiPenalty: false,
      streaksBefore: {},
      playerIds: answers.map((a) => a.playerId),
      answers: answers.map((a, i) => ({ joinSeq: i, ...a })),
    });

  it("gives no place to a correct answer that arrived after the deadline", () => {
    const result = race([
      { playerId: "late", choice: [0], responseMs: T + 1, receivedAt: 100 },
      { playerId: "onTime", choice: [0], responseMs: 5_000, receivedAt: 200 },
    ]);
    expect(result.late).toMatchObject({ outcome: "wrong", fastestPlace: null, points: { total: 0 } });
    expect(result.onTime!.fastestPlace).toBe(1);
  });

  it("with only one correct answer, only first place is handed out", () => {
    const result = race([
      { playerId: "right", choice: [0], responseMs: 9_000, receivedAt: 900 },
      { playerId: "wrong1", choice: [1], responseMs: 1_000, receivedAt: 100 },
      { playerId: "wrong2", choice: [2], responseMs: 2_000, receivedAt: 200 },
    ]);
    expect(Object.values(result).map((r) => r.fastestPlace)).toEqual([1, null, null]);
  });

  it("three answers arriving in the same millisecond are placed by join order", () => {
    const result = race([
      { playerId: "joinedThird", choice: [0], responseMs: 1_000, receivedAt: 500, joinSeq: 7 },
      { playerId: "joinedFirst", choice: [0], responseMs: 1_000, receivedAt: 500, joinSeq: 2 },
      { playerId: "joinedSecond", choice: [0], responseMs: 1_000, receivedAt: 500, joinSeq: 4 },
    ]);
    expect([result.joinedFirst!.fastestPlace, result.joinedSecond!.fastestPlace, result.joinedThird!.fastestPlace]).toEqual([1, 2, 3]);
  });

  it("the fourth correct answer gets no bonus", () => {
    const result = race(
      ["p1", "p2", "p3", "p4"].map((playerId, i) => ({ playerId, choice: [0], responseMs: i * 100, receivedAt: i * 100 })),
    );
    expect(result.p4).toMatchObject({ fastestPlace: null, points: { first: 0 } });
  });
});

describe("streaks at the edges (rule 7)", () => {
  it("a late correct answer resets the streak, like a wrong one", () => {
    const result = singleAnswer({ streaks: true, streaksBefore: { a: 4 }, t: T + 1 });
    expect(result).toMatchObject({ streak: 0, points: { streak: 0 } });
  });

  it("a partial multi-select keeps its partial points but resets the streak", () => {
    const result = singleAnswer({ type: "multi", correct: [0, 1], choice: [0], streaks: true, streaksBefore: { a: 5 }, t: 0 });
    expect(result).toMatchObject({ outcome: "partial", streak: 0, points: { speed: 500, streak: 0 } });
  });

  it("a player missing from streaksBefore (a late joiner) starts from zero", () => {
    const result = singleAnswer({ streaks: true, streaksBefore: {}, t: 0 });
    expect(result).toMatchObject({ streak: 1, points: { streak: 0 } });
  });
});

describe("multi-select penalty (rule 5, multiPenalty on)", () => {
  it("never takes a score below zero, however many wrong boxes are ticked", () => {
    const result = singleAnswer({ type: "multi", correct: [0], choice: [1, 2, 3, 4, 5], multiPenalty: true, t: 0 });
    expect(result).toMatchObject({ outcome: "wrong", points: { speed: 0, total: 0 } });
  });

  it("every option correct: ticking them all is exactly right", () => {
    const result = singleAnswer({ type: "multi", correct: [0, 1, 2, 3], choice: [3, 2, 1, 0], multiPenalty: true, t: 0 });
    expect(result).toMatchObject({ outcome: "correct", points: { speed: 1000 } });
  });
});

describe("players with no result to give", () => {
  it("an empty class scores to an empty result", () => {
    expect(singleAnswerless([])).toEqual({});
  });

  it("everyone silent: all no_answer, no fastest places", () => {
    const result = singleAnswerless(["a", "b", "c"]);
    expect(Object.values(result).map((r) => [r.outcome, r.fastestPlace, r.points.total])).toEqual([
      ["no_answer", null, 0],
      ["no_answer", null, 0],
      ["no_answer", null, 0],
    ]);
  });

  function singleAnswerless(playerIds: string[]) {
    return scoreQuestion({
      type: "single",
      correct: [0],
      points: "standard",
      multiplier: 1,
      timeLimitMs: T,
      fastestFinger: true,
      streaks: true,
      multiPenalty: false,
      streaksBefore: Object.fromEntries(playerIds.map((id) => [id, 3])),
      playerIds,
      answers: [],
    });
  }
});

describe("fair timing inputs (rule 3)", () => {
  it("one-way latency stays within 0–1000 ms and ignores sample order", () => {
    const random = generator(7);
    for (let run = 0; run < 500; run++) {
      const samples = Array.from({ length: random.int(1, 7) }, () => random.int(0, 6_000));
      const latency = oneWayLatencyMs(samples);
      expect(latency).toBeGreaterThanOrEqual(0);
      expect(latency).toBeLessThanOrEqual(1000);
      expect(oneWayLatencyMs([...samples].reverse())).toBe(latency);
    }
  });

  it("a response time is never negative, whatever the clock and latency", () => {
    const random = generator(11);
    for (let run = 0; run < 500; run++) {
      const openedAt = random.int(0, 1e6);
      const t = responseTimeMs({ openedAt, receivedAt: openedAt + random.int(-5_000, 30_000), oneWayLatencyMs: random.int(0, 1000) });
      expect(t).toBeGreaterThanOrEqual(0);
    }
  });
});

// ---------- properties over generated questions ----------

const TYPES: QuestionType[] = ["single", "true_false", "multi"];
const LEVELS: PointsLevel[] = ["standard", "double", "none"];

function randomQuestion(seed: number): ScoringInput {
  const random = generator(seed);
  const type = random.pick(TYPES);
  const optionCount = type === "true_false" ? 2 : random.int(2, 6);
  const options = Array.from({ length: optionCount }, (_, i) => i);
  const correct =
    type === "multi" ? options.filter(() => random.chance(0.5)) : [random.int(0, optionCount - 1)];
  if (correct.length === 0) correct.push(random.int(0, optionCount - 1));
  const timeLimitMs = random.int(5, 240) * 1000;
  const playerIds = Array.from({ length: random.int(0, 40) }, (_, i) => `p${i}`);
  const answers: ScoringAnswer[] = playerIds
    .filter(() => random.chance(0.8))
    .map((playerId, joinSeq) => {
      const choice =
        type === "multi" ? options.filter(() => random.chance(0.5)) : [random.int(0, optionCount - 1)];
      return {
        playerId,
        choice: choice.length ? choice : [0],
        responseMs: random.int(0, timeLimitMs + 2_000),
        receivedAt: random.int(0, timeLimitMs + 3_000),
        joinSeq,
      };
    });
  return {
    type,
    correct,
    points: random.pick(LEVELS),
    multiplier: random.pick([0, 0.5, 1, 1.5, 2, 5]),
    timeLimitMs,
    fastestFinger: random.chance(0.5),
    streaks: random.chance(0.5),
    multiPenalty: random.chance(0.5),
    streaksBefore: Object.fromEntries(playerIds.map((id) => [id, random.int(0, 12)])),
    playerIds,
    answers,
  };
}

describe("invariants over 2,000 generated questions", () => {
  const cases = Array.from({ length: 2_000 }, (_, seed) => ({ seed, input: randomQuestion(seed) }));
  const base = (input: ScoringInput) => ({ standard: 1000, double: 2000, none: 0 })[input.points] * input.multiplier;

  it("every player gets exactly one result, and nobody else does", () => {
    for (const { seed, input } of cases) {
      expect(Object.keys(scoreQuestion(input)).sort(), `seed ${seed}`).toEqual([...input.playerIds].sort());
    }
  });

  it("points are whole, never negative, add up, and stay within the per-question maximum", () => {
    for (const { seed, input } of cases) {
      for (const [id, r] of Object.entries(scoreQuestion(input))) {
        const where = `seed ${seed}, ${id}`;
        for (const part of [r.points.speed, r.points.first, r.points.streak, r.points.total]) {
          expect(Number.isInteger(part), where).toBe(true);
          expect(part, where).toBeGreaterThanOrEqual(0);
        }
        expect(r.points.total, where).toBe(r.points.speed + r.points.first + r.points.streak);
        expect(r.points.speed, where).toBeLessThanOrEqual(base(input));
        expect(r.points.first, where).toBeLessThanOrEqual(100);
        expect(r.points.streak, where).toBeLessThanOrEqual(250);
        expect(r.streak, where).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("each fastest-finger place goes to at most one player, and only to an exactly-right answer", () => {
    for (const { seed, input } of cases) {
      const results = Object.values(scoreQuestion(input));
      const places = results.map((r) => r.fastestPlace).filter((p) => p !== null);
      expect(new Set(places).size, `seed ${seed}`).toBe(places.length);
      for (const r of results) if (r.fastestPlace !== null) expect(r.outcome, `seed ${seed}`).toBe("correct");
      if (!input.fastestFinger) expect(places, `seed ${seed}`).toEqual([]);
    }
  });

  it("a no-points round (points none or 0×) awards nothing and leaves every streak as it was", () => {
    for (const { seed, input } of cases) {
      if (base(input) !== 0) continue;
      for (const [id, r] of Object.entries(scoreQuestion(input))) {
        expect(r.points.total, `seed ${seed}, ${id}`).toBe(0);
        expect(r.streak, `seed ${seed}, ${id}`).toBe(input.streaksBefore[id]);
      }
    }
  });

  it("in a scored round the streak grows by one on an exactly-right answer and resets to 0 otherwise", () => {
    for (const { seed, input } of cases) {
      if (base(input) === 0) continue;
      for (const [id, r] of Object.entries(scoreQuestion(input))) {
        const expected = r.outcome === "correct" ? input.streaksBefore[id]! + 1 : 0;
        expect(r.streak, `seed ${seed}, ${id}`).toBe(expected);
      }
    }
  });

  it("the outcome matches the answer: no_answer only when nothing was sent, correct only when exactly right", () => {
    for (const { seed, input } of cases) {
      const answered = new Map(input.answers.map((a) => [a.playerId, a]));
      for (const [id, r] of Object.entries(scoreQuestion(input))) {
        const answer = answered.get(id);
        expect(r.outcome === "no_answer", `seed ${seed}, ${id}`).toBe(!answer);
        if (r.outcome === "correct") {
          expect(answer!.responseMs, `seed ${seed}, ${id}`).toBeLessThanOrEqual(input.timeLimitMs);
          expect([...new Set(answer!.choice)].sort(), `seed ${seed}, ${id}`).toEqual([...input.correct].sort());
        }
      }
    }
  });
});

describe("judging invariants", () => {
  it("the share of base points stays in [0, 1], the penalty never helps, and exactly right means full share", () => {
    const random = generator(3);
    for (let run = 0; run < 2_000; run++) {
      const optionCount = random.int(2, 6);
      const options = Array.from({ length: optionCount }, (_, i) => i);
      const correct = options.filter(() => random.chance(0.5));
      if (correct.length === 0) correct.push(0);
      const choice = options.filter(() => random.chance(0.5));
      const plain = judge({ type: "multi", correct, choice, multiPenalty: false });
      const penalised = judge({ type: "multi", correct, choice, multiPenalty: true });
      const where = `correct ${correct} choice ${choice}`;
      for (const j of [plain, penalised]) {
        expect(j.fraction, where).toBeGreaterThanOrEqual(0);
        expect(j.fraction, where).toBeLessThanOrEqual(1);
        if (j.exact) expect(j.fraction, where).toBe(1);
      }
      expect(penalised.fraction, where).toBeLessThanOrEqual(plain.fraction);
    }
  });

  it("single and true/false are all or nothing", () => {
    for (const type of ["single", "true_false"] as const) {
      for (const pick of [0, 1]) {
        expect([0, 1]).toContain(judge({ type, correct: [0], choice: [pick], multiPenalty: false }).fraction);
      }
    }
  });
});
