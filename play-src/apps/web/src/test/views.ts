// Realistic server views for screen tests. Each builder returns a complete, valid view of
// one moment in a game; tests override only the fields their scenario is about.
import {
  defaultSettings,
  type HostView,
  type LeaderboardEntry,
  type LobbyPlayer,
  type PlayerResult,
  type PlayerView,
  type PublicQuestion,
} from "@bitblitz/schema";

export const CODE = "482913";

export function aQuestion(overrides: Partial<PublicQuestion> = {}): PublicQuestion {
  return {
    index: 0,
    total: 5,
    type: "single",
    prompt: "What is 2 + 2?",
    media: null,
    answers: [{ text: "4" }, { text: "3" }, { text: "5" }, { text: "22" }],
    timeLimitMs: 20_000,
    points: "standard",
    ...overrides,
  };
}

export function aPlayerView(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    role: "player",
    phase: "lobby",
    playerId: "p1",
    nickname: "Ada",
    team: null,
    score: 0,
    paused: false,
    timer: null,
    question: null,
    answer: null,
    result: null,
    rank: null,
    playerCount: 1,
    showAnswersOnDevice: true,
    reveal: null,
    answered: null,
    ...overrides,
  };
}

/** A student's phone while a question is open. */
export function anOpenQuestion(question: Partial<PublicQuestion> = {}, overrides: Partial<PlayerView> = {}): PlayerView {
  return aPlayerView({
    phase: "question",
    question: aQuestion(question),
    timer: { msRemaining: 20_000, totalMs: 20_000 },
    answered: { count: 0, total: 1 },
    ...overrides,
  });
}

export function aResult(overrides: Partial<PlayerResult> = {}): PlayerResult {
  return {
    outcome: "correct",
    points: { speed: 912, first: 100, streak: 50, total: 1062 },
    fastestPlace: 1,
    streak: 2,
    score: 2062,
    rank: 2,
    behind: { nickname: "Grace", points: 140 },
    ...overrides,
  };
}

export function somePlayers(count: number, make: (i: number) => Partial<LobbyPlayer> = () => ({})): LobbyPlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `Player ${i + 1}`,
    connected: true,
    score: 0,
    team: null,
    ...make(i),
  }));
}

export function anEntry(rank: number, nickname: string, score: number, previousRank: number | null = rank): LeaderboardEntry {
  return { playerId: `id-${nickname}`, nickname, score, rank, previousRank, team: null };
}

export function aHostView(overrides: Partial<HostView> = {}): HostView {
  return {
    role: "host",
    code: CODE,
    phase: "lobby",
    questionIndex: -1,
    title: "1.3 Circles: warm-up",
    questionCount: 5,
    settings: defaultSettings(),
    music: {},
    paused: false,
    players: [],
    timer: null,
    question: null,
    answered: null,
    reveal: null,
    leaderboard: null,
    teams: null,
    podium: null,
    review: null,
    hasMoreQuestions: true,
    ...overrides,
  };
}
