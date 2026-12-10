import { z } from "zod";

// Quiz JSON v1: the single authoring format. Claude generates it from lesson material,
// the host uploads it, and the server is the only place that ever holds the answers.

export const LIMITS = {
  answersMin: 2,
  answersMax: 6,
  timeLimitMinSec: 5,
  timeLimitMaxSec: 240,
  questionsMax: 100,
  promptMaxChars: 500,
  answerMaxChars: 150,
  explanationMaxChars: 600,
  titleMaxChars: 120,
  // A URL or an uploaded file name; a data: URL would be copied into every state update and view.
  mediaSrcMaxChars: 2000,
} as const;

export const POINTS_LEVELS = ["standard", "double", "none"] as const;
export const PointsLevel = z.enum(POINTS_LEVELS);
export type PointsLevel = z.infer<typeof PointsLevel>;

/**
 * True when text would render as something: not only spaces, zero-width or format characters
 * (U+200B, U+2060, U+FEFF...), braille blanks, Hangul fillers or bare combining marks.
 */
export function hasVisibleText(text: string): boolean {
  return text.replace(/[\s\p{Z}\p{Cc}\p{Cf}\p{M}\u2800\u115F\u1160\u3164\uFFA0]/gu, "").length > 0;
}

/** Text that must show something; `message` is the same one a blank value gets. */
const visibleText = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max).refine((s) => s === "" || hasVisibleText(s), message);

/** The form two answers are compared in: case, spacing and invisible characters ignored. */
export function answerTextKey(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\p{Cf}\p{Cc}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en");
}

const timeLimitSec = z
  .number()
  .int("time limit must be a whole number of seconds")
  .min(LIMITS.timeLimitMinSec, `time limit must be at least ${LIMITS.timeLimitMinSec} seconds`)
  .max(LIMITS.timeLimitMaxSec, `time limit must be at most ${LIMITS.timeLimitMaxSec} seconds`);

/**
 * File names the media upload accepts: plain names as teachers have them ("circle 1.png"),
 * used as a storage key and never as a path. Shared with the server's upload route, so a
 * quiz that validates never names an image the upload would refuse.
 */
export const MEDIA_FILE_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} _().-]{0,79}$/u;
// URL schemes are case-insensitive ("HTTPS://..." is a valid link); the scheme is stored in lower
// case so code downstream that tells links from file names by /^https?:\/\// still sees a link.
const HTTPS_LINK = /^https:\/\/\S+$/i;
const isImageSource = (src: string) => HTTPS_LINK.test(src) || MEDIA_FILE_NAME_PATTERN.test(src);
const lowerCaseScheme = (src: string) => (HTTPS_LINK.test(src) ? `https://${src.slice("https://".length)}` : src);

export const ImageMedia = z.strictObject({
  type: z.literal("image"),
  // An https URL, or the file name of an image uploaded alongside the quiz.
  src: z
    .string()
    .trim()
    .min(1, "image src is required")
    .max(LIMITS.mediaSrcMaxChars, `image src must be a URL or file name of at most ${LIMITS.mediaSrcMaxChars} characters`)
    .refine(isImageSource, "image src must be an https:// link or an image file name using only letters, numbers, spaces and _ ( ) . -")
    .overwrite(lowerCaseScheme),
  alt: z.string().trim().min(1, "image alt text is required, so screen readers can describe it").max(200),
});

export const CodeMedia = z.strictObject({
  type: z.literal("code"),
  language: z.string().trim().min(1).max(30),
  source: z.string().min(1, "code source is required").max(2000),
});

export const Media = z.discriminatedUnion("type", [ImageMedia, CodeMedia]);
export type Media = z.infer<typeof Media>;

export const Answer = z.strictObject({
  text: visibleText(LIMITS.answerMaxChars, "answer text is required"),
  correct: z.boolean().optional(),
});
export type Answer = z.infer<typeof Answer>;

const questionCommon = {
  prompt: visibleText(LIMITS.promptMaxChars, "the question prompt is required"),
  media: Media.optional(),
  timeLimitSec: timeLimitSec.optional(),
  points: PointsLevel.optional(),
  explanation: z.string().trim().max(LIMITS.explanationMaxChars).optional(),
};

const answerList = z
  .array(Answer)
  .min(LIMITS.answersMin, `needs at least ${LIMITS.answersMin} answers`)
  .max(LIMITS.answersMax, `can have at most ${LIMITS.answersMax} answers`)
  // Two tiles reading the same on the projector cannot be told apart, and if only one is marked
  // correct a student who taps the other scores 0 for the right answer.
  .superRefine((answers, ctx) => {
    const firstIndex = new Map<string, number>();
    answers.forEach((answer, i) => {
      if (typeof answer?.text !== "string") return;
      const key = answerTextKey(answer.text);
      const first = firstIndex.get(key);
      if (first === undefined) firstIndex.set(key, i);
      else ctx.addIssue({ code: "custom", path: [i, "text"], message: `this answer has the same text as answer ${first + 1}; each answer needs different text` });
    });
  });

const countCorrect = (answers: Answer[]) => answers.filter((a) => a.correct === true).length;

export const SingleQuestion = z
  .strictObject({ type: z.literal("single"), ...questionCommon, answers: answerList })
  .refine((q) => countCorrect(q.answers) === 1, {
    message: "single choice needs exactly one correct answer",
    path: ["answers"],
  });

export const MultiQuestion = z
  .strictObject({ type: z.literal("multi"), ...questionCommon, answers: answerList })
  .refine((q) => countCorrect(q.answers) >= 1, {
    message: "multi-select needs at least one correct answer",
    path: ["answers"],
  });

export const TrueFalseQuestion = z.strictObject({
  type: z.literal("true_false"),
  ...questionCommon,
  correct: z.boolean({ error: "true/false needs \"correct\": true or false" }),
});

export const Question = z.discriminatedUnion("type", [SingleQuestion, MultiQuestion, TrueFalseQuestion]);

/**
 * The fields every question type shares, checked on their own when the type itself is missing or
 * unknown, so the teacher sees every problem in one upload instead of one layer at a time.
 */
export const QuestionCommonFields = z.looseObject({ ...questionCommon, answers: answerList.optional() });
export type Question = z.infer<typeof Question>;
export type QuestionType = Question["type"];

export const TeamScoring = z.enum(["average", "sum"]);

export const QuizSettings = z.strictObject({
  // After the reveal and leaderboard, advance on a timer instead of waiting for Next.
  // On by default since the first real class (9 Dec 2026): the teacher expected it to move on.
  autoplay: z.boolean().default(true),
  // 12 s since 10 Dec 2026: at 6 s the explanation vanished while the teacher was mid-sentence.
  revealSec: z.number().int().min(2).max(60).default(12),
  leaderboardSec: z.number().int().min(2).max(60).default(6),
  // When set, replaces every question's own time limit.
  timeLimitOverrideSec: timeLimitSec.nullable().default(null),
  // Scales base points only; bonuses stay fixed so the per-question maximum stays predictable.
  pointsMultiplier: z.number().min(0).max(5).default(1),
  // Off shows only the coloured shapes on student devices; the projector shows the text.
  showAnswersOnDevice: z.boolean().default(true),
  shuffleQuestions: z.boolean().default(false),
  shuffleAnswers: z.boolean().default(false),
  generatedNicknamesOnly: z.boolean().default(false),
  profanityFilter: z.boolean().default(true),
  lateJoin: z.boolean().default(true),
  streaks: z.boolean().default(true),
  fastestFinger: z.boolean().default(true),
  // On by default (Amali's choice, 3 Dec 2026): each wrong multi-select pick cancels a right one,
  // never below 0, so ticking every box no longer scores full marks.
  multiPenalty: z.boolean().default(true),
  teams: z
    .strictObject({
      enabled: z.boolean().default(false),
      size: z.number().int().min(2).max(10).default(4),
      scoring: TeamScoring.default("average"),
    })
    .prefault({}),
  lobbyCapacity: z.number().int().min(1).max(300).default(100),
  locked: z.boolean().default(false),
  sound: z.boolean().default(true),
  music: z.boolean().default(true),
  leaderboardEvery: z.number().int().min(1).max(50).default(1),
  explanationSlide: z.boolean().default(true),
});
export type QuizSettings = z.infer<typeof QuizSettings>;
export type QuizSettingsInput = z.input<typeof QuizSettings>;

// Music is a slot list for now: Amali supplies the files later.
const musicFile = z.string().trim().min(1).max(200);
export const QuizMusic = z.strictObject({
  lobby: musicFile.optional(),
  question: musicFile.optional(),
  podium: musicFile.optional(),
});

export type QuizMusic = z.infer<typeof QuizMusic>;

export const QuizDefaults = z.strictObject({
  timeLimitSec: timeLimitSec.default(20),
  points: PointsLevel.default("standard"),
});

export const Quiz = z.strictObject({
  schemaVersion: z.literal(1, { error: "schemaVersion must be 1" }),
  title: visibleText(LIMITS.titleMaxChars, "the quiz needs a title"),
  description: z.string().trim().max(500).optional(),
  settings: QuizSettings.prefault({}),
  music: QuizMusic.optional(),
  defaults: QuizDefaults.prefault({}),
  questions: z
    .array(Question)
    .min(1, "the quiz needs at least one question")
    .max(LIMITS.questionsMax, `a quiz can have at most ${LIMITS.questionsMax} questions`),
});
export type Quiz = z.infer<typeof Quiz>;
export type QuizInput = z.input<typeof Quiz>;

export const defaultSettings = (): QuizSettings => QuizSettings.parse({});
