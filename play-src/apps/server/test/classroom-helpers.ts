import type { HostView, JoinRejection, PlayerView, QuizInput, ServerMessage } from "@bitblitz/schema";
import { createTestHarness, type TestHarness } from "wrangler";
import { hashPassphrase, randomToken } from "../src/auth";
import { BitBlitzClient, isType } from "../../../tools/lib/client";
import { isHostView, isPlayerView, TEST_PASSPHRASE, type Connection, type TestServer } from "./harness";

// Mechanics shared by the classroom edge-case tests. Each scenario keeps its own inputs and
// expectations visible; these only remove the socket plumbing.

/** Like harness.startServer, but also hands back the harness so a test can restart a game's Durable Object. */
export async function startControllableServer(options: { vars?: Record<string, string> } = {}): Promise<TestServer & { harness: TestHarness }> {
  const sessionSecret = randomToken(32);
  const harness = createTestHarness({
    root: new URL("..", import.meta.url).pathname,
    workers: [
      {
        configPath: "./wrangler.toml",
        vars: options.vars,
        secrets: { HOST_PASSPHRASE_HASH: await hashPassphrase(TEST_PASSPHRASE), SESSION_SECRET: sessionSecret },
      },
    ],
  });
  const { url } = await harness.listen();
  const api = url.href.replace(/\/$/, "");
  return { api, client: new BitBlitzClient(api, TEST_PASSPHRASE), sessionSecret, close: () => harness.close(), harness };
}

export const single = (prompt: string, correctIndex = 0) => ({
  type: "single" as const,
  prompt,
  answers: ["A", "B", "C", "D"].map((text, i) => ({ text, ...(i === correctIndex ? { correct: true } : {}) })),
});

export const quiz = (questions: unknown[], settings: Record<string, unknown> = {}, extra: Partial<QuizInput> = {}) => ({
  schemaVersion: 1,
  title: "Classroom edges",
  settings,
  defaults: { timeLimitSec: 20, points: "standard" },
  questions,
  ...extra,
});

export async function openSocket(server: TestServer, code: string): Promise<Connection> {
  const connection = server.client.connect(code);
  await connection.opened();
  return connection;
}

type Welcome = Extract<ServerMessage, { type: "welcome" }>;
export type JoinReply = { admitted: true; welcome: Welcome } | { admitted: false; reason: JoinRejection };

/** Sends a join (or resume) and returns whichever answer comes first: a welcome or a rejection. */
export async function reply(connection: Connection): Promise<JoinReply> {
  const message = await connection.waitFor((m) => m.type === "welcome" || m.type === "join_rejected");
  return message.type === "welcome" ? { admitted: true, welcome: message } : { admitted: false, reason: (message as Extract<ServerMessage, { type: "join_rejected" }>).reason };
}

export async function tryJoin(server: TestServer, code: string, nickname: string) {
  const connection = await openSocket(server, code);
  const answer = reply(connection);
  connection.send({ type: "join", nickname });
  return { connection, reply: await answer };
}

/** A phone reopening the game with the seat token it saved from its welcome. */
export async function resumeWith(server: TestServer, code: string, token: string) {
  const connection = await openSocket(server, code);
  const answer = reply(connection);
  connection.send({ type: "resume", token });
  return { connection, reply: await answer };
}

/** The player view this connection already shows if it matches, otherwise the next one that does. */
export async function playerViewWhere(connection: Connection, match: (view: PlayerView) => boolean, timeoutMs?: number): Promise<PlayerView> {
  const latest = connection.lastView();
  if (latest?.role === "player" && match(latest)) return latest;
  return (await connection.waitFor((m): m is Extract<ServerMessage, { type: "view" }> & { view: PlayerView } => isPlayerView(m) && match(m.view), timeoutMs)).view;
}

/** The host view this connection already shows if it matches, otherwise the next one that does. */
export async function hostViewWhere(connection: Connection, match: (view: HostView) => boolean, timeoutMs?: number): Promise<HostView> {
  const latest = connection.lastView();
  if (latest?.role === "host" && match(latest)) return latest;
  return (await connection.waitFor((m): m is Extract<ServerMessage, { type: "view" }> & { view: HostView } => isHostView(m) && match(m.view), timeoutMs)).view;
}

export async function answer(connection: Connection, questionIndex: number, choice: number[]) {
  const ack = connection.waitFor(isType("answer_ack"));
  connection.send({ type: "answer", questionIndex, choice });
  return ack;
}

export async function gameInfo(server: TestServer, code: string) {
  return (await (await fetch(`${server.api}/api/games/${code}`)).json()) as { exists: boolean; phase?: string; joinable?: boolean };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The class log lines (JSON objects) the server has written since the last clearLogs(). */
export function classLogLines(harness: TestHarness): Record<string, unknown>[] {
  return harness
    .getLogs()
    .map((log) => {
      try {
        return JSON.parse(log.message) as unknown;
      } catch {
        return null;
      }
    })
    .filter((line): line is Record<string, unknown> => typeof line === "object" && line !== null && "event" in line);
}
