// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playerSeat } from "../lib/storage";
import { installFakeServer, setViewport, skipAnimations, type FakeServer } from "../test/fake-server";
import { aPlayerView, aResult, anOpenQuestion, CODE } from "../test/views";
import { PlayerGame } from "./PlayerGame";

// A student's phone during the game. The test plays the game server: it opens the socket,
// pushes PlayerViews and reads back what the phone sent.

let server: FakeServer;
const onRejected = vi.fn();
const onLeave = vi.fn();

beforeEach(() => {
  skipAnimations();
  setViewport(375, 812);
  server = installFakeServer();
  onRejected.mockReset();
  onLeave.mockReset();
});

afterEach(() => {
  playerSeat.set(CODE, null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function joinGame() {
  render(<PlayerGame code={CODE} nickname="Ada" onRejected={onRejected} onLeave={onLeave} />);
  server.accept();
  server.send({ type: "welcome", playerId: "p1", token: "seat-token", nickname: "Ada" });
}

const liveRegion = () => document.querySelector("[aria-live=polite]");
const answers = () => within(screen.getByRole("group", { name: "Answers" })).getAllByRole("button");

describe("before and while waiting in the lobby", () => {
  it("says it is joining until the server's first view arrives", () => {
    render(<PlayerGame code={CODE} nickname="Ada" onRejected={onRejected} onLeave={onLeave} />);
    expect(screen.getByRole("heading", { name: "Joining…" })).toBeInTheDocument();
  });

  it("shows the waiting screen with the player count, team and the student's nickname", () => {
    joinGame();
    server.view(aPlayerView({ playerCount: 24, team: "Teal" }));

    expect(screen.getByRole("heading", { name: "You're in!" })).toBeInTheDocument();
    expect(screen.getByText("24 players waiting")).toBeInTheDocument();
    expect(screen.getByText("Team Teal")).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("You are Ada");
    expect(liveRegion()).toHaveTextContent("You're in as Ada. 24 players waiting.");
  });

  it("says 1 player, not 1 players, when the student is first in", () => {
    joinGame();
    server.view(aPlayerView({ playerCount: 1 }));
    expect(screen.getByText("1 player waiting")).toBeInTheDocument();
  });

  it("shows a very long emoji nickname in full to screen readers", () => {
    joinGame();
    server.view(aPlayerView({ nickname: "🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊 the Magnificent" }));
    expect(screen.getByText("Look for 🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊 the Magnificent on the big screen.")).toBeInTheDocument();
  });
});

describe("countdown", () => {
  it("shows which question is coming and its prompt, so students can start reading", () => {
    joinGame();
    server.view(aPlayerView({ phase: "countdown", question: anOpenQuestion({ index: 1, prompt: "Centre of the circle?" }).question }));

    expect(screen.getByRole("heading", { name: "Get ready!" })).toBeInTheDocument();
    expect(screen.getByText("Question 2 of 5")).toBeInTheDocument();
    expect(screen.getByText("Centre of the circle?")).toBeInTheDocument();
  });

  it("keeps the prompt off the phone when the teacher shows shapes only", () => {
    joinGame();
    server.view(aPlayerView({ phase: "countdown", showAnswersOnDevice: false, question: anOpenQuestion({ prompt: "Secret prompt" }).question }));
    expect(screen.queryByText("Secret prompt")).not.toBeInTheDocument();
  });
});

describe("answering a single-choice question", () => {
  it("shows the prompt, a timer and one named tile per answer", () => {
    joinGame();
    server.view(anOpenQuestion());

    expect(screen.getByRole("heading", { name: "What is 2 + 2?" })).toBeInTheDocument();
    expect(screen.getByText("1 / 5")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveAccessibleName("20 seconds left");
    expect(answers().map((tile) => tile.textContent)).toHaveLength(4);
    expect(answers()[0]).toHaveAccessibleName("Answer 1, cyan triangle: 4");
    expect(liveRegion()).toHaveTextContent("Question 1 is open with 4 answers.");
  });

  it("sends the tapped answer once and locks the tiles", async () => {
    joinGame();
    server.view(anOpenQuestion({ index: 2 }));
    await userEvent.click(screen.getByRole("button", { name: /^Answer 2,/ }));

    expect(server.sent().filter((m) => m.type === "answer")).toEqual([{ type: "answer", questionIndex: 2, choice: [1] }]);
    expect(screen.getByRole("heading", { name: "Locked in!" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Answers" })).not.toBeInTheDocument();
  });

  it("shows the student which answer was sent, by shape and text", async () => {
    joinGame();
    server.view(anOpenQuestion({ index: 2, answers: [{ text: "90°" }, { text: "180°" }, { text: "270°" }, { text: "360°" }] }));
    await userEvent.click(screen.getByRole("button", { name: /^Answer 2,/ }));

    expect(screen.getByText("Answer sent ✓")).toBeInTheDocument();
    const sent = within(screen.getByRole("list", { name: "Your answer" })).getAllByRole("listitem");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.querySelector('svg[data-shape="diamond"]')).not.toBeNull();
    expect(sent[0]).toHaveTextContent("180°");
    expect(sent[0]).toHaveTextContent("Answer 2, coral diamond");
  });

  it("shows every pick of a multi-select answer after a reconnect", () => {
    joinGame();
    server.view(anOpenQuestion({ type: "multi", answers: [{ text: "2" }, { text: "8" }, { text: "3" }, { text: "7" }] }, { answer: [0, 1] }));
    const sent = within(screen.getByRole("list", { name: "Your answer" })).getAllByRole("listitem");
    expect(sent.map((li) => li.querySelector("svg[data-shape]")?.getAttribute("data-shape"))).toEqual(["triangle", "diamond"]);
    expect(sent[1]).toHaveTextContent("8");
  });

  it("stays locked after a reconnect when the server says the answer was already received", () => {
    joinGame();
    server.view(anOpenQuestion({}, { answer: [3] }));
    expect(screen.getByRole("heading", { name: "Locked in!" })).toBeInTheDocument();
    expect(liveRegion()).toHaveTextContent("Answer locked in. Waiting for the others.");
  });

  it("unlocks the tiles and says why when the server refuses a late answer", async () => {
    joinGame();
    server.view(anOpenQuestion());
    await userEvent.click(answers()[0]!);
    server.send({ type: "answer_ack", questionIndex: 0, accepted: false, reason: "too_late" });

    expect(screen.getByRole("alert")).toHaveTextContent("Time was up before your answer arrived.");
    expect(answers()).toHaveLength(4);
  });

  it("tells the student a tap didn't go through while the connection is down", async () => {
    joinGame();
    server.view(anOpenQuestion());
    server.drop();
    await userEvent.click(answers()[0]!);

    expect(screen.getByRole("alert")).toHaveTextContent("Not connected. Hold on, reconnecting…");
    expect(server.sent().some((m) => m.type === "answer")).toBe(false);
  });

  it("disables the tiles and says so while the teacher has paused", () => {
    joinGame();
    server.view(anOpenQuestion({}, { paused: true }));

    for (const tile of answers()) expect(tile).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Paused by the teacher");
    expect(screen.getByRole("timer")).toHaveAccessibleName("Paused with 20 seconds left");
  });
});

describe("answer layouts", () => {
  it("fits six answers on a phone, each with its own colour and shape", () => {
    joinGame();
    server.view(anOpenQuestion({ answers: ["1", "2", "3", "4", "5", "6"].map((text) => ({ text })) }));
    expect(answers().map((tile) => tile.textContent)).toHaveLength(6);
    expect(answers()[5]).toHaveAccessibleName("Answer 6, pink hexagon: 6");
  });

  it("puts short answers in a 2×2 grid on a 320 px phone and caps the image, so all four tiles fit under it", () => {
    setViewport(320, 568);
    joinGame();
    server.view(
      anOpenQuestion({
        prompt: "The circle shown has centre $(1, 2)$ and passes through $(4, 6)$. What is its radius?",
        media: { type: "image", src: "circle.svg", alt: "A circle on axes" },
        answers: [{ text: "$5$" }, { text: "$25$" }, { text: "$7$" }, { text: "$\\sqrt{7}$" }],
      }),
    );
    expect(screen.getByRole("group", { name: "Answers" })).toHaveClass("grid-cols-2");
    expect(screen.getByRole("img", { name: "A circle on axes" }).parentElement).toHaveClass("bb-media-phone");
  });

  it("keeps long answers in one column on a small phone", () => {
    setViewport(320, 568);
    joinGame();
    server.view(anOpenQuestion({ answers: [{ text: "centre $(3, -2)$, radius $5$" }, { text: "centre $(-3, 2)$, radius $5$" }, { text: "a" }, { text: "b" }] }));
    expect(screen.getByRole("group", { name: "Answers" })).not.toHaveClass("grid-cols-2");
  });

  it("offers True and False for a true/false question", () => {
    joinGame();
    server.view(anOpenQuestion({ type: "true_false", answers: [{ text: "True" }, { text: "False" }] }));
    expect(answers().map((tile) => tile.textContent)).toHaveLength(2);
    expect(answers()[1]).toHaveAccessibleName("Answer 2, coral diamond: False");
  });

  it("shows shapes only, named by colour and shape, when answer text is hidden on devices", () => {
    joinGame();
    server.view(anOpenQuestion({ prompt: "Hidden prompt", answers: [{ text: null }, { text: null }, { text: null }, { text: null }] }, { showAnswersOnDevice: false }));

    expect(screen.queryByText("Hidden prompt")).not.toBeInTheDocument();
    expect(answers()[2]).toHaveAccessibleName("Answer 3, green circle");
  });

  it("reads a long answer in full", () => {
    const long = "The perpendicular from the centre of a circle to a chord bisects the chord, so the two halves are equal in length and meet at a right angle.";
    joinGame();
    server.view(anOpenQuestion({ answers: [{ text: long }, { text: "No" }] }));
    expect(answers()[0]).toHaveAccessibleName(`Answer 1, cyan triangle: ${long}`);
  });

  it("speaks math answers as words rather than raw TeX", () => {
    joinGame();
    server.view(anOpenQuestion({ prompt: "Solve $x^2 = 4$", answers: [{ text: "$x = \\pm 2$" }, { text: "$x = 2$" }] }));
    expect(answers()[0]).toHaveAccessibleName(/plus or minus 2$/);
    expect(answers()[0]!).not.toHaveAccessibleName(/\\pm/);
  });
});

describe("answering a multi-select question", () => {
  const multi = () => anOpenQuestion({ type: "multi", prompt: "Which are even?", answers: [{ text: "2" }, { text: "8" }, { text: "3" }, { text: "7" }] });

  it("toggles picks, shows the count on Submit and sends all picks together", async () => {
    joinGame();
    server.view(multi());
    const submit = screen.getByRole("button", { name: "Submit" });
    expect(submit).toBeDisabled();
    expect(screen.getByText(/select all that apply/)).toBeInTheDocument();

    await userEvent.click(answers()[0]!);
    await userEvent.click(answers()[1]!);
    expect(answers()[0]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Submit (2)" })).toBeEnabled();

    await userEvent.click(answers()[1]!);
    expect(answers()[1]).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(screen.getByRole("button", { name: "Submit (1)" }));

    expect(server.sent().filter((m) => m.type === "answer")).toEqual([{ type: "answer", questionIndex: 0, choice: [0] }]);
    expect(screen.getByRole("heading", { name: "Locked in!" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Submit/ })).not.toBeInTheDocument();
  });

  it("works from the keyboard", async () => {
    joinGame();
    server.view(multi());
    const user = userEvent.setup();
    answers()[2]!.focus();
    await user.keyboard(" ");
    expect(answers()[2]).toHaveAttribute("aria-pressed", "true");
    screen.getByRole("button", { name: "Submit (1)" }).focus();
    await user.keyboard("{Enter}");
    expect(server.sent()).toContainEqual({ type: "answer", questionIndex: 0, choice: [2] });
  });
});

describe("feedback after the reveal", () => {
  it("shows a correct answer's points breakdown, streak, rank and the gap to the next player", () => {
    joinGame();
    server.view(aPlayerView({ phase: "reveal", score: 2062, rank: 2, result: aResult() }));

    expect(screen.getByRole("heading", { name: "Correct!" })).toBeInTheDocument();
    expect(screen.getByText("+1,062")).toBeInTheDocument();
    expect(screen.getByText("Speed 912 · First 100 · Streak +50")).toBeInTheDocument();
    expect(screen.getByText("🔥 2 in a row")).toBeInTheDocument();
    expect(screen.getByText("You're in 2nd")).toBeInTheDocument();
    expect(screen.getByText("2,062 points")).toBeInTheDocument();
    expect(screen.getByText("140 behind Grace")).toBeInTheDocument();
    expect(liveRegion()).toHaveTextContent("Correct. Plus 1,062 points. You're in 2nd with 2,062 points.");
  });

  it.each([
    ["wrong", "Not this time"],
    ["no_answer", "Time's up"],
    ["skipped", "Skipped"],
  ] as const)("shows %s with no points line", (outcome, title) => {
    joinGame();
    server.view(aPlayerView({ phase: "reveal", result: aResult({ outcome, points: { speed: 0, first: 0, streak: 0, total: 0 }, streak: 0, rank: 11, behind: null }) }));

    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
    expect(screen.getByText("You're in 11th")).toBeInTheDocument();
  });

  it("explains a correct answer worth nothing on a practice question", () => {
    joinGame();
    server.view(aPlayerView({ phase: "reveal", result: aResult({ points: { speed: 0, first: 0, streak: 0, total: 0 } }) }));
    expect(screen.getByText("Practice question: no points")).toBeInTheDocument();
  });

  it("shows the leader no 'behind' line", () => {
    joinGame();
    server.view(aPlayerView({ phase: "leaderboard", result: aResult({ rank: 1, behind: null }) }));
    expect(screen.getByText("You're in 1st")).toBeInTheDocument();
    expect(screen.queryByText(/behind/)).not.toBeInTheDocument();
  });

  it("points a late joiner at the projector instead of a result", () => {
    joinGame();
    server.view(aPlayerView({ phase: "reveal", result: null }));
    expect(screen.getByRole("heading", { name: "Watch the screen" })).toBeInTheDocument();
  });
});

describe("end of the game", () => {
  it("waits for the projector's podium before showing the student's place", () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    joinGame();
    server.view(aPlayerView({ phase: "podium", rank: 1, score: 5400, playerCount: 24 }));

    expect(screen.getByRole("heading", { name: "Look up at the podium!" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(3200));
    expect(screen.getByRole("heading", { name: "You finished 1st" })).toBeInTheDocument();
    expect(screen.getByText("5,400 points")).toBeInTheDocument();
    expect(screen.getByText("of 24 players.")).toBeInTheDocument();
  });

  it("closes the connection when the game ends, without a Disconnected badge, and offers another game", async () => {
    joinGame();
    server.view(aPlayerView({ phase: "ended", rank: 7, score: 1200, playerCount: 24 }));

    expect(screen.getByRole("heading", { name: "You finished 7th" })).toBeInTheDocument();
    expect(screen.queryByText("Disconnected")).not.toBeInTheDocument();
    expect(server.socket.readyState).toBe(3);
    expect(playerSeat.get(CODE)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Join another game" }));
    expect(onLeave).toHaveBeenCalled();
  });

  it("tells a removed student so and lets them leave", async () => {
    joinGame();
    server.view(aPlayerView());
    server.drop(4003);
    expect(screen.getByRole("heading", { name: "You were removed from this game." })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join another game" }));
    expect(onLeave).toHaveBeenCalled();
  });

  it("hands a join rejection back to the join flow and forgets the seat", () => {
    joinGame();
    server.send({ type: "join_rejected", reason: "room_full" });
    expect(onRejected).toHaveBeenCalledWith("room_full");
    expect(playerSeat.get(CODE)).toBeNull();
  });
});

describe("losing the connection", () => {
  it("keeps the current screen, shows a Reconnecting badge and announces it", () => {
    joinGame();
    server.view(aPlayerView());
    server.drop();

    expect(screen.getByRole("heading", { name: "You're in!" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Reconnecting…");
    expect(liveRegion()).toHaveTextContent("Connection lost. Reconnecting.");
  });

  it("resumes the same seat on the next connection", async () => {
    joinGame();
    server.view(aPlayerView());
    server.drop();
    await act(() => vi.waitFor(() => expect(server.socketCount).toBe(2), { timeout: 2000 }));
    server.accept();
    expect(server.socket.sent[0]).toEqual({ type: "resume", token: "seat-token" });
  });

  it("offers Try again now and Different code when the first connection fails", async () => {
    render(<PlayerGame code={CODE} nickname="Ada" onRejected={onRejected} onLeave={onLeave} />);
    server.drop();

    expect(screen.getByRole("heading", { name: "Reconnecting…" })).toBeInTheDocument();
    expect(screen.getByText("Check your Wi-Fi. We'll keep trying.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again now" }));
    expect(server.socketCount).toBe(2);
    await userEvent.click(screen.getByRole("button", { name: "Different code" }));
    expect(onLeave).toHaveBeenCalled();
  });
});
