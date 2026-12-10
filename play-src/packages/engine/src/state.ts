import type {
  HostCommand,
  Media,
  Phase,
  PointsLevel,
  QuestionType,
  Quiz,
  QuizSettings,
  ServerMessage,
} from "@bitblitz/schema";
import type { QuestionScore } from "./scoring";

// The whole game is one JSON-serialisable value, so the Durable Object can persist it
// after every step and resume after eviction or a deploy.

export const COUNTDOWN_MS = 3000;
export const RTT_SAMPLES_KEPT = 5;
export const TEAM_NAMES = ["Cyan", "Coral", "Teal", "Violet", "Amber", "Pink", "Indigo", "Lime", "Rose", "Sky"];

/** How long a dropped player still holds a question open, waiting for them to reconnect. */
export const DROP_GRACE_MS = 5000;

/**
 * How long after a countdown starts a connected player has to show signs of life (the server
 * pings every phone then) before they stop holding the next question open. A phone asleep in a
 * pocket keeps its socket but never answers the ping. Not longer than COUNTDOWN_MS, so in
 * practice the check is settled by the time the question opens.
 */
export const LIVENESS_GRACE_MS = 5000;

export type PlayerState = {
  id: string;
  nickname: string;
  /** Secret issued on join; presenting it again resumes this player (reconnect). */
  token: string;
  joinSeq: number;
  connected: boolean;
  score: number;
  /** Run of exactly-right answers. */
  streak: number;
  /** Sum of fair response times (time limit for a missed question); breaks score ties. */
  totalResponseMs: number;
  correctCount: number;
  rttSamplesMs: number[];
  /**
   * When this player's socket last dropped, while they stay offline. For a short grace after a
   * drop they still hold the question open, so a class-wide Wi-Fi blip or a server restart does
   * not end the question for everyone still thinking. Absent in games saved before it existed.
   */
  droppedAt?: number | null;
  /**
   * The last time any event came from this player: join, resume, answer or a pong. A connected
   * player not seen since the latest countdown started stops holding the question open once
   * LIVENESS_GRACE_MS has passed. Running out of time never counts against anyone: a slow,
   * careful student's phone still answers pings. Absent (treated as "seen") in older saved games.
   */
  lastSeenAt?: number | null;
  team: string | null;
  rank: number | null;
  previousRank: number | null;
};

/** A question as it will be played: shuffles applied, defaults resolved, answers included. */
export type PlannedQuestion = {
  sourceIndex: number;
  type: QuestionType;
  prompt: string;
  media: Media | null;
  answers: string[];
  correct: number[];
  timeLimitMs: number;
  points: PointsLevel;
  explanation: string | null;
};

export type SubmittedAnswer = {
  choice: number[];
  receivedAt: number;
  responseMs: number;
};

export type OpenQuestion = {
  index: number;
  /** Shifted forward by any pause, so response times exclude paused time. */
  openedAt: number;
  answers: Record<string, SubmittedAnswer>;
  /**
   * Each player's one-way latency allowance, fixed when the question opened. A pong held back
   * until mid-question must not buy extra time. Absent in games saved before it existed.
   */
  latencyMs?: Record<string, number>;
  /**
   * When the liveness grace ends, if that is after the question opened; cleared once the room
   * has woken for it. Null when the grace was already over at open (the usual case).
   */
  livenessAt?: number | null;
};

export type QuestionRecord = {
  index: number;
  skipped: boolean;
  /** How many players picked each answer slot. */
  counts: number[];
  results: Record<string, QuestionScore>;
};

export type GameState = {
  code: string;
  seed: number;
  quiz: Quiz;
  settings: QuizSettings;
  phase: Phase;
  /** Built when the game starts, because shuffle settings can change in the lobby. */
  plan: PlannedQuestion[];
  /** Index into plan of the current (or last) question; -1 before the first. */
  questionIndex: number;
  players: Record<string, PlayerState>;
  nextJoinSeq: number;
  bannedTokens: string[];
  /** Absolute time the current phase's timer fires; null when waiting on the teacher. */
  timer: { at: number; totalMs: number } | null;
  paused: { at: number; remainingMs: number | null } | null;
  open: OpenQuestion | null;
  records: QuestionRecord[];
  /** When the latest countdown started; liveness is judged from it. Absent in older saved games. */
  countdownAt?: number | null;
  /**
   * False while no teacher screen is connected. Undefined means connected: after a restart the
   * engine cannot know, and only an explicit host_disconnected should hold anything.
   */
  hostConnected?: boolean;
  /**
   * A reveal or leaderboard autoplay timer held while the teacher screen is away, so a closed
   * laptop lid cannot run the game to the podium unseen. Resumes with this time on host_connected.
   */
  heldTimer?: { remainingMs: number; totalMs: number } | null;
};

export type EngineEvent =
  | { type: "join"; connectionId: string; nickname: string; token: string }
  | { type: "resume"; connectionId: string; token: string }
  | { type: "disconnect"; playerId: string }
  | { type: "answer"; playerId: string; questionIndex: number; choice: number[] }
  | { type: "latency"; playerId: string; rttMs: number }
  | { type: "host_connected" }
  /** The last teacher screen's socket closed. */
  | { type: "host_disconnected" }
  | { type: "host_command"; command: HostCommand }
  | { type: "tick" };

export type Recipient =
  | { kind: "host" }
  | { kind: "player"; playerId: string }
  | { kind: "connection"; connectionId: string };

export type OutgoingMessage = { to: Recipient; message: ServerMessage };

export type StepResult = { state: GameState; messages: OutgoingMessage[] };
