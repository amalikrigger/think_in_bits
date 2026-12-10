import { DurableObject } from "cloudflare:workers";
import {
  answerProgress,
  createGame,
  newPlayerJoinRejection,
  nextDeadline,
  resultsCsv,
  step,
  type EngineEvent,
  type GameState,
  type OutgoingMessage,
} from "@bitblitz/engine";
import { ClientMessage, type Quiz, type ServerMessage } from "@bitblitz/schema";
import { constantTimeEqualText, randomToken, sha256 } from "./auth";
import { classLog, type QuestionCloseReason } from "./class-log";
import type { Env } from "./env";
import { indexWith, MEDIA_INDEX_KEY, MEDIA_PREFIX, mediaNames } from "./media-index";
import { needsSave } from "./persistence";
import { spendMessage, type MessageBudget } from "./rate-limit";

// The shell around the pure engine, one instance per game. It owns everything the engine
// must not: sockets, the clock, persistence, alarms, random tokens and latency pings.

/** Games and their nicknames are deleted after this long without activity. */
export const IDLE_EXPIRY_MS = 6 * 60 * 60 * 1000;
export const MEDIA_MAX_BYTES = 1024 * 1024;
const MEDIA_MAX_FILES = 40;
const MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"]);
/** The largest legitimate client message (a settings patch) is a few hundred bytes. */
const MESSAGE_MAX_BYTES = 8 * 1024;
/** Sockets allowed above the lobby capacity (hosts, spare tabs, reconnects in flight). */
const SOCKET_HEADROOM = 50;
/** A socket that has not joined after this long may be closed to make room when the game is full. */
const PENDING_IDLE_MS = 30_000;

/** WebSocket close codes. The web app treats 4000–4004 as final and does not reconnect after them. */
const CLOSE = { expired: 4000, authFailed: 4001, kicked: 4003, replaced: 4004, flooding: 4008, tooBig: 1009 } as const;

/** Events caused by a person's message. Only these count as activity for the 6 h idle expiry. */
const ACTIVITY_EVENTS = new Set<EngineEvent["type"]>(["join", "resume", "answer", "latency", "host_connected", "host_command"]);

type Attachment =
  | { role: "pending"; connectionId: string; since?: number }
  | { role: "host"; connectionId: string }
  | { role: "player"; connectionId: string; playerId: string };

type Stored = { state: GameState; hostKeyHash: string; expiresAt: number };

export type InitResult = { ok: true; hostKey: string } | { ok: false; reason: "in_use" };
export type GameInfo =
  | { exists: false }
  | { exists: true; title: string; phase: GameState["phase"]; joinable: boolean; locked: boolean; generatedNicknames: boolean };

export class GameRoom extends DurableObject<Env> {
  private stored: Stored | null = null;
  /** Ping id → send time, per connection. In memory only: losing it just skips a sample. */
  private pings = new Map<string, Map<number, number>>();
  /** Starts at a random offset so a pong from before a hibernation cannot match a fresh ping. */
  private pingSeq = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000_000;
  /** Per-connection message budget. In memory only: waking from hibernation simply refills it. */
  private budgets = new Map<string, MessageBudget>();
  /**
   * What storage holds, so a message that changes nothing costs no write. In memory only:
   * after waking it is unknown, and the first change writes again.
   */
  private saved: { json: string; expiresAt: number; alarm: number | null } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.stored = (await ctx.storage.get<Stored>("game")) ?? null;
      await this.reconcileConnections();
    });
  }

  // ---------- RPC from the Worker ----------

  async init(quiz: Quiz, code: string): Promise<InitResult> {
    // The slow work comes first so that the in-use check and the claim below run with no await
    // between them: two create requests that drew the same code cannot both claim it.
    const hostKey = randomToken();
    const hostKeyHash = await sha256(hostKey);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const now = Date.now();
    if (this.stored && this.stored.expiresAt > now) return { ok: false, reason: "in_use" };
    for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE.expired, "game expired");
    this.pings.clear();
    this.budgets.clear();
    this.stored = { state: createGame(quiz, { code, seed }), hostKeyHash, expiresAt: now + this.idleExpiryMs() };
    await this.ctx.storage.deleteAll();
    this.saved = null;
    await this.persist();
    classLog({ event: "game_created", game: code, questions: quiz.questions.length });
    return { ok: true, hostKey };
  }

  async info(): Promise<GameInfo> {
    const game = this.live();
    if (!game) return { exists: false };
    const { state } = game;
    // The engine's own join check, so this page never promises a seat the join would refuse.
    const joinable = newPlayerJoinRejection(state) === null;
    return {
      exists: true,
      title: state.quiz.title,
      phase: state.phase,
      joinable,
      locked: state.settings.locked,
      generatedNicknames: state.settings.generatedNicknamesOnly,
    };
  }

  async isHostKey(hostKey: string): Promise<boolean> {
    const game = this.live();
    return game !== null && constantTimeEqualText(await sha256(hostKey), game.hostKeyHash);
  }

  async putMedia(name: string, contentType: string, bytes: ArrayBuffer): Promise<"ok" | "too_large" | "bad_type" | "too_many"> {
    if (!MEDIA_TYPES.has(contentType)) return "bad_type";
    if (bytes.byteLength > MEDIA_MAX_BYTES) return "too_large";
    const index = indexWith(await mediaNames(this.ctx.storage), name, MEDIA_MAX_FILES);
    if (!index) return "too_many";
    // One write for both, so the index never names a file that was not stored, or misses one that was.
    await this.ctx.storage.put({ [`${MEDIA_PREFIX}${name}`]: { contentType, bytes }, [MEDIA_INDEX_KEY]: index });
    return "ok";
  }

  async getMedia(name: string): Promise<{ contentType: string; bytes: ArrayBuffer } | null> {
    if (!this.live()) return null;
    return (await this.ctx.storage.get<{ contentType: string; bytes: ArrayBuffer }>(`${MEDIA_PREFIX}${name}`)) ?? null;
  }

  async resultsCsv(): Promise<string | null> {
    const game = this.live();
    return game ? resultsCsv(game.state) : null;
  }

  // ---------- WebSockets (hibernation API) ----------

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected a WebSocket", { status: 426 });
    const game = this.live();
    if (!game) return new Response("game not found", { status: 404 });
    // Each socket can cost the room work and storage: a script must not open thousands. When the
    // game is full, sockets that connected but never joined make way first.
    const limit = game.state.settings.lobbyCapacity + SOCKET_HEADROOM;
    let open = this.ctx.getWebSockets().length;
    // Sockets being closed may stay listed until their close completes: count them as gone.
    if (open >= limit) open -= this.closeIdlePending(Date.now());
    if (open >= limit) {
      classLog({ event: "room_full", game: game.state.code, limit: "sockets" });
      return new Response("this game is full", { status: 503 });
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role: "pending", connectionId: randomToken(12), since: Date.now() } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const attachment = ws.deserializeAttachment() as Attachment;

    // Cheapest checks first: every accepted message costs an engine step and a storage write.
    const spent = spendMessage(this.budgets.get(attachment.connectionId), Date.now());
    this.budgets.set(attachment.connectionId, spent.budget);
    if (!spent.allowed) {
      if (this.stored) classLog({ event: "flood_closed", game: this.stored.state.code, role: attachment.role });
      sendTo(ws, { type: "error", code: "rate_limited", message: "too many messages; slow down" });
      return ws.close(CLOSE.flooding, "too many messages");
    }
    const size = typeof raw === "string" ? raw.length : raw.byteLength;
    if (size > MESSAGE_MAX_BYTES) {
      sendTo(ws, { type: "error", code: "bad_message", message: "message too large" });
      return ws.close(CLOSE.tooBig, "message too large");
    }
    if (!this.live()) {
      sendTo(ws, { type: "error", code: "game_not_found", message: "this game has ended" });
      return ws.close(CLOSE.expired, "game expired");
    }

    let parsed: ReturnType<typeof ClientMessage.safeParse>;
    try {
      parsed = ClientMessage.safeParse(JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)));
    } catch {
      return sendTo(ws, { type: "error", code: "bad_message", message: "messages must be JSON" });
    }
    if (!parsed.success) return sendTo(ws, { type: "error", code: "bad_message", message: "unrecognised message" });
    const message = parsed.data;

    switch (message.type) {
      case "host_auth": {
        // A socket that is already a player keeps its seat: it cannot be rebound as the host.
        if (attachment.role === "player") return;
        if (!(await this.isHostKey(message.key))) {
          if (this.stored) classLog({ event: "host_auth_failed", game: this.stored.state.code });
          sendTo(ws, { type: "error", code: "auth_failed", message: "host key not accepted" });
          return ws.close(CLOSE.authFailed, "auth failed");
        }
        ws.serializeAttachment({ role: "host", connectionId: attachment.connectionId } satisfies Attachment);
        await this.apply({ type: "host_connected" });
        return sendTo(ws, { type: "media", names: await mediaNames(this.ctx.storage) });
      }
      case "join":
        if (attachment.role !== "pending") return;
        return this.apply({ type: "join", connectionId: attachment.connectionId, nickname: message.nickname, token: randomToken() });
      case "resume":
        if (attachment.role !== "pending") return;
        return this.apply({ type: "resume", connectionId: attachment.connectionId, token: message.token });
      case "answer":
        if (attachment.role !== "player") return sendTo(ws, notAuthenticated());
        return this.apply({ type: "answer", playerId: attachment.playerId, questionIndex: message.questionIndex, choice: message.choice });
      case "pong": {
        if (attachment.role !== "player") return;
        const sentAt = this.pings.get(attachment.connectionId)?.get(message.id);
        // A pong whose ping this room no longer remembers (it restarted mid-countdown and lost the
        // in-memory ping list) still proves the phone is awake: pass it on with no usable timing,
        // or the whole class would count as silent and the first answer would close the question.
        if (sentAt === undefined) return this.apply({ type: "latency", playerId: attachment.playerId, rttMs: Number.NaN });
        this.pings.get(attachment.connectionId)!.delete(message.id);
        return this.apply({ type: "latency", playerId: attachment.playerId, rttMs: Date.now() - sentAt });
      }
      case "command":
        if (attachment.role !== "host") return sendTo(ws, notAuthenticated());
        return this.apply({ type: "host_command", command: message.command });
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.dropSocket(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.dropSocket(ws);
  }

  override async alarm(): Promise<void> {
    const game = this.stored;
    if (!game) return;
    if (Date.now() >= game.expiresAt) {
      classLog({ event: "game_expired", game: game.state.code, phase: game.state.phase, players: Object.keys(game.state.players).length });
      for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE.expired, "game expired");
      this.stored = null;
      this.saved = null;
      this.pings.clear();
      this.budgets.clear();
      await this.ctx.storage.deleteAll();
      await this.ctx.storage.deleteAlarm();
      return;
    }
    // This alarm is used up: whatever the tick does, the next one must be set again.
    if (this.saved) this.saved.alarm = null;
    await this.apply({ type: "tick" });
  }

  // ---------- engine plumbing ----------

  private async apply(event: EngineEvent): Promise<void> {
    const game = this.live();
    if (!game) return;
    const now = Date.now();
    const previous = game.state;
    const before = previous.phase;
    const { state, messages } = step(previous, event, now);
    game.state = state;
    // A timer firing or a socket dropping must not keep a forgotten game alive.
    if (ACTIVITY_EVENTS.has(event.type)) game.expiresAt = now + this.idleExpiryMs();
    await this.persist();
    const orphans = this.deliver(messages);
    this.logStep(event, previous, state, messages, now);
    // Fresh latency samples for everyone right before answers open and after each reveal, and
    // for a newcomer alone on join or resume: pinging the whole room on every join would turn a
    // class arriving together into an n² storm of pongs.
    // A new countdown (including Skip during a countdown, which stays in that phase) is what
    // the engine judges liveness from, so every phone must be pinged each time one starts.
    const countdownStarted = state.phase === "countdown" && (before !== "countdown" || state.countdownAt !== previous.countdownAt);
    if (countdownStarted || (state.phase !== before && state.phase === "reveal")) this.pingPlayers();
    if (event.type === "join" || event.type === "resume") this.pingPlayers(event.connectionId);
    // A player whose socket went away before its welcome could be delivered starts offline,
    // instead of counting as "connected" and holding up "everyone has answered".
    for (const playerId of orphans) await this.apply({ type: "disconnect", playerId });
  }

  /** Sends each message to its sockets; returns players welcomed on a socket that no longer exists. */
  private deliver(messages: OutgoingMessage[]): string[] {
    const sockets = this.ctx.getWebSockets().map((ws) => ({ ws, a: ws.deserializeAttachment() as Attachment }));
    const orphans: string[] = [];
    for (const { to, message } of messages) {
      if (to.kind === "connection" && message.type === "welcome") {
        // The engine accepted this socket as a player: remember who it is.
        const target = sockets.find((s) => s.a.connectionId === to.connectionId);
        if (target) {
          target.a = { role: "player", connectionId: to.connectionId, playerId: message.playerId };
          target.ws.serializeAttachment(target.a);
          // One seat, one socket. An older socket for this player is a phone that came back on
          // a new connection (the old one may be dead but not yet closed) or a second tab. Left
          // bound, a dead one keeps the player "connected" and holds every question open.
          for (const other of sockets) {
            if (other === target || other.a.role !== "player" || other.a.playerId !== message.playerId) continue;
            // Unbound first, so its close is not mistaken for this player leaving.
            other.a = { role: "pending", connectionId: other.a.connectionId };
            other.ws.serializeAttachment(other.a);
            other.ws.close(CLOSE.replaced, "replaced");
          }
        } else {
          orphans.push(message.playerId);
        }
      }
      for (const { ws, a } of sockets) {
        const match =
          (to.kind === "host" && a.role === "host") ||
          (to.kind === "player" && a.role === "player" && a.playerId === to.playerId) ||
          (to.kind === "connection" && a.connectionId === to.connectionId);
        if (!match) continue;
        sendTo(ws, message);
        if (message.type === "kicked") ws.close(CLOSE.kicked, "removed by the teacher");
      }
    }
    return orphans;
  }

  /** Pings every player socket, or only the one with `onlyConnectionId`. */
  private pingPlayers(onlyConnectionId?: string): void {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment;
      if (a.role !== "player") continue;
      if (onlyConnectionId !== undefined && a.connectionId !== onlyConnectionId) continue;
      const id = ++this.pingSeq;
      const pending = this.pings.get(a.connectionId) ?? new Map<number, number>();
      pending.set(id, now);
      this.pings.set(a.connectionId, pending);
      sendTo(ws, { type: "ping", id });
    }
  }

  private async dropSocket(ws: WebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a) return;
    this.pings.delete(a.connectionId);
    this.budgets.delete(a.connectionId);
    if (a.role === "host") {
      // Only the last teacher screen going away holds the autoplay timers: a second tab
      // closing while the projector is still up must not.
      if (this.hostHasSocket(ws)) return;
      const game = this.live();
      if (game) classLog({ event: "host_away", game: game.state.code, phase: game.state.phase });
      return this.apply({ type: "host_disconnected" });
    }
    if (a.role !== "player") return;
    if (!this.playerHasSocket(a.playerId, ws)) await this.apply({ type: "disconnect", playerId: a.playerId });
  }

  /** Whether any socket other than `except` is authenticated as the host. */
  private hostHasSocket(except?: WebSocket): boolean {
    return this.ctx.getWebSockets().some((other) => other !== except && (other.deserializeAttachment() as Attachment | null)?.role === "host");
  }

  /** Whether any socket other than `except` (a newer tab, say) still holds this player. */
  private playerHasSocket(playerId: string, except?: WebSocket): boolean {
    return this.ctx.getWebSockets().some((other) => {
      if (other === except) return false;
      const a = other.deserializeAttachment() as Attachment | null;
      return a?.role === "player" && a.playerId === playerId;
    });
  }

  /**
   * After an eviction or a restart the saved state may still say "connected" for players whose
   * sockets are gone (hibernated sockets survive and are listed; evicted ones are not). Left
   * alone, such a player would hold up "everyone has answered" until the clock ran out.
   */
  private async reconcileConnections(): Promise<void> {
    const game = this.live();
    if (!game) return;
    for (const player of Object.values(game.state.players)) {
      if (player.connected && !this.playerHasSocket(player.id)) await this.apply({ type: "disconnect", playerId: player.id });
    }
    // Same for the teacher's screen: with no host socket left, autoplay must hold until one is back.
    if (!this.hostHasSocket()) await this.apply({ type: "host_disconnected" });
  }

  /**
   * The idle expiry. IDLE_EXPIRY_MS unless the IDLE_EXPIRY_MS var asks for less (the expiry
   * integration test does); it can only shorten how long nicknames are kept, never lengthen it.
   */
  private idleExpiryMs(): number {
    const override = Number(this.env.IDLE_EXPIRY_MS);
    return Number.isFinite(override) && override >= 1000 ? Math.min(override, IDLE_EXPIRY_MS) : IDLE_EXPIRY_MS;
  }

  /** The class log lines for one engine step. */
  private logStep(event: EngineEvent, previous: GameState, state: GameState, messages: OutgoingMessage[], now: number): void {
    const game = state.code;
    const players = Object.values(state.players);
    const connected = players.filter((p) => p.connected).length;
    if (previous.phase === "lobby" && state.phase !== "lobby" && state.phase !== "ended") {
      classLog({ event: "game_started", game, players: players.length, sockets: this.playerSocketCount() });
    }
    const open = previous.open;
    if (previous.phase === "question" && open && (state.phase !== "question" || state.questionIndex !== previous.questionIndex)) {
      const record = state.records.find((r) => r.index === open.index);
      const answered =
        record && !record.skipped
          ? Object.values(record.results).filter((r) => r.outcome !== "no_answer").length
          : Object.keys(open.answers).length;
      classLog({
        event: "question_closed",
        game,
        question: open.index,
        reason: closeReason(event, previous, now),
        answered,
        // Who the question was waiting for just before it closed, as the projector showed it.
        expected: answerProgress(previous, now).total,
        sockets: this.playerSocketCount(),
      });
    }
    if (event.type === "disconnect") classLog({ event: "player_dropped", game, phase: state.phase, connected, players: players.length });
    if (event.type === "resume" && messages.some((m) => m.message.type === "welcome")) {
      classLog({ event: "player_resumed", game, phase: state.phase, connected, players: players.length });
    }
    if (messages.some((m) => m.message.type === "join_rejected" && m.message.reason === "room_full")) {
      classLog({ event: "room_full", game, limit: "players" });
    }
  }

  private playerSocketCount(): number {
    return this.ctx.getWebSockets().filter((ws) => (ws.deserializeAttachment() as Attachment | null)?.role === "player").length;
  }

  private live(): Stored | null {
    return this.stored && this.stored.expiresAt > Date.now() ? this.stored : null;
  }

  /**
   * Saves the game and its next alarm, skipping writes that would change nothing: rejected
   * answers, refused joins and duplicate commands must not each cost a storage write, or one
   * student could spend the free plan's daily writes and freeze every game until midnight UTC.
   */
  private async persist(): Promise<void> {
    if (!this.stored) return;
    const json = JSON.stringify(this.stored.state);
    let saved = this.saved;
    if (!saved || needsSave(saved, json, this.stored.expiresAt, Date.now())) {
      await this.ctx.storage.put("game", this.stored);
      saved = this.saved = { json, expiresAt: this.stored.expiresAt, alarm: saved?.alarm ?? null };
    }
    const deadline = nextDeadline(this.stored.state);
    const alarm = Math.min(deadline ?? Number.POSITIVE_INFINITY, saved.expiresAt);
    if (alarm !== saved.alarm) {
      await this.ctx.storage.setAlarm(alarm);
      saved.alarm = alarm;
    }
  }

  /** Closes sockets that connected but never joined or authenticated within PENDING_IDLE_MS. */
  private closeIdlePending(now: number): number {
    let closed = 0;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.role === "pending" && now - (a.since ?? 0) >= PENDING_IDLE_MS) {
        ws.close(CLOSE.expired, "joined too slowly");
        closed++;
      }
    }
    return closed;
  }
}

/**
 * Why a question closed. A tick at or past the question's own deadline is the clock; any other
 * close not caused by the teacher means nobody is left to wait for (the last answer, a drop, or
 * a grace period ending).
 */
function closeReason(event: EngineEvent, previous: GameState, now: number): QuestionCloseReason {
  if (event.type === "host_command") return "teacher";
  if (event.type === "tick" && previous.timer && !previous.paused && now >= previous.timer.at) return "timer";
  return "all_answered";
}

function sendTo(ws: WebSocket, message: ServerMessage): void {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // The socket closed between lookup and send; the close handler will tidy up.
  }
}

function notAuthenticated(): ServerMessage {
  return { type: "error", code: "not_authenticated", message: "join or authenticate first" };
}
