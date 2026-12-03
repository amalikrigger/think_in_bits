import type { z } from "zod";
import { Quiz, QuestionCommonFields } from "./quiz";

// Turns Zod issues into sentences a teacher can act on, e.g.
// "Question 3: single choice needs exactly one correct answer".

export type QuizProblem = { where: string; message: string };

export type QuizValidation =
  | { ok: true; quiz: Quiz }
  | { ok: false; problems: QuizProblem[] };

type Issue = z.core.$ZodIssue;

export function validateQuiz(input: unknown): QuizValidation {
  // reportInput puts the offending value on each issue, so a wrong value can be told from a missing one.
  const result = Quiz.safeParse(input, { reportInput: true });
  if (result.success) return { ok: true, quiz: result.data };
  return { ok: false, problems: withSharedQuestionFields(result.error.issues, input).map(describeIssue) };
}

/**
 * A question whose type is missing or unknown matches no branch of the union, so Zod checks
 * nothing else in it. Check the fields all types share as well, and list those problems straight
 * after the type problem, so one upload shows everything that needs fixing.
 */
function withSharedQuestionFields(issues: readonly Issue[], input: unknown): Issue[] {
  const questions = isRecord(input) && Array.isArray(input.questions) ? input.questions : [];
  return issues.flatMap((issue) => {
    const [head, index, field] = issue.path;
    const isTypeFailure = issue.code === "invalid_union" && head === "questions" && typeof index === "number" && field === "type" && issue.path.length === 3;
    if (!isTypeFailure || !isRecord(questions[index])) return [issue];
    const shared = QuestionCommonFields.safeParse(questions[index], { reportInput: true });
    const extra = shared.success ? [] : shared.error.issues.map((i) => ({ ...i, path: ["questions", index, ...i.path] }) as Issue);
    return [issue, ...extra];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateQuizText(text: string): QuizValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, problems: [{ where: "File", message: `this is not valid JSON (${detail})` }] };
  }
  return validateQuiz(parsed);
}

export function formatProblems(problems: QuizProblem[]): string[] {
  return problems.map((p) => `${p.where}: ${p.message}`);
}

function describeIssue(issue: Issue): QuizProblem {
  return { where: describePath(issue.path), message: describeMessage(issue) };
}

const FIELD_NAMES: Record<string, string> = {
  prompt: "prompt",
  answers: "answers",
  text: "answer text",
  correct: "\"correct\"",
  timeLimitSec: "time limit",
  points: "points",
  media: "media",
  src: "image src",
  alt: "image alt text",
  explanation: "explanation",
  type: "type",
  language: "code language",
  source: "code source",
};

const SETTING_NAMES: Record<string, string> = {
  autoplay: "autoplay",
  revealSec: "reveal time",
  leaderboardSec: "leaderboard time",
  timeLimitOverrideSec: "time limit override",
  pointsMultiplier: "points multiplier",
  showAnswersOnDevice: "show answers on devices",
  shuffleQuestions: "shuffle questions",
  shuffleAnswers: "shuffle answers",
  generatedNicknamesOnly: "generated nicknames only",
  profanityFilter: "profanity filter",
  lateJoin: "late join",
  streaks: "streaks",
  fastestFinger: "fastest finger",
  multiPenalty: "multi-select penalty",
  teams: "teams",
  "teams.enabled": "teams on/off",
  "teams.size": "team size",
  "teams.scoring": "team scoring",
  lobbyCapacity: "lobby capacity",
  locked: "locked",
  sound: "sound",
  music: "music",
  leaderboardEvery: "leaderboard every",
  explanationSlide: "explanation slide",
};

// Fields measured in seconds, so their limits read "at least 2 seconds".
const SECONDS = new Set(["timeLimitSec", "revealSec", "leaderboardSec", "timeLimitOverrideSec"]);

function describePath(path: PropertyKey[]): string {
  if (path.length === 0) return "Quiz";
  const [head, index, ...rest] = path;
  if (head === "questions" && typeof index === "number") {
    let where = `Question ${index + 1}`;
    const [field, answerIndex] = rest;
    if (field === "answers" && typeof answerIndex === "number") where += `, answer ${answerIndex + 1}`;
    return where;
  }
  if (head === "settings") return "Settings";
  if (path.length === 1) return "Quiz";
  return `Quiz (${path.join(".")})`;
}

function fieldLabel(path: PropertyKey[]): string {
  if (path.length === 0) return "the file";
  const keys = path.filter((p): p is string => typeof p === "string");
  if (keys[0] === "settings") {
    const setting = keys.slice(1).join(".");
    if (!setting) return "settings";
    return SETTING_NAMES[setting] ?? setting.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  }
  const last = keys.at(-1);
  if (last === undefined) return "value";
  // A question's or media block's own "type" field reads better with its owner named.
  if (last === "type" && keys.at(-2) === "media") return "media type";
  return FIELD_NAMES[last] ?? `"${last}"`;
}

// Zod's built-in English messages; anything else was written in quiz.ts and is shown as is.
const ZOD_DEFAULT_MESSAGE = /^(Invalid|Too (small|big)|Unrecognized)\b/;

function describeMessage(issue: Issue): string {
  const field = fieldLabel(issue.path);
  const custom = !ZOD_DEFAULT_MESSAGE.test(issue.message);
  const missing = !("input" in issue) || issue.input === undefined;
  const key = [...issue.path].reverse().find((p) => typeof p === "string");
  const unit = typeof key === "string" && SECONDS.has(key) ? " seconds" : "";
  switch (issue.code) {
    case "invalid_type":
      if (custom) return issue.message;
      if (missing) return `${field} is missing`;
      if (issue.expected === "int") return `${field} must be a whole number${unit ? " of seconds" : ""}`;
      if (issue.path.length === 0) return `the file should hold a quiz (a JSON object), not ${typeName(issue.input)}`;
      return `${field} should be ${article(issue.expected)}, not ${typeName(issue.input)}`;
    case "invalid_union":
      if ("options" in issue && Array.isArray(issue.options) && issue.options.length > 0) {
        return `${field} must be one of ${listOr(issue.options.map((o) => JSON.stringify(o)))}`;
      }
      return `${field} is not in a recognised shape`;
    case "invalid_value":
      if (issue.values.length === 1) return `${field} must be ${JSON.stringify(issue.values[0])}`;
      return `${field} must be one of ${issue.values.map((v) => JSON.stringify(v)).join(", ")}`;
    case "unrecognized_keys": {
      const keys = issue.keys.map((k) => `"${k}"`).join(", ");
      const inside = issue.path.length > 1 && issue.path[0] === "settings" ? ` in ${field}` : "";
      return `unknown field${issue.keys.length > 1 ? "s" : ""} ${keys}${inside}`;
    }
    case "too_small":
      if (custom) return issue.message;
      if (issue.origin === "string") return Number(issue.minimum) <= 1 ? `${field} is required` : `${field} is too short (min ${issue.minimum} characters)`;
      if (issue.origin === "array") return `${field} needs at least ${issue.minimum}`;
      return `${field} must be ${issue.inclusive === false ? "more than" : "at least"} ${issue.minimum}${unit}`;
    case "too_big":
      if (custom) return issue.message;
      if (issue.origin === "string") return `${field} is too long (max ${issue.maximum} characters)`;
      if (issue.origin === "array") return `${field} can have at most ${issue.maximum}`;
      return `${field} must be ${issue.inclusive === false ? "less than" : "at most"} ${issue.maximum}${unit}`;
    default:
      // Our own refinements carry plain-language messages already.
      return custom ? issue.message : `${field} is not valid`;
  }
}

function listOr(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

function article(expected: string): string {
  const map: Record<string, string> = {
    string: "text",
    number: "a number",
    boolean: "true or false",
    array: "a list",
    object: "an object",
  };
  return map[expected] ?? expected;
}

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "string") return "text";
  if (typeof value === "boolean") return "true/false";
  if (typeof value === "object") return "an object";
  return `a ${typeof value}`;
}
