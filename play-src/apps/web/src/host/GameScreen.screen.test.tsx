// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, skipAnimations, type FakeServer } from "../test/fake-server";
import { aHostView, anEntry, aQuestion, CODE, somePlayers } from "../test/views";
import { lastHostGame } from "../lib/storage";
import { GameScreen } from "./GameScreen";
import type { HostView } from "@bitblitz/schema";

// The projector during a game: countdown, open question, reveal, leaderboard, and the
// teacher's control bar. The test plays the game server through a fake WebSocket.

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

let server: FakeServer;
const onLeave = vi.fn();

beforeEach(() => {
  skipAnimations();
  server = installFakeServer();
  onLeave.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

const class24 = somePlayers(24);

function openQuestion(overrides: Partial<HostView> = {}): HostView {
  return aHostView({
    phase: "question",
    questionIndex: 2,
    players: class24,
    question: aQuestion({ index: 2, prompt: "Centre of $(x-2)^2+(y+3)^2=25$?" }),
    timer: { msRemaining: 20_000, totalMs: 20_000 },
    answered: { count: 3, total: 24 },
    ...overrides,
  });
}

function startGame(view: HostView) {
  render(<GameScreen game={{ code: CODE, hostKey: "host-key" }} onLeave={onLeave} />);
  server.accept();
  server.view(view);
}

const controls = () => within(screen.getByRole("navigation", { name: "Teacher controls" }));

describe("connecting", () => {
  it("names the game it is connecting to, and keeps trying after a failure", async () => {
    render(<GameScreen game={{ code: CODE, hostKey: "host-key" }} onLeave={onLeave} />);
    expect(screen.getByText("Connecting to game 482 913…")).toBeInTheDocument();

    server.drop();
    expect(screen.getByText("Can't reach the game server yet. We'll keep trying.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again now" }));
    expect(server.socketCount).toBe(2);
  });

  it("explains a refused host key and offers a new game", async () => {
    render(<GameScreen game={{ code: CODE, hostKey: "stale" }} onLeave={onLeave} />);
    server.accept();
    server.drop(4001);
    expect(screen.getByText("The game didn't accept this host key.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start a new game" }));
    expect(onLeave).toHaveBeenCalled();
  });

  it("shows a Reconnecting badge mid-game without hiding the question", () => {
    startGame(openQuestion());
    server.drop();
    expect(screen.getByRole("status")).toHaveTextContent("Reconnecting…");
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });
});

describe("countdown", () => {
  it("shows the prompt and a big count, but no answers yet", () => {
    startGame(openQuestion({ phase: "countdown", timer: { msRemaining: 3000, totalMs: 3000 } }));
    expect(screen.getByText("Question 3 of 5")).toBeInTheDocument();
    expect(document.querySelector("[aria-live=assertive]")).toHaveTextContent(/^3$/);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("open question", () => {
  it("shows the question number, type hint, timer and every answer", () => {
    startGame(openQuestion());
    expect(screen.getByText("Question 3 of 5")).toBeInTheDocument();
    expect(screen.getByText("Pick one")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveAccessibleName("20 seconds left");
    expect(screen.getAllByRole("listitem").map((tile) => tile.textContent)).toHaveLength(4);
    expect(screen.getByRole("banner")).toHaveTextContent("Game code 482 913");
  });

  it("counts answers as they arrive", () => {
    startGame(openQuestion());
    expect(screen.getByText("answered", { exact: false })).toHaveTextContent("3 / 24 answered");
    server.send({ type: "answer_progress", count: 17, total: 24 });
    expect(screen.getByText("answered", { exact: false })).toHaveTextContent("17 / 24 answered");
  });

  it("flags double points and practice questions", async () => {
    startGame(openQuestion({ question: aQuestion({ points: "double" }) }));
    expect(screen.getByText("Double points")).toBeInTheDocument();
    server.view(openQuestion({ question: aQuestion({ index: 3, points: "none" }), questionIndex: 3 }));
    expect(await screen.findByText("Practice: no points")).toBeInTheDocument();
  });

  it("shows six answers with their own shapes", () => {
    startGame(openQuestion({ question: aQuestion({ answers: ["a", "b", "c", "d", "e", "f"].map((text) => ({ text })) }) }));
    const tiles = screen.getAllByRole("listitem");
    expect(tiles).toHaveLength(6);
    expect(tiles[5]).toHaveTextContent(/^Answer 6, pink hexagon: \S+f$/);
  });

  it("skips the question only after confirming, naming the screen it was pressed on", async () => {
    startGame(openQuestion());
    await userEvent.click(controls().getByRole("button", { name: "Skip" }));
    expect(controls().getByText("Skip this question?")).toBeInTheDocument();
    expect(server.commands()).toEqual([]);
    await userEvent.click(controls().getByRole("button", { name: "Keep" }));
    expect(server.commands()).toEqual([]);

    await userEvent.click(controls().getByRole("button", { name: "Skip" }));
    await userEvent.click(controls().getByRole("button", { name: "Skip" }));
    expect(server.commands()).toEqual([{ kind: "skip", seen: { phase: "question", questionIndex: 2 } }]);
    expect(screen.getByRole("status")).toHaveTextContent("Question 3 skipped");
  });

  it("reveals early from the button or a presentation clicker", async () => {
    startGame(openQuestion());
    await userEvent.click(controls().getByRole("button", { name: "Reveal now →" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(server.commands()).toEqual([
      { kind: "next", seen: { phase: "question", questionIndex: 2 } },
      { kind: "next", seen: { phase: "question", questionIndex: 2 } },
    ]);
  });

  it("pauses with Space and shows Resume while paused", async () => {
    startGame(openQuestion());
    await userEvent.keyboard(" ");
    expect(server.commands()).toEqual([{ kind: "pause" }]);

    server.view(openQuestion({ paused: true }));
    expect(controls().getByRole("button", { name: "▶ Resume" })).toBeInTheDocument();
    expect(screen.getByText("answered", { exact: false })).toHaveTextContent("Paused");
    expect(screen.getByRole("timer")).toHaveAccessibleName("Paused with 20 seconds left");
  });

  it("ends early only after confirming", async () => {
    startGame(openQuestion());
    await userEvent.click(controls().getByRole("button", { name: "End early" }));
    expect(controls().getByText("End the game now?")).toBeInTheDocument();
    await userEvent.click(controls().getByRole("button", { name: "Keep playing" }));
    expect(server.commands()).toEqual([]);

    await userEvent.click(controls().getByRole("button", { name: "End early" }));
    await userEvent.click(controls().getByRole("button", { name: "End" }));
    expect(server.commands()).toEqual([{ kind: "end" }]);
  });

  it("shows the server's reason when it refuses a command", () => {
    startGame(openQuestion());
    server.send({ type: "command_rejected", command: "next", reason: "out_of_date" });
    expect(screen.getByRole("status")).toHaveTextContent("The game had already moved on, so that press was ignored.");
  });
});

describe("reveal", () => {
  const reveal = (overrides: Partial<HostView> = {}) =>
    openQuestion({ phase: "reveal", timer: null, reveal: { correct: [0], counts: [15, 4, 3, 0], explanation: "Signs flip inside the brackets." }, ...overrides });

  it("marks the right answer, shows how many picked each, and the explanation", () => {
    startGame(reveal());
    const tiles = screen.getAllByRole("listitem");
    expect(tiles[0]).toHaveTextContent(/, correct.*, 15 picked this$/);
    expect(tiles[1]).toHaveTextContent(/, not correct.*, 4 picked this$/);
    expect(tiles[3]).toHaveTextContent("0 picked this");
    expect(screen.getByText("Why:").parentElement).toHaveTextContent("Signs flip inside the brackets.");
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });

  it("moves on with Next, or to the podium after the last question", async () => {
    startGame(reveal());
    await userEvent.click(controls().getByRole("button", { name: "Next →" }));
    server.view(reveal({ hasMoreQuestions: false, questionIndex: 4, question: aQuestion({ index: 4 }) }));
    expect(controls().getByRole("button", { name: "Podium →" })).toBeInTheDocument();
    expect(controls().queryByRole("button", { name: "Skip" })).not.toBeInTheDocument();
  });
});

describe("leaderboard", () => {
  it("shows the top of the table and how many more players there are", () => {
    const entries = Array.from({ length: 12 }, (_, i) => anEntry(i + 1, `Player ${i + 1}`, 5000 - i * 300));
    startGame(aHostView({ phase: "leaderboard", players: somePlayers(30), leaderboard: entries }));

    expect(screen.getByRole("heading", { name: "Leaderboard" })).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Leaderboard" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("1Player 15,000");
    expect(screen.getByText(`and ${30 - rows.length} more players`)).toBeInTheDocument();
    expect(controls().getByRole("button", { name: "Next question →" })).toBeInTheDocument();
  });
});

describe("players panel", () => {
  async function openPanel() {
    startGame(openQuestion({ players: somePlayers(3, (i) => ({ nickname: ["Zed", "Ada", "Max"][i], connected: i !== 2 })) }));
    await userEvent.click(controls().getByRole("button", { name: "Players" }));
    return screen.getByRole("dialog", { name: "Players (3)" });
  }

  it("lists players alphabetically, marking who is offline", async () => {
    const dialog = await openPanel();
    const names = within(dialog).getAllByRole("button", { name: /Manage player/ }).map((b) => b.textContent);
    expect(names).toEqual(["Ada", "Max", "Zed"]);
    expect(within(dialog).getByRole("button", { name: "Max (offline). Manage player" })).toBeInTheDocument();
  });

  it("closes on Escape, on the close button and on the backdrop", async () => {
    await openPanel();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(controls().getByRole("button", { name: "Players" }));
    await userEvent.click(screen.getByRole("button", { name: "Close players" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(controls().getByRole("button", { name: "Players" }));
    await userEvent.click(screen.getByRole("dialog").parentElement!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps clicker keys from advancing the game while it is open", async () => {
    await openPanel();
    await userEvent.keyboard("{ArrowRight} ");
    expect(server.commands()).toEqual([]);
  });

  it("removes a player mid-game after confirming", async () => {
    const dialog = await openPanel();
    await userEvent.click(within(dialog).getByRole("button", { name: "Zed. Manage player" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(server.commands()).toEqual([{ kind: "kick", playerId: "p1" }]);
  });

  it("says when nobody is in the game", async () => {
    startGame(openQuestion({ players: [] }));
    await userEvent.click(controls().getByRole("button", { name: "Players" }));
    expect(within(screen.getByRole("dialog")).getByText("Nobody is in the game.")).toBeInTheDocument();
  });

  it("moves focus into the dialog when it opens and back to Players when it closes", async () => {
    const dialog = await openPanel();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.keyboard("{Escape}");
    expect(controls().getByRole("button", { name: "Players" })).toHaveFocus();
  });

  it("renames with a 20-character limit counted the way the server counts (emoji are one each)", async () => {
    const dialog = await openPanel();
    await userEvent.click(within(dialog).getByRole("button", { name: "Zed. Manage player" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    const field = within(dialog).getByLabelText("New nickname for Zed");
    await userEvent.clear(field);
    await userEvent.type(field, "🦊".repeat(15));
    expect(field).toHaveValue("🦊".repeat(15));
    await userEvent.type(field, "abcdefgh");
    expect(field).toHaveValue("🦊".repeat(15) + "abcde");
  });

  it("cancels a rename on Escape without closing the panel", async () => {
    const dialog = await openPanel();
    await userEvent.click(within(dialog).getByRole("button", { name: "Zed. Manage player" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Rename" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("New nickname for Zed")).not.toBeInTheDocument();
    expect(server.commands()).toEqual([]);
  });

  it("closes by itself when the game reaches the podium", async () => {
    await openPanel();
    act(() => server.socket.serverSends({ type: "view", view: aHostView({ phase: "podium", players: class24, podium: [], leaderboard: [] }) }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("control bar toggles", () => {
  it("locks the room and switches sound and autoplay, showing each state", async () => {
    startGame(openQuestion());
    await userEvent.click(controls().getByRole("button", { name: "Lock room" }));
    await userEvent.click(controls().getByRole("button", { name: "Sound on" }));
    await userEvent.click(controls().getByRole("button", { name: "Autoplay on" })); // on by default since 9 Dec 2026
    expect(server.commands()).toEqual([
      { kind: "lock", locked: true },
      { kind: "update_settings", patch: { sound: false } },
      { kind: "update_settings", patch: { autoplay: false } },
    ]);
    expect(controls().getByRole("button", { name: "Sound on" })).toHaveAttribute("aria-pressed", "true");
  });

  it("names the lock button by what it does, and shows a Room locked chip while locked", () => {
    startGame(openQuestion({ settings: { ...openQuestion().settings, locked: true } }));
    expect(controls().getByRole("button", { name: "Unlock room" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("Room locked");
  });

  it("tells the keyboard user which keys drive the game", () => {
    startGame(openQuestion());
    expect(
      controls().getByText(
        "Keyboard: right arrow or Page Down advances, Space pauses and resumes, F fullscreen, M sound, P players, question mark lists the keys.",
      ),
    ).toBeInTheDocument();
  });
});

describe("when the game ends", () => {
  it("forgets the saved host key, so it doesn't linger on a shared computer", () => {
    lastHostGame.set({ code: CODE, hostKey: "host-key", title: "Circles", savedAt: Date.now() });
    startGame(aHostView({ phase: "ended", players: class24 }));
    expect(lastHostGame.get()).toBeNull();
  });

  it("keeps it while the game is still running", () => {
    lastHostGame.set({ code: CODE, hostKey: "host-key", title: "Circles", savedAt: Date.now() });
    startGame(openQuestion());
    expect(lastHostGame.get()).not.toBeNull();
  });
});


describe("reveal and leaderboard strip", () => {
  const reveal = (overrides: Partial<HostView> = {}) =>
    openQuestion({ phase: "reveal", timer: null, reveal: { correct: [0], counts: [15, 4, 3, 0], explanation: null }, ...overrides });
  const board = (overrides: Partial<HostView> = {}) =>
    aHostView({ phase: "leaderboard", questionIndex: 2, players: class24, leaderboard: [anEntry(1, "Ada", 900)], ...overrides });

  it("shows a big game code on the reveal and the leaderboard, so late arrivals can join", () => {
    startGame(reveal());
    expect(screen.getByLabelText("Game code 4 8 2 9 1 3")).toHaveTextContent("482 913");
    server.view(board());
    expect(screen.getByLabelText("Game code 4 8 2 9 1 3")).toHaveTextContent("482 913");
  });

  it("has no Next-in bar without a timer (autoplay off), and none on an open question", () => {
    startGame(reveal());
    expect(screen.queryByRole("button", { name: /^Moving on in/ })).not.toBeInTheDocument();
    server.view(openQuestion());
    expect(screen.queryByRole("button", { name: /^Moving on in/ })).not.toBeInTheDocument();
  });

  it("drains a Next-in bar on the reveal with autoplay; a click pauses and a second click resumes", async () => {
    startGame(reveal({ timer: { msRemaining: 9_000, totalMs: 12_000 } }));
    const bar = screen.getByRole("button", { name: "Moving on in 9 seconds. Hold" });
    expect(bar).toHaveTextContent("Moving on in 9s");
    expect(parseFloat(bar.querySelector<HTMLElement>("[aria-hidden=true]")!.style.width)).toBeCloseTo(75, 0);
    await userEvent.click(bar);
    expect(server.commands()).toEqual([{ kind: "pause" }]);

    server.view(reveal({ timer: { msRemaining: 9_000, totalMs: 12_000 }, paused: true }));
    await userEvent.click(screen.getByRole("button", { name: "Paused with 9 seconds to go. Resume" }));
    expect(server.commands()).toEqual([{ kind: "pause" }, { kind: "resume" }]);
  });

  it("shows the bar on the leaderboard too, and Space holds it", async () => {
    startGame(board({ timer: { msRemaining: 6_000, totalMs: 6_000 } }));
    expect(screen.getByRole("button", { name: "Moving on in 6 seconds. Hold" })).toBeInTheDocument();
    // The bar must not read like the Next button (robot classroom found the clash, 10 Dec 2026).
    expect(screen.queryAllByRole("button", { name: /^Next/ })).toHaveLength(1);
    await userEvent.keyboard(" ");
    expect(server.commands()).toEqual([{ kind: "pause" }]);
  });
});

describe("room keys", () => {
  const requestFullscreen = vi.fn(() => Promise.resolve());
  const exitFullscreen = vi.fn(() => Promise.resolve());
  beforeEach(() => {
    requestFullscreen.mockClear();
    exitFullscreen.mockClear();
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
    Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exitFullscreen });
    document.documentElement.requestFullscreen = requestFullscreen;
  });
  afterEach(() => {
    for (const key of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"]) Reflect.deleteProperty(document, key);
    Reflect.deleteProperty(document.documentElement, "requestFullscreen");
  });

  it("F and the Fullscreen button enter fullscreen; F leaves it again", async () => {
    startGame(openQuestion());
    await userEvent.keyboard("f");
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    await userEvent.click(controls().getByRole("button", { name: "Fullscreen" }));
    expect(requestFullscreen).toHaveBeenCalledTimes(2);

    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: document.documentElement });
    act(() => document.dispatchEvent(new Event("fullscreenchange")));
    expect(controls().getByRole("button", { name: "Exit fullscreen" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("F");
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it("hides the Fullscreen button where the browser has no fullscreen", () => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
    startGame(openQuestion());
    expect(controls().queryByRole("button", { name: "Fullscreen" })).not.toBeInTheDocument();
  });

  it("M switches the sound", async () => {
    startGame(openQuestion());
    await userEvent.keyboard("m");
    expect(server.commands()).toEqual([{ kind: "update_settings", patch: { sound: false } }]);
  });

  it("P opens the Players panel during a game, not in the lobby", async () => {
    startGame(aHostView({ phase: "lobby", players: class24 }));
    await userEvent.keyboard("p");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    server.view(openQuestion());
    await userEvent.keyboard("p");
    expect(screen.getByRole("dialog", { name: "Players (24)" })).toBeInTheDocument();
  });

  it("? lists the keys, and Escape or ? closes the list", async () => {
    startGame(openQuestion());
    await userEvent.keyboard("?");
    const help = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(help).toHaveTextContent("FFullscreen on or off");
    expect(help).toHaveTextContent("MSound on or off");
    expect(help).toHaveTextContent("PPlayers");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(controls().getByRole("button", { name: "Keyboard shortcuts" }));
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    await userEvent.keyboard("?");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // Review finding (10 Dec 2026): keys pressed while reading the key list must not run the game.
  it("ignores game keys while the key list is open", async () => {
    startGame(openQuestion());
    await userEvent.keyboard("?");
    const before = server.commands().length;
    await userEvent.keyboard("{ArrowRight}{PageDown}mp"); // (Space would press the focused Close button, as it should)
    expect(server.commands().slice(before)).toEqual([]);
    expect(screen.queryByRole("dialog", { name: /^Players/ })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("ignores every key while the teacher types in a field", async () => {
    startGame(aHostView({ phase: "lobby", players: class24 }));
    const field = document.body.appendChild(Object.assign(document.createElement("input"), { "aria-label": "scratch" }));
    field.focus();
    await userEvent.keyboard("fmp? {ArrowRight}");
    expect(requestFullscreen).not.toHaveBeenCalled();
    expect(server.commands()).toEqual([]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    field.remove();
  });

  it("keeps the clicker keys: right arrow and Page Down advance", async () => {
    startGame(reveal2());
    await userEvent.keyboard("{ArrowRight}{PageDown}");
    expect(server.commands()).toEqual([
      { kind: "next", seen: { phase: "reveal", questionIndex: 2 } },
      { kind: "next", seen: { phase: "reveal", questionIndex: 2 } },
    ]);
  });

  const reveal2 = () => openQuestion({ phase: "reveal", timer: null, reveal: { correct: [0], counts: [1, 0, 0, 0], explanation: null } });
});
