import { describe, expect, it } from "vitest";
import { LIMITS, Quiz, formatProblems, validateQuiz, validateQuizText, type QuizInput } from "./index";

// Edge cases for PLAN.md "Quiz JSON v1" beyond quiz.test.ts: the limits at and past their
// boundaries, odd text, unknown fields, malformed files, and generated quizzes.

type QuestionInput = QuizInput["questions"][number];

const quizOf = (...questions: unknown[]): unknown => ({ schemaVersion: 1, title: "Edge cases", questions });
const trueFalse = (extra: object = {}) => ({ type: "true_false", prompt: "A tangent meets a circle once.", correct: true, ...extra });
const single = (answers: unknown[], extra: object = {}) => ({ type: "single", prompt: "Pick one", answers, ...extra });
const multi = (answers: unknown[], extra: object = {}) => ({ type: "multi", prompt: "Pick all that apply", answers, ...extra });
const options = (n: number, correct: (i: number) => boolean) => Array.from({ length: n }, (_, i) => ({ text: `Option ${i + 1}`, correct: correct(i) }));

function accepted(input: unknown) {
  const result = validateQuiz(input);
  if (!result.ok) throw new Error(`expected the quiz to be accepted, got: ${formatProblems(result.problems).join("; ")}`);
  return result.quiz;
}

function problemsFor(input: unknown): string[] {
  const result = validateQuiz(input);
  if (result.ok) throw new Error("expected the quiz to be rejected");
  return formatProblems(result.problems);
}

describe("question types at their limits", () => {
  it("multi-select with every answer correct is allowed (ticking all is then exactly right)", () => {
    const quiz = accepted(quizOf(multi(options(6, () => true))));
    expect(quiz.questions[0]).toMatchObject({ type: "multi" });
  });

  it("single choice with every answer correct is refused", () => {
    expect(problemsFor(quizOf(single(options(4, () => true))))).toContain("Question 1: single choice needs exactly one correct answer");
  });

  it("single choice with no correct answer is refused", () => {
    expect(problemsFor(quizOf(single(options(4, () => false))))).toContain("Question 1: single choice needs exactly one correct answer");
  });

  it("an answer marked correct: false counts as not correct", () => {
    accepted(quizOf(single([{ text: "a", correct: true }, { text: "b", correct: false }])));
  });

  it("true/false may be false", () => {
    expect(accepted(quizOf(trueFalse({ correct: false }))).questions[0]).toMatchObject({ correct: false });
  });

  it("true/false does not take an answer list", () => {
    expect(problemsFor(quizOf(trueFalse({ answers: [{ text: "True", correct: true }, { text: "False" }] })))).toContain(
      'Question 1: unknown field "answers"',
    );
  });

  it("single and multi without an answer list are refused", () => {
    expect(problemsFor(quizOf({ type: "single", prompt: "p" }))).toContain("Question 1: answers is missing");
    expect(problemsFor(quizOf({ type: "multi", prompt: "p" }))).toContain("Question 1: answers is missing");
  });

  it("a question type in the wrong case is refused", () => {
    expect(validateQuiz(quizOf({ ...trueFalse(), type: "True_False" })).ok).toBe(false);
  });
});

describe("how many questions and answers", () => {
  it("an empty quiz is refused", () => {
    expect(problemsFor(quizOf())).toContain("Quiz: the quiz needs at least one question");
  });

  it(`accepts exactly ${LIMITS.questionsMax} questions and refuses one more`, () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => trueFalse({ prompt: `Statement ${i + 1}` }));
    expect(accepted(quizOf(...many(LIMITS.questionsMax))).questions).toHaveLength(LIMITS.questionsMax);
    expect(problemsFor(quizOf(...many(LIMITS.questionsMax + 1)))).toContain(`Quiz: a quiz can have at most ${LIMITS.questionsMax} questions`);
  });

  it("multi-select follows the same 2–6 answer limits as single choice", () => {
    accepted(quizOf(multi(options(2, (i) => i === 0))));
    accepted(quizOf(multi(options(6, (i) => i === 0))));
    expect(problemsFor(quizOf(multi(options(1, () => true))))).toContain("Question 1: needs at least 2 answers");
    expect(problemsFor(quizOf(multi(options(7, (i) => i === 0))))).toContain("Question 1: can have at most 6 answers");
  });

  it("an answer list that is empty is refused with the minimum", () => {
    expect(problemsFor(quizOf(single([])))).toContain("Question 1: needs at least 2 answers");
  });

  // BUG: (low; spec silent on duplicates, but this case is unanswerable.) Expected: two answers
  // with the same text, one marked correct and one not, are refused, because the class cannot
  // tell the tiles apart. Actual: accepted. On the projector two tiles both read "(2, 3)"; a
  // student who taps the "wrong" twin scores 0 for the right answer.
  it.skip("two answers with the same text but different correctness are refused", () => {
    expect(validateQuiz(quizOf(single([{ text: "(2, 3)", correct: true }, { text: "(2, 3)" }, { text: "(3, 2)" }]))).ok).toBe(false);
  });
});

describe("text: unicode, emoji, right-to-left, maths", () => {
  it("keeps emoji, accents, Arabic and Hebrew text exactly as written", () => {
    const prompt = "ما هو مركز الدائرة؟ 🎯";
    const answers = [{ text: "(2, −3) ✅", correct: true }, { text: "שלום עולם" }, { text: "Größe ñ é" }, { text: "👍🏽👨‍👩‍👧" }];
    const quiz = accepted({ schemaVersion: 1, title: "Cercles · دوائر · 円", questions: [single(answers, { prompt })] });
    expect(quiz.title).toBe("Cercles · دوائر · 円");
    expect(quiz.questions[0]).toMatchObject({ prompt, answers });
  });

  it("keeps TeX maths and its backslashes intact through a JSON file", () => {
    const text = JSON.stringify(quizOf(single([{ text: "$\\frac{1}{2}$", correct: true }, { text: "$\\sqrt{2}$" }], { prompt: "Evaluate $\\int_0^1 x\\,dx$" })));
    const result = validateQuizText(text);
    expect(result.ok && result.quiz.questions[0]).toMatchObject({
      prompt: "Evaluate $\\int_0^1 x\\,dx$",
      answers: [{ text: "$\\frac{1}{2}$" }, { text: "$\\sqrt{2}$" }],
    });
  });

  it("trims surrounding spaces and newlines from prompts and answers", () => {
    const quiz = accepted(quizOf(single([{ text: "  yes \n", correct: true }, { text: "\tno" }], { prompt: "\n  Really?  " })));
    expect(quiz.questions[0]).toMatchObject({ prompt: "Really?", answers: [{ text: "yes" }, { text: "no" }] });
  });

  it("refuses a prompt or title of only spaces", () => {
    expect(problemsFor(quizOf(trueFalse({ prompt: "   \n\t " })))).toContain("Question 1: the question prompt is required");
    expect(problemsFor({ schemaVersion: 1, title: "   ", questions: [trueFalse()] })).toContain("Quiz: the quiz needs a title");
  });

  // BUG: (low.) Expected: a prompt or answer made only of invisible characters is refused, like
  // the blank text the schema already refuses ("answer text is required"), and like nicknames,
  // which the engine already checks for something visible. Actual: accepted, because trim()
  // does not remove zero-width spaces. The tile or question renders blank on the projector.
  it.skip("refuses a prompt or answer that is only invisible characters", () => {
    expect(validateQuiz(quizOf(trueFalse({ prompt: "​​" }))).ok).toBe(false);
    expect(validateQuiz(quizOf(single([{ text: "​", correct: true }, { text: "b" }])))).toMatchObject({ ok: false });
  });

  it.each([
    ["title", LIMITS.titleMaxChars, (s: string) => ({ schemaVersion: 1, title: s, questions: [trueFalse()] })],
    ["prompt", LIMITS.promptMaxChars, (s: string) => quizOf(trueFalse({ prompt: s }))],
    ["answer", LIMITS.answerMaxChars, (s: string) => quizOf(single([{ text: s, correct: true }, { text: "b" }]))],
    ["explanation", LIMITS.explanationMaxChars, (s: string) => quizOf(trueFalse({ explanation: s }))],
  ] as const)("a very long %s: %s characters is fine, one more is refused", (_field, max, build) => {
    expect(validateQuiz(build("x".repeat(max))).ok).toBe(true);
    expect(validateQuiz(build("x".repeat(max + 1))).ok).toBe(false);
  });

  it("counts emoji as one character each towards the answer limit", () => {
    const answerOf = (n: number) => quizOf(single([{ text: "🙂".repeat(n), correct: true }, { text: "b" }]));
    expect(validateQuiz(answerOf(LIMITS.answerMaxChars)).ok).toBe(true);
    expect(validateQuiz(answerOf(LIMITS.answerMaxChars + 1)).ok).toBe(false);
  });
});

describe("image links", () => {
  const withImage = (src: string) => quizOf(trueFalse({ media: { type: "image", src, alt: "A circle" } }));

  it.each([
    "https://thinkinbits.site/img/circle.png",
    "https://example.com/a/b/c.svg?size=large&v=2#top",
    "https://例え.jp/円.png",
  ])("accepts the https link %s", (src) => {
    expect(validateQuiz(withImage(src)).ok).toBe(true);
  });

  it.each([
    ["plain http", "http://example.com/circle.png"],
    ["protocol-relative", "//example.com/circle.png"],
    ["ftp", "ftp://example.com/circle.png"],
    ["file", "file:///Users/teacher/circle.png"],
    ["https with nothing after it", "https://"],
    ["a link with a space in it", "https://example.com/my circle.png"],
    ["a path that climbs folders", "../secret/circle.png"],
    ["a folder path", "images/circle.png"],
    ["a JavaScript link", "javascript:alert(1)"],
    ["blob link", "blob:https://example.com/1234"],
  ])("refuses %s (%s)", (_label, src) => {
    expect(validateQuiz(withImage(src)).ok).toBe(false);
  });

  it("refuses an image without alt text, or with only spaces as alt text", () => {
    expect(validateQuiz(quizOf(trueFalse({ media: { type: "image", src: "a.png", alt: "  " } }))).ok).toBe(false);
  });

  it("refuses a media type the plan lists only for later (video)", () => {
    expect(validateQuiz(quizOf(trueFalse({ media: { type: "video", src: "https://example.com/a.mp4" } }))).ok).toBe(false);
  });

  it("accepts a code block at its 2,000-character limit and refuses one past it", () => {
    const code = (n: number) => quizOf(trueFalse({ media: { type: "code", language: "python", source: "x".repeat(n) } }));
    expect(validateQuiz(code(2000)).ok).toBe(true);
    expect(validateQuiz(code(2001)).ok).toBe(false);
  });
});

describe("unknown fields are refused everywhere, so typos never pass silently", () => {
  it.each([
    ["the quiz", { ...(quizOf(trueFalse()) as object), autor: "Amali" }, 'Quiz: unknown field "autor"'],
    ["an answer", quizOf(single([{ text: "a", correct: true, why: "x" }, { text: "b" }])), 'Question 1, answer 1: unknown field "why"'],
    ["the media", quizOf(trueFalse({ media: { type: "image", src: "a.png", alt: "a", width: 300 } })), 'Question 1: unknown field "width"'],
    ["the settings", { ...(quizOf(trueFalse()) as object), settings: { autoPlay: true } }, 'Settings (all): unknown field "autoPlay"'],
    ["the team settings", { ...(quizOf(trueFalse()) as object), settings: { teams: { colour: "red" } } }, 'Settings (teams): unknown field "colour"'],
    ["the music slots", { ...(quizOf(trueFalse()) as object), music: { victory: "win.mp3" } }, 'Quiz: unknown field "victory"'],
  ])("in %s", (_where, input, expected) => {
    expect(problemsFor(input)).toContain(expected);
  });

  it("a __proto__ key in the file is reported as unknown and does not change any object's prototype", () => {
    const text = '{"schemaVersion":1,"title":"t","__proto__":{"polluted":true},"questions":[{"type":"true_false","prompt":"p","correct":true}]}';
    expect(validateQuizText(text)).toMatchObject({ ok: false, problems: [{ where: "Quiz", message: 'unknown field "__proto__"' }] });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("settings and defaults at their limits", () => {
  const withSettings = (settings: object) => ({ ...(quizOf(trueFalse()) as object), settings });

  it.each([
    [{ pointsMultiplier: 0 }],
    [{ pointsMultiplier: 5 }],
    [{ pointsMultiplier: 1.5 }],
    [{ lobbyCapacity: 1 }],
    [{ lobbyCapacity: 300 }],
    [{ revealSec: 2, leaderboardSec: 60 }],
    [{ timeLimitOverrideSec: null }],
    [{ timeLimitOverrideSec: 240 }],
    [{ teams: { enabled: true, size: 10, scoring: "sum" } }],
    [{ leaderboardEvery: 50 }],
  ])("accepts %j", (settings) => {
    expect(validateQuiz(withSettings(settings)).ok).toBe(true);
  });

  it.each([
    [{ pointsMultiplier: -1 }],
    [{ pointsMultiplier: 5.01 }],
    [{ lobbyCapacity: 0 }],
    [{ lobbyCapacity: 301 }],
    [{ lobbyCapacity: 30.5 }],
    [{ revealSec: 1 }],
    [{ timeLimitOverrideSec: 4 }],
    [{ teams: { size: 1 } }],
    [{ teams: { size: 11 } }],
    [{ teams: { scoring: "median" } }],
    [{ leaderboardEvery: 0 }],
    [{ autoplay: "yes" }],
  ])("refuses %j", (settings) => {
    const problems = problemsFor(withSettings(settings));
    expect(problems.every((p) => p.startsWith("Settings ("))).toBe(true);
  });

  it("refuses a default time limit or points level outside the allowed ones", () => {
    expect(problemsFor({ ...(quizOf(trueFalse()) as object), defaults: { timeLimitSec: 241, points: "triple" } })).toEqual([
      "Quiz (defaults.timeLimitSec): time limit must be at most 240 seconds",
      'Quiz (defaults.points): points must be one of "standard", "double", "none"',
    ]);
  });

  it("refuses schemaVersion written as text", () => {
    expect(problemsFor({ ...(quizOf(trueFalse()) as object), schemaVersion: "1" })).toContain('Quiz: "schemaVersion" must be 1');
  });
});

describe("malformed files", () => {
  it.each([
    ["an empty file", ""],
    ["a trailing comma", '{"schemaVersion": 1,}'],
    ["single quotes", "{'schemaVersion': 1}"],
    ["a cut-off file", '{"schemaVersion": 1, "title": "Circ'],
    ["a JavaScript comment", '{ // quiz\n "schemaVersion": 1 }'],
  ])("%s is reported as not valid JSON, without throwing", (_label, text) => {
    const result = validateQuizText(text);
    expect(result).toMatchObject({ ok: false, problems: [{ where: "File" }] });
    if (!result.ok) expect(result.problems[0]!.message).toMatch(/^this is not valid JSON/);
  });

  it.each([["null"], ["[]"], ["42"], ['"a quiz"'], ["true"]])("valid JSON that is not a quiz object (%s) is refused at the quiz level", (text) => {
    expect(validateQuizText(text)).toMatchObject({ ok: false, problems: [{ where: "Quiz" }] });
  });

  // BUG: (medium for the upload screen.) Expected (PLAN.md "Validation": "per-question errors in
  // plain language"): a value of the wrong type is described as wrong, not as missing. Actual:
  // every wrong-typed value is reported as "is missing", because describeMessage() checks
  // issue.input, which Zod 4 leaves out of its issues unless asked. A teacher who uploads
  // "timeLimitSec": 7.5 is told "time limit is missing" (and loses the schema's own message
  // "time limit must be a whole number of seconds"); "correct": "true" on a single-choice
  // answer is reported as a true/false problem; a file holding just null says "value is missing".
  it.skip("describes a wrong-typed value as wrong, never as missing", () => {
    const cases: Array<[unknown, string]> = [
      [quizOf(trueFalse({ timeLimitSec: 7.5 })), "Question 1: time limit must be a whole number of seconds"],
      [quizOf(trueFalse({ prompt: 42 })), "Question 1: prompt should be text, not a number"],
      [{ ...(quizOf(trueFalse()) as object), title: 5 }, 'Quiz: "title" should be text, not a number'],
    ];
    for (const [input, expected] of cases) expect(problemsFor(input)).toContain(expected);
    const wrongTypes = [
      quizOf(trueFalse({ timeLimitSec: "20" })),
      quizOf(single("abc" as never)),
      quizOf(single([{ text: "a", correct: "true" }, { text: "b" }])),
      { schemaVersion: 1, title: "t", questions: {} },
      null,
    ];
    for (const input of wrongTypes) {
      const problems = problemsFor(input);
      expect(problems.join("\n")).not.toMatch(/is missing|true\/false needs/);
    }
  });

  // BUG: (low.) Expected: a media block of an unsupported type is reported as a media problem.
  // Actual: "Question 1: type must be one of "single", "multi" or "true_false"" — describeMessage()
  // treats every discriminated-union failure as a question-type failure. The plan lists audio
  // and video as coming later, so an LLM-written quiz may well contain one, and the teacher is
  // then pointed at the wrong field.
  it.skip("names the media type, not the question type, when the media type is unsupported", () => {
    const problems = problemsFor(quizOf(trueFalse({ media: { type: "video", src: "https://example.com/a.mp4" } })));
    expect(problems.join("\n")).not.toContain('type must be one of "single", "multi" or "true_false"');
  });

  it("never throws and always says where and what, whatever is wrong with the quiz", () => {
    const damaged: unknown[] = [];
    const base = (): Record<string, unknown> => ({
      ...(structuredClone(quizOf(single(options(4, (i) => i === 0)), trueFalse(), multi(options(3, () => true)))) as object),
      settings: { teams: { enabled: true } },
      defaults: { timeLimitSec: 20 },
      music: { lobby: "lobby.mp3" },
    });
    const values = [undefined, null, 0, -1, 1.5, "", "x", true, [], {}, [null], { type: "image" }];
    const paths: string[][] = [
      ["schemaVersion"], ["title"], ["questions"], ["settings"], ["defaults"], ["music"],
      ["questions", "0"], ["questions", "0", "type"], ["questions", "0", "answers"], ["questions", "0", "answers", "0"],
      ["questions", "0", "answers", "0", "text"], ["questions", "0", "answers", "0", "correct"], ["questions", "1", "correct"],
      ["questions", "1", "media"], ["questions", "2", "timeLimitSec"], ["questions", "2", "points"], ["settings", "teams"],
    ];
    for (const path of paths) {
      for (const value of values) {
        const quiz = base();
        let target: Record<string, unknown> = quiz;
        for (const key of path.slice(0, -1)) target = target[key] as Record<string, unknown>;
        if (value === undefined) delete target[path.at(-1)!];
        else target[path.at(-1)!] = value;
        damaged.push(quiz);
      }
    }
    for (const quiz of damaged) {
      const result = validateQuiz(quiz);
      if (result.ok) continue; // some replacements are still valid (e.g. no settings at all)
      for (const p of result.problems) {
        expect(p.where.length, JSON.stringify(quiz)).toBeGreaterThan(0);
        expect(p.message.length, JSON.stringify(quiz)).toBeGreaterThan(0);
        expect(`${p.where}: ${p.message}`).not.toMatch(/undefined|\[object|NaN/);
      }
    }
  });
});

// ---------- generated quizzes ----------

function generator(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return { int, chance: (p: number) => next() < p, pick: <T>(xs: readonly T[]) => xs[int(0, xs.length - 1)]! };
}

const TEXTS = ["x", "(2, −3)", "$\\frac{1}{2}$", "مرحبا", "🙂🙃", "Größe", "a".repeat(150)];

function randomValidQuiz(seed: number): QuizInput {
  const r = generator(seed);
  const questions: QuestionInput[] = Array.from({ length: r.int(1, 30) }, () => {
    const extra = {
      ...(r.chance(0.3) ? { timeLimitSec: r.int(5, 240) } : {}),
      ...(r.chance(0.3) ? { points: r.pick(["standard", "double", "none"] as const) } : {}),
      ...(r.chance(0.2) ? { explanation: r.pick(TEXTS) } : {}),
      ...(r.chance(0.2) ? { media: { type: "image" as const, src: r.pick(["a.png", "https://x.org/a.png"]), alt: "alt" } } : {}),
    };
    const prompt = r.pick(TEXTS);
    const kind = r.int(0, 2);
    if (kind === 0) return { type: "true_false", prompt, correct: r.chance(0.5), ...extra };
    const n = r.int(2, 6);
    const right = r.int(0, n - 1);
    const answers = Array.from({ length: n }, (_, i) => ({ text: `${r.pick(TEXTS).slice(0, 140)} ${i}`, correct: kind === 1 ? i === right : i === right || r.chance(0.5) }));
    return { type: kind === 1 ? "single" : "multi", prompt, answers, ...extra };
  });
  return { schemaVersion: 1, title: r.pick(TEXTS).slice(0, 120), questions };
}

describe("invariants over 500 generated quizzes", () => {
  it("every quiz that follows the plan's rules is accepted", () => {
    for (let seed = 0; seed < 500; seed++) {
      const result = validateQuiz(randomValidQuiz(seed));
      expect(result.ok ? [] : formatProblems(result.problems), `seed ${seed}`).toEqual([]);
    }
  });

  it("validating an already-validated quiz changes nothing (defaults fill in once)", () => {
    for (let seed = 0; seed < 500; seed++) {
      const once = Quiz.parse(randomValidQuiz(seed));
      expect(Quiz.parse(structuredClone(once)), `seed ${seed}`).toEqual(once);
    }
  });

  it("breaking exactly one rule in one question is always caught, and pinned to that question", () => {
    const breakers: Array<[string, (q: Record<string, unknown>) => void]> = [
      ["time limit too short", (q) => { q.timeLimitSec = 4; }],
      ["prompt removed", (q) => { delete q.prompt; }],
      ["unknown field", (q) => { q.hint = "x"; }],
      ["unknown type", (q) => { q.type = "essay"; }],
    ];
    for (let seed = 0; seed < 200; seed++) {
      const quiz = randomValidQuiz(seed);
      const index = seed % quiz.questions.length;
      const [label, breakIt] = breakers[seed % breakers.length]!;
      breakIt(quiz.questions[index] as unknown as Record<string, unknown>);
      const problems = problemsFor(quiz);
      expect(problems.some((p) => p.startsWith(`Question ${index + 1}:`) || p.startsWith(`Question ${index + 1},`)), `seed ${seed}: ${label}`).toBe(true);
    }
  });
});
