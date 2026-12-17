import type { Quiz, QuizProblem } from "@bitblitz/schema";
import type { KatexOptions } from "katex";
import { splitMath } from "./math";

// A typo in a formula shows red KaTeX error text on the projector, in front of the class.
// This finds every $…$ formula the game will render and parses it the way MathText does,
// so the teacher hears about it at upload (and `pnpm validate` at authoring), not in class.
//
// One implementation for both: `packages/schema/scripts/validate.ts` imports this file, so
// the dollar-sign rule (math.ts) and the KaTeX options can never drift from what the
// screens render. KaTeX is passed in, because the upload screen loads it on demand and the
// validate script imports it directly.

/** The options every formula is rendered with. `trust: false` keeps \href, \url and \includegraphics inert; `maxSize` caps \rule and spacing at a sane size. */
export const KATEX_OPTIONS = { trust: false, maxSize: 10, maxExpand: 1000, output: "htmlAndMathml" } as const satisfies KatexOptions;

export type Katex = { renderToString(tex: string, options?: KatexOptions): string };

/** Every formula in the quiz that KaTeX can't parse, named by question and answer. An empty list means every formula renders. */
export function findFormulaProblems(quiz: Quiz, katex: Katex): QuizProblem[] {
  const problems: QuizProblem[] = [];
  quiz.questions.forEach((question, q) => {
    const where = `Question ${q + 1}`;
    check(question.prompt, where);
    if (question.type !== "true_false") question.answers.forEach((answer, a) => check(answer.text, `${where}, answer ${a + 1}`));
    if (question.explanation) check(question.explanation, `${where}, explanation`);
  });
  return problems;

  function check(text: string, where: string) {
    for (const segment of splitMath(text)) {
      if (!segment.math) {
        // A TeX command outside math reaches the screen as source, e.g. "What is \\sin 60^\\circ?"
        // with no dollar signs (class, 14 and 17 Dec 2026: raw TeX on the projector).
        const command = /\\[a-zA-Z]+/.exec(segment.text)?.[0];
        if (command) problems.push({ where, message: `\`${command}\` would show as raw TeX, because it isn't inside a formula: put the math between dollar signs, like \`$\\sin 60^\\circ =$\`` });
        continue;
      }
      const reason = formulaError(segment.text, katex);
      if (reason !== null) problems.push({ where, message: `the formula \`${segment.text}\` has a typo (${reason})` });
    }
  }
}

/** KaTeX's own reason a formula fails to parse, or null when it renders. */
export function formulaError(tex: string, katex: Katex): string | null {
  try {
    katex.renderToString(tex, { ...KATEX_OPTIONS, throwOnError: true });
    return null;
  } catch (error) {
    // ParseError carries the bare reason in rawMessage; its message repeats the formula.
    const raw = (error as { rawMessage?: unknown }).rawMessage;
    const message = typeof raw === "string" ? raw : error instanceof Error ? error.message : String(error);
    return message.replace(/^KaTeX parse error:\s*/, "");
  }
}
