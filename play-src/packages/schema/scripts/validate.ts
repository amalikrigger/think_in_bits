import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import katex from "katex";
// The formula check is shared with the upload screen, so both read $…$ exactly as the game renders it.
import { findFormulaProblems } from "../../../apps/web/src/lib/formula-check";
import { formatProblems, validateQuizText } from "../src/index";

// Usage: pnpm validate <quiz.json> [more.json ...]
// Exits non-zero when any file has problems, so the bitblitz-quiz skill can loop on it.
// A formula KaTeX can't parse counts as a problem here: the upload screen only warns about
// it, but this is the authoring check, and the typo would otherwise reach the projector.

export type FileReport = { ok: boolean; lines: string[] };

export function checkQuizFile(name: string, text: string): FileReport {
  const result = validateQuizText(text);
  if (!result.ok) return { ok: false, lines: [`✗ ${name}`, ...formatProblems(result.problems).map((line) => `  - ${line}`)] };
  const { quiz } = result;
  const formulas = findFormulaProblems(quiz, katex);
  if (formulas.length > 0) return { ok: false, lines: [`✗ ${name}`, ...formatProblems(formulas).map((line) => `  - ${line}`)] };
  return { ok: true, lines: [`✓ ${name}: "${quiz.title}", ${quiz.questions.length} questions`] };
}

function main(files: string[]): number {
  if (files.length === 0) {
    console.error("usage: pnpm validate <quiz.json> [more.json ...]");
    return 2;
  }
  let failed = false;
  for (const file of files) {
    // pnpm runs this script inside packages/schema; INIT_CWD is where the teacher (or the
    // bitblitz-quiz skill) typed the command, so "quizzes-private/x.json" means what it says.
    const report = checkQuizFile(file, readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), file), "utf8"));
    if (!report.ok) failed = true;
    for (const line of report.lines) console.log(line);
  }
  return failed ? 1 : 0;
}

// Run as a script, not when a test imports checkQuizFile.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
