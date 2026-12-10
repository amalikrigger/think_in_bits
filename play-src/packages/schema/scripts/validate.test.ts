import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkQuizFile } from "./validate";

// `pnpm validate` is the authoring check the bitblitz-quiz skill loops on: a broken formula
// must fail it, named by question and answer, so the typo never reaches the projector.

const quiz = (answer: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    schemaVersion: 1,
    title: "Fractions",
    questions: [
      { type: "true_false", prompt: "$\\frac{1}{2} = 0.5$", correct: true },
      { type: "single", prompt: "Half of $1$?", answers: [{ text: "$1$" }, { text: answer, correct: true }], ...extra },
    ],
  });

describe("pnpm validate", () => {
  it("fails a formula KaTeX can't parse, naming the question and answer", () => {
    const report = checkQuizFile("q.json", quiz("$\\frac{1}{$"));
    expect(report.ok).toBe(false);
    expect(report.lines[0]).toBe("✗ q.json");
    expect(report.lines[1]).toMatch(/^ {2}- Question 2, answer 2: the formula `\\frac\{1\}\{` has a typo \(.+\)$/);
  });

  it("names a broken prompt and explanation too", () => {
    const report = checkQuizFile("q.json", quiz("$2$", { prompt: "What is $\\sqrt{4$?", explanation: "Because $x^$." }));
    expect(report.lines.slice(1)).toEqual([expect.stringMatching(/^ {2}- Question 2: the formula `\\sqrt\{4`/), expect.stringMatching(/^ {2}- Question 2, explanation: the formula `x\^`/)]);
  });

  it("passes valid formulas and money amounts", () => {
    expect(checkQuizFile("q.json", quiz("$\\frac{1}{2}$ costs $3"))).toEqual({ ok: true, lines: ['✓ q.json: "Fractions", 2 questions'] });
  });

  it("passes the public practice sample", () => {
    const sample = readFileSync(resolve(import.meta.dirname, "../../../samples/circles-warm-up.json"), "utf8");
    expect(checkQuizFile("circles", sample).ok).toBe(true);
  });

  it("still reports schema problems first", () => {
    const report = checkQuizFile("q.json", JSON.stringify({ schemaVersion: 1, title: "", questions: [] }));
    expect(report.ok).toBe(false);
  });
});
