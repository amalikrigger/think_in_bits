import { readFileSync } from "node:fs";
import type { HostView, PlayerView, PublicQuestion } from "@bitblitz/schema";
import { API, BitBlitzClient, Connection, DEV_PASSPHRASE, isType } from "./lib/client";

// Mock class: a whole autoplay game played by bots that behave like a real class, with every
// result checked, not just "nobody dropped". Students come in five kinds:
//   ace (always right), guesser (random), wrong (always wrong), quiet (skips some questions),
//   dropper (loses Wi-Fi once mid-game and comes back with its saved token).
// Some answers land after the deadline on purpose.
// Checks, per player and question: the outcome matches what the bot sent against the host's
// revealed key; the host's key matches the quiz file; wrong, silent and late answers score 0;
// correct answers on scored questions score more than 0; the running score is the sum of the
// points; at the podium every phone's score equals the projector's; ranks follow scores.
// Usage: tsx mock-class.ts [--bots=30] [--quiz=../samples/x.json] [--shuffle] [--api=URL]
// Exits 0 on PASS. Prints one JSON report line per game (for the evidence log).

const args = Object.fromEntries(process.argv.slice(2).map((a) => (a.replace(/^--/, "").split("=") as [string, string?])).map(([k, v]) => [k, v ?? "true"]));
const BOTS = Number(args.bots ?? 30);
const api = args.api ?? API;
const quizPath = new URL(args.quiz ?? "../samples/quadratics-practice.json", import.meta.url);
const shuffle = args.shuffle === "true";
const P95_LIMIT_MS = Number(args.p95 ?? 300);
const KINDS = ["ace", "guesser", "wrong", "quiet", "dropper"] as const;
type Kind = (typeof KINDS)[number];

type QuizFileQuestion = { prompt: string; type: string; answers?: { text: string; correct?: boolean }[]; correct?: boolean; points?: string };

type Bot = {
  nickname: string;
  kind: Kind;
  connection: Connection;
  token: string;
  sent: Map<number, { choice: number[]; late: boolean; rejected: string | null }>;
  results: Map<number, { outcome: string; points: number; score: number }>;
  lastScore: number;
  dropped: boolean;
};

const problems: string[] = [];
let resultsChecked = 0;
const problem = (text: string) => {
  if (problems.length < 50) problems.push(text);
};

async function main() {
  const quizText = readFileSync(quizPath, "utf8");
  const quiz = JSON.parse(quizText);
  const fileQuestions: QuizFileQuestion[] = quiz.questions;
  // --tamper corrupts the checker's copy of one answer key (never what the server gets), to prove
  // the checks can fail: a tampered run must report problems.
  const checkerQuestions: QuizFileQuestion[] = structuredClone(quiz.questions);
  if (args.tamper === "true") {
    const victim = checkerQuestions.find((q) => q.answers && q.type === "single");
    if (victim?.answers) for (const a of victim.answers) a.correct = !a.correct;
  }
  quiz.settings = {
    ...quiz.settings,
    autoplay: true,
    revealSec: 2,
    leaderboardSec: 2,
    timeLimitOverrideSec: 8,
    lobbyCapacity: 300,
    showAnswersOnDevice: true,
    shuffleQuestions: shuffle,
    shuffleAnswers: shuffle,
  };
  // Local images are not uploaded here; the game shows alt text, which doesn't affect scoring.
  const client = new BitBlitzClient(api, process.env.BITBLITZ_PASSPHRASE ?? DEV_PASSPHRASE);
  const { code, hostKey } = await client.createGame(await client.hostToken(), quiz);
  const host = new Connection(code, api);
  await host.opened();
  host.send({ type: "host_auth", key: hostKey });
  await host.waitFor(isType("host_welcome"));

  // The host's reveal per question index is the trusted key; it's checked against the file.
  const keyByIndex = new Map<number, { correct: number[]; question: PublicQuestion }>();
  host.onMessage((m) => {
    if (m.type !== "view" || m.view.role !== "host") return;
    const view = m.view;
    if (view.phase === "reveal" && view.reveal && view.question && !keyByIndex.has(view.question.index)) {
      keyByIndex.set(view.question.index, { correct: [...view.reveal.correct].sort(), question: view.question });
      checkKeyAgainstFile(view.question, view.reveal.correct, checkerQuestions);
    }
  });

  const ackLatencies: number[] = [];
  const unexpectedCloses: string[] = [];
  let finished = false;

  const bots: Bot[] = await Promise.all(
    Array.from({ length: BOTS }, async (_, i) => {
      const nickname = `Kid ${String(i + 1).padStart(3, "0")}`;
      const connection = new Connection(code, api);
      await connection.opened();
      connection.send({ type: "join", nickname });
      const welcome = await connection.waitFor(isType("welcome"), 15_000);
      return { nickname, kind: KINDS[i % KINDS.length]!, connection, token: welcome.token, sent: new Map(), results: new Map(), lastScore: 0, dropped: false };
    }),
  );

  const dropAt = Math.max(1, Math.floor(fileQuestions.length / 2));
  const attach = (bot: Bot, connection: Connection) => {
    connection.onClose((closeCode) => {
      if (!finished && connection === bot.connection) unexpectedCloses.push(`${bot.nickname} (closed ${closeCode})`);
    });
    connection.onMessage((m) => {
      if (m.type !== "view" || m.view.role !== "player") return;
      onPlayerView(bot, m.view);
    });
  };

  const onPlayerView = (bot: Bot, view: PlayerView) => {
    if (view.phase === "question" && view.question && !bot.sent.has(view.question.index)) {
      const question = view.question;
      if (bot.kind === "dropper" && !bot.dropped && question.index >= dropAt) {
        bot.dropped = true;
        void dropAndResume(bot);
        return;
      }
      if (bot.kind === "quiet" && question.index % 2 === 1) {
        bot.sent.set(question.index, { choice: [], late: false, rejected: null });
        return;
      }
      const choice = pickChoice(bot.kind, question, checkerQuestions);
      const late = Math.random() < 0.05;
      const delay = late ? question.timeLimitMs + 800 : 200 + Math.random() * Math.min(4000, question.timeLimitMs * 0.6);
      const record = { choice, late, rejected: null as string | null };
      bot.sent.set(question.index, record);
      setTimeout(async () => {
        const connection = bot.connection;
        if (connection.closed) return;
        const sentAt = performance.now();
        connection.send({ type: "answer", questionIndex: question.index, choice });
        try {
          const ack = await connection.waitFor((m) => m.type === "answer_ack" && m.questionIndex === question.index, 15_000);
          if (ack.type === "answer_ack" && !ack.accepted) record.rejected = ack.reason;
          else ackLatencies.push(performance.now() - sentAt);
        } catch {
          if (!late) unexpectedCloses.push(`${bot.nickname} (no ack for Q${question.index + 1})`);
        }
      }, delay);
    }
    // Results arrive with the reveal and leaderboard views, for the question just played.
    if ((view.phase === "reveal" || view.phase === "leaderboard") && view.result) {
      const index = view.question?.index ?? [...bot.sent.keys()].at(-1);
      if (index !== undefined && !bot.results.has(index)) {
        bot.results.set(index, { outcome: view.result.outcome, points: view.result.points.total, score: view.result.score });
      }
    }
    bot.lastScore = view.score;
  };

  const dropAndResume = async (bot: Bot) => {
    const old = bot.connection;
    bot.connection = new Connection(code, api); // set first so the old socket's close isn't counted as unexpected
    old.close();
    await new Promise((r) => setTimeout(r, 2000));
    try {
      await bot.connection.opened();
      attach(bot, bot.connection);
      bot.connection.send({ type: "resume", token: bot.token });
      await bot.connection.waitFor((m) => m.type === "view", 10_000);
    } catch (error) {
      unexpectedCloses.push(`${bot.nickname} (resume failed: ${(error as Error).message})`);
    }
  };

  for (const bot of bots) attach(bot, bot.connection);

  const started = performance.now();
  host.command({ kind: "start" });
  const podiumView = (await host.waitForPhase("podium", fileQuestions.length * 30_000)) as HostView;
  await new Promise((r) => setTimeout(r, 500)); // let the last player views land
  finished = true;
  const seconds = (performance.now() - started) / 1000;

  // ---- checks ----
  for (const bot of bots) {
    let running = 0;
    const indices = [...keyByIndex.keys()].sort((a, b) => a - b);
    for (const index of indices) {
      const key = keyByIndex.get(index)!;
      const sent = bot.sent.get(index);
      const result = bot.results.get(index);
      if (!result) {
        if (!(bot.kind === "dropper" && index >= dropAt && index <= dropAt + 1)) problem(`${bot.nickname} Q${index + 1}: no result seen`);
        continue;
      }
      resultsChecked++;
      const expected = expectedOutcome(sent, key.correct);
      if (expected && !expected.includes(result.outcome)) problem(`${bot.nickname} Q${index + 1}: outcome ${result.outcome}, expected ${expected.join("/")} (sent ${JSON.stringify(sent)}, key ${key.correct})`);
      if (["wrong", "no_answer"].includes(result.outcome) && result.points !== 0) problem(`${bot.nickname} Q${index + 1}: ${result.outcome} scored ${result.points}`);
      if (result.points < 0 || !Number.isFinite(result.points)) problem(`${bot.nickname} Q${index + 1}: bad points ${result.points}`);
      const level = key.question.points;
      if (result.outcome === "correct" && level !== "none" && result.points <= 0) problem(`${bot.nickname} Q${index + 1}: correct on a ${level} question scored ${result.points}`);
      if (level === "none" && result.points !== 0) problem(`${bot.nickname} Q${index + 1}: no-points question scored ${result.points}`);
      running += result.points;
      if (result.score !== running && !(bot.kind === "dropper")) problem(`${bot.nickname} Q${index + 1}: score ${result.score}, sum of points ${running}`);
    }
    const onProjector = podiumView.players.find((p) => p.nickname === bot.nickname);
    if (!onProjector) problem(`${bot.nickname}: missing at podium`);
    else if (onProjector.score !== bot.lastScore) problem(`${bot.nickname}: phone says ${bot.lastScore}, projector says ${onProjector.score}`);
  }
  const board = podiumView.podium ?? [];
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.score > board[i - 1]!.score) problem(`podium out of order at ${i}`);
    if (board[i]!.rank < board[i - 1]!.rank) problem(`podium ranks decrease at ${i}`);
  }
  const ties = board.filter((e, i) => i > 0 && e.score === board[i - 1]!.score && e.rank !== board[i - 1]!.rank).length;

  const offline = podiumView.players.filter((p) => !p.connected).map((p) => p.nickname);
  const sorted = [...ackLatencies].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? NaN;
  const lateRejected = bots.flatMap((b) => [...b.sent.values()]).filter((s) => s.late && s.rejected === "too_late").length;
  const lateTotal = bots.flatMap((b) => [...b.sent.values()]).filter((s) => s.late).length;
  const report = {
    quiz: quizPath.pathname.split("/").pop(),
    api,
    bots: BOTS,
    shuffle,
    questions: keyByIndex.size,
    gameSeconds: Math.round(seconds),
    playersAtPodium: podiumView.players.length,
    offlineAtPodium: offline,
    unexpectedCloses,
    acks: ackLatencies.length,
    ackMs: { p50: r1(pct(50)), p95: r1(pct(95)), max: r1(sorted.at(-1) ?? NaN) },
    lateAnswers: `${lateRejected}/${lateTotal} refused as too_late`,
    resultsChecked,
    tiesWithDifferentRanks: ties,
    problems,
  };
  const pass = podiumView.players.length === BOTS && offline.length === 0 && unexpectedCloses.length === 0 && problems.length === 0 && resultsChecked > 0 && pct(95) < P95_LIMIT_MS;
  console.log(JSON.stringify({ pass, ...report }));
  host.close();
  for (const bot of bots) bot.connection.close();
  process.exit(pass ? 0 : 1);
}

function pickChoice(kind: Kind, question: PublicQuestion, file: QuizFileQuestion[]): number[] {
  const n = question.answers.length;
  const correct = correctFromFile(question, file);
  const all = [...Array(n).keys()];
  const wrong = all.filter((i) => !correct.includes(i));
  if (kind === "ace" || kind === "dropper") return correct.length ? correct : [0];
  if (kind === "wrong") return wrong.length ? [wrong[0]!] : [0];
  if (question.type === "multi") {
    const subset = all.filter(() => Math.random() < 0.5);
    return subset.length ? subset : [Math.floor(Math.random() * n)];
  }
  return [Math.floor(Math.random() * n)];
}

/** Maps the on-device answers back to the quiz file by text, so shuffles are handled. */
function correctFromFile(question: PublicQuestion, file: QuizFileQuestion[]): number[] {
  const source = file.find((q) => q.prompt === question.prompt);
  if (!source) return [];
  // True/false questions keep their key as `correct: true|false`; the devices show "True" and "False".
  const answers = source.answers ?? [
    { text: "True", correct: source.correct === true },
    { text: "False", correct: source.correct === false },
  ];
  return question.answers.flatMap((a, i) => (answers.find((s) => s.text === a.text)?.correct ? [i] : []));
}

function checkKeyAgainstFile(question: PublicQuestion, revealed: number[], file: QuizFileQuestion[]) {
  const fromFile = correctFromFile(question, file).sort().join(",");
  const fromHost = [...revealed].sort().join(",");
  if (fromFile !== fromHost) problem(`Q${question.index + 1}: projector reveals [${fromHost}], quiz file says [${fromFile}]`);
}

function expectedOutcome(sent: { choice: number[]; late: boolean; rejected: string | null } | undefined, correct: number[]): string[] | null {
  if (!sent || sent.choice.length === 0) return ["no_answer"];
  if (sent.rejected === "too_late") return ["no_answer"];
  if (sent.late) return null; // may land just inside or outside the deadline
  const chosen = [...sent.choice].sort().join(",");
  if (chosen === [...correct].sort().join(",")) return ["correct"];
  if (!sent.choice.some((c) => correct.includes(c))) return ["wrong"];
  return ["partial", "wrong"];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

main().catch((error) => {
  console.error(JSON.stringify({ pass: false, crash: String(error?.stack ?? error), problems }));
  process.exit(1);
});
