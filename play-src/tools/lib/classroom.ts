import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostView, PlayerView } from "@bitblitz/schema";
import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page } from "playwright";
import { Connection, createGame, hostToken, isType } from "./client";

// Shared pieces for tools/robot-classroom.ts: a scenario recorder (PASS / FAIL / QUESTION with
// the evidence, and screenshots of every open page when a scenario fails), game and phone
// helpers, and small polling utilities. Kept apart from robot-edge-cases.ts, which has its own.

export const WEB = process.env.BITBLITZ_WEB ?? "http://127.0.0.1:5173";
export const PLAYER = `${WEB}/play/`;
export const HOST = `${WEB}/play/#host`;
export const EVIDENCE_DIR = process.env.BITBLITZ_EVIDENCE ?? join(tmpdir(), "bitblitz-robot-classroom");
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Status = "PASS" | "FAIL" | "QUESTION";
type Check = { label: string; ok: boolean; detail: string };

const RUN_TAG = new Date().toISOString().replace(/[:.]/g, "-");

export class Scenario {
  readonly checks: Check[] = [];
  readonly questions: string[] = [];
  readonly notes: string[] = [];
  readonly screenshots: string[] = [];
  private readonly contexts: BrowserContext[] = [];
  private readonly pages: { name: string; page: Page }[] = [];
  private readonly connections: Connection[] = [];
  private readonly pendingShots: Promise<unknown>[] = [];
  error: string | null = null;

  constructor(
    readonly id: string,
    readonly title: string,
  ) {}

  /** Records a check; a failing check with a page captures that page at the moment of failure. */
  check(label: string, ok: boolean, detail = "", page?: Page): boolean {
    console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? `  (${detail})` : ""}`);
    this.checks.push({ label, ok, detail });
    if (!ok && page && !page.isClosed()) {
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      const path = join(EVIDENCE_DIR, `${RUN_TAG}-s${this.id}-check${this.checks.length}.png`);
      this.pendingShots.push(page.screenshot({ path, timeout: 5000 }).then(() => void this.screenshots.push(path), () => undefined));
    }
    return ok;
  }

  /** Behaviour the spec does not settle: recorded, not counted as a failure. */
  question(text: string): void {
    console.log(`  ? ${text}`);
    this.questions.push(text);
  }

  note(text: string): void {
    console.log(`  · ${text}`);
    this.notes.push(text);
  }

  get status(): Status {
    if (this.error || this.checks.some((c) => !c.ok)) return "FAIL";
    return this.questions.length > 0 ? "QUESTION" : "PASS";
  }

  async context(browser: Browser, options: BrowserContextOptions): Promise<BrowserContext> {
    const context = await browser.newContext(options);
    this.contexts.push(context);
    return context;
  }

  track(name: string, page: Page): Page {
    this.pages.push({ name, page });
    page.on("pageerror", (error) => this.note(`page error on ${name}: ${error.message}`));
    return page;
  }

  connection(c: Connection): Connection {
    this.connections.push(c);
    return c;
  }

  /** Screenshots every still-open page if the scenario failed, then closes everything. */
  async finish(): Promise<void> {
    await Promise.all(this.pendingShots);
    if (this.status === "FAIL") {
      // Tells a test-side problem (a robot socket dropped by a server reload) from an app defect.
      const dropped = this.connections.filter((c) => c.closed).map((c) => c.closeCode);
      if (dropped.length) this.note(`robot sockets closed during the scenario, codes: ${dropped.join(", ")}`);
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      for (const { name, page } of this.pages) {
        if (page.isClosed()) continue;
        const path = join(EVIDENCE_DIR, `${RUN_TAG}-s${this.id}-${name.replace(/[^\w-]+/g, "_")}.png`);
        try {
          await page.screenshot({ path, fullPage: true, timeout: 5000 });
          this.screenshots.push(path);
        } catch {
          // a page that cannot be captured is reported by the missing path
        }
      }
    }
    for (const context of this.contexts) await context.close().catch(() => undefined);
    for (const c of this.connections) c.close();
  }
}

// ---------------------------------------------------------------- quiz builders

export const trueFalse = (prompt: string, timeLimitSec = 30) => ({ type: "true_false", prompt, correct: true, timeLimitSec });
export const single = (prompt: string, texts: string[], correctIndex: number, timeLimitSec = 30) => ({
  type: "single",
  prompt,
  timeLimitSec,
  answers: texts.map((text, i) => (i === correctIndex ? { text, correct: true } : { text })),
});
export const multi = (prompt: string, texts: string[], correct: number[], timeLimitSec = 30) => ({
  type: "multi",
  prompt,
  timeLimitSec,
  answers: texts.map((text, i) => (correct.includes(i) ? { text, correct: true } : { text })),
});
export const quiz = (title: string, questions: unknown[], settings: Record<string, unknown> = {}) => ({ schemaVersion: 1, title, settings, questions });

// ---------------------------------------------------------------- games, players, phones

/** A game with its host on a protocol connection, as the projector would be. */
export async function game(s: Scenario, title: string, questions: unknown[], settings: Record<string, unknown> = {}) {
  const { code, hostKey } = await createGame(await hostToken(), quiz(title, questions, settings));
  const host = s.connection(new Connection(code));
  await host.opened();
  host.send({ type: "host_auth", key: hostKey });
  await host.waitFor(isType("host_welcome"));
  return { code, hostKey, host };
}

/** A student on a protocol connection, to keep a question open while the phone under test plays. */
export async function bot(s: Scenario, code: string, nickname: string): Promise<Connection> {
  const c = s.connection(new Connection(code));
  await c.opened();
  c.send({ type: "join", nickname });
  await c.waitFor(isType("welcome"));
  return c;
}

export type PhoneOptions = { viewport?: { width: number; height: number }; device?: BrowserContextOptions };

export async function phone(s: Scenario, browser: Browser, name: string, options: PhoneOptions = {}): Promise<{ context: BrowserContext; page: Page }> {
  const contextOptions: BrowserContextOptions = options.device ?? {
    viewport: options.viewport ?? { width: 390, height: 800 },
    isMobile: true,
    hasTouch: true,
  };
  const context = await s.context(browser, contextOptions);
  return { context, page: s.track(name, await context.newPage()) };
}

export async function joinByLink(page: Page, code: string, nickname: string): Promise<void> {
  await page.goto(`${PLAYER}?c=${code}`);
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: "Join game" }).click();
  await page.getByRole("heading", { name: "You're in!" }).waitFor({ timeout: 15_000 });
}

export async function joinByTyping(page: Page, code: string, nickname: string): Promise<void> {
  await page.goto(PLAYER);
  await page.locator("#code").fill(code);
  await page.getByRole("button", { name: "Enter" }).click();
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: "Join game" }).click();
  await page.getByRole("heading", { name: "You're in!" }).waitFor({ timeout: 15_000 });
}

export const tile = (page: Page, n: number) => page.getByRole("button", { name: new RegExp(`^Answer ${n},`) });
export const tiles = (page: Page) => page.getByRole("button", { name: /^Answer \d,/ });
export const lockedIn = (page: Page) => page.getByRole("heading", { name: "Locked in!" });
export const reconnectingBadge = (page: Page) => page.getByRole("status").filter({ hasText: "Reconnecting" });

export const hostView = (host: Connection) => host.lastView() as HostView;
export const seats = (host: Connection, nickname: string) => hostView(host).players.filter((p) => p.nickname === nickname);

/** Waits until the host connection shows question `index` open. */
export async function questionOpen(host: Connection, index: number, timeoutMs = 10_000): Promise<HostView> {
  const ok = await eventually(() => {
    const v = hostView(host);
    return v.phase === "question" && v.questionIndex === index;
  }, timeoutMs);
  if (!ok) throw new Error(`question ${index + 1} did not open (host is in ${hostView(host).phase} ${hostView(host).questionIndex})`);
  return hostView(host);
}

/** The latest player view a protocol connection received. */
export const playerView = (c: Connection) => c.lastView() as PlayerView;

/** Polls state the robot already holds: a reply can land before a Playwright click resolves. */
export async function eventually(condition: () => boolean | Promise<boolean>, timeoutMs = 5000): Promise<boolean> {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(100)) if (await condition()) return true;
  return condition();
}
export const appears = (locator: Locator, timeout: number) => locator.first().waitFor({ timeout }).then(() => true, () => false);
export const disappears = (locator: Locator, timeout: number) => locator.first().waitFor({ state: "hidden", timeout }).then(() => true, () => false);
export const bodyText = async (page: Page) => (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").trim();

/** Where an element sits against the viewport, and whether a tap at its centre lands on it. */
export async function tapTarget(locator: Locator) {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    let scroller: Element | null = el.parentElement;
    while (scroller && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
    const pageScrolls = document.documentElement.scrollHeight > window.innerHeight;
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      height: Math.round(r.height),
      inViewport: r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight + 0.5 && r.right <= window.innerWidth + 0.5,
      hitsItself: hit !== null && (hit === el || el.contains(hit)),
      visiblePx: Math.max(0, Math.round(Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0))),
      scrollable: pageScrolls || scroller !== null,
    };
  });
}

export async function pageOverflow(page: Page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
  }));
}

/** Counts the answer messages a page sends over its game sockets (Chromium and WebKit report frames). */
export function countAnswerFrames(page: Page): { readonly count: number; readonly sockets: number } {
  const state = { count: 0, sockets: 0 };
  page.on("websocket", (ws) => {
    if (!ws.url().includes("/api/games/")) return;
    state.sockets++;
    ws.on("framesent", (frame) => {
      if (typeof frame.payload === "string" && frame.payload.includes('"type":"answer"')) state.count++;
    });
  });
  return state;
}

/** How many students the projector has been told answered the open question (answer_progress, or the view). */
export function answeredCount(host: Connection): number | null {
  for (let i = host.received.length - 1; i >= 0; i--) {
    const m = host.received[i]!.message;
    if (m.type === "answer_progress") return m.count;
    if (m.type === "view" && m.view.role === "host") return m.view.answered?.count ?? null;
  }
  return null;
}
