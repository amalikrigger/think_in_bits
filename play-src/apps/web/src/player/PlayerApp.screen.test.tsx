// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vi } from "vitest";
import { lastNickname, playerSeat } from "../lib/storage";
import { installFakeServer, json, offline, skipAnimations, stubFetch, type FakeServer } from "../test/fake-server";
import { aPlayerView, CODE } from "../test/views";
import { PlayerApp } from "./PlayerApp";

// The student's way in: game code, nickname, then the game. The game server is faked at
// the network boundary (fetch for the game lookup, WebSocket for the game itself).

const joinable = { exists: true, title: "1.3 Circles: warm-up", phase: "lobby", joinable: true, locked: false, generatedNicknames: false };

let server: FakeServer;

beforeEach(() => {
  skipAnimations();
  server = installFakeServer();
  window.history.replaceState(null, "", "/play/");
});

afterEach(() => {
  playerSeat.set(CODE, null);
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

function gameLookup(info: unknown) {
  return stubFetch((url) => (url.endsWith(`/api/games/${CODE}`) ? (info === 404 ? new Response(null, { status: 404 }) : json(info)) : json({}, 500)));
}

async function enterCode(code = CODE) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Game code"), code);
  await user.click(screen.getByRole("button", { name: "Enter" }));
  return user;
}

describe("code screen", () => {
  it("puts the cursor in the code box and only enables Enter once six digits are in", async () => {
    stubFetch(() => json(joinable));
    render(<PlayerApp />);
    const field = screen.getByLabelText("Game code");
    expect(field).toHaveFocus();
    expect(screen.getByRole("button", { name: "Enter" })).toBeDisabled();

    await userEvent.type(field, "48a2 9-1");
    expect(field).toHaveValue("48291");
    expect(screen.getByRole("button", { name: "Enter" })).toBeDisabled();

    await userEvent.type(field, "37");
    expect(field).toHaveValue("482913");
    expect(screen.getByRole("button", { name: "Enter" })).toBeEnabled();
  });

  it("doesn't offer one-time-code autofill for the game code", () => {
    stubFetch(() => json(joinable));
    render(<PlayerApp />);
    expect(screen.getByLabelText("Game code")).toHaveAttribute("autocomplete", "off");
  });

  it("opens the game from a ?code= link just as from ?c=", async () => {
    gameLookup(joinable);
    window.history.replaceState(null, "", `/play/?code=${CODE}`);
    render(<PlayerApp />);
    expect(await screen.findByLabelText("Nickname")).toBeInTheDocument();
  });

  it("tells the student the code is wrong, spaced as the projector shows it, and links the message to the field", async () => {
    gameLookup(404);
    render(<PlayerApp />);
    await enterCode();

    expect(await screen.findByRole("alert")).toHaveTextContent("No game with code 482 913. Check the screen.");
    const field = screen.getByLabelText("Game code");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription("No game with code 482 913. Check the screen.");
  });

  it("says to check the Wi-Fi when the server can't be reached", async () => {
    stubFetch(offline);
    render(<PlayerApp />);
    await enterCode();
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the game. Check your Wi-Fi and try again.");
  });

  it.each([
    [{ ...joinable, joinable: false, locked: true }, "The teacher has locked this game."],
    [{ ...joinable, joinable: false, phase: "question" }, "This game has already started and late joining is off."],
    [{ ...joinable, joinable: false, phase: "ended" }, "This game has finished."],
    [{ ...joinable, joinable: false, phase: "podium" }, "This game has finished."],
  ])("explains why a game can't be joined (%#)", async (info, message) => {
    gameLookup(info);
    render(<PlayerApp />);
    await enterCode();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByLabelText("Nickname")).not.toBeInTheDocument();
  });

  it("skips the code screen when the QR link carries the code", async () => {
    gameLookup(joinable);
    window.history.replaceState(null, "", `/play/?c=${CODE}`);
    render(<PlayerApp />);

    expect(await screen.findByRole("heading", { name: "1.3 Circles: warm-up" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nickname")).toHaveFocus();
  });

  it("keeps the digits of a mangled link's code in the box instead of opening a game", async () => {
    const fetch = gameLookup(joinable);
    window.history.replaceState(null, "", "/play/?c=48a29");
    render(<PlayerApp />);
    expect(screen.getByLabelText("Game code")).toHaveValue("4829");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("nickname screen", () => {
  async function reachNickname() {
    gameLookup(joinable);
    render(<PlayerApp />);
    const user = await enterCode();
    await screen.findByLabelText("Nickname");
    return user;
  }

  it("shows the quiz title, moves focus to the nickname box and keeps the code in the address bar", async () => {
    await reachNickname();
    expect(screen.getByRole("heading", { name: "1.3 Circles: warm-up" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nickname")).toHaveFocus();
    expect(window.location.search).toBe(`?c=${CODE}`);
  });

  it("won't join with a blank or spaces-only nickname", async () => {
    const user = await reachNickname();
    expect(screen.getByRole("button", { name: "Join game" })).toBeDisabled();
    await user.type(screen.getByLabelText("Nickname"), "   ");
    expect(screen.getByRole("button", { name: "Join game" })).toBeDisabled();
  });

  it("stops typing at 20 characters", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "Supercalifragilisticexpialidocious");
    expect(screen.getByLabelText("Nickname")).toHaveValue("Supercalifragilistic");
  });

  it("joins with the trimmed nickname and lands in the lobby", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "  Ada  ");
    await user.click(screen.getByRole("button", { name: "Join game" }));

    server.accept();
    expect(server.sent()).toContainEqual({ type: "join", nickname: "Ada" });
    server.send({ type: "welcome", playerId: "p1", token: "seat-token", nickname: "Ada" });
    server.view(aPlayerView({ nickname: "Ada", playerCount: 3 }));

    expect(await screen.findByRole("heading", { name: "You're in!" })).toBeInTheDocument();
    expect(screen.getByText("Look for Ada on the big screen.")).toBeInTheDocument();
    expect(lastNickname.get()).toBe("Ada");
  });

  it("joins with an emoji nickname as typed", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "🦊 Fox 🔥");
    await user.click(screen.getByRole("button", { name: "Join game" }));
    server.accept();
    expect(server.sent()).toContainEqual({ type: "join", nickname: "🦊 Fox 🔥" });
  });

  it("lets a student type as many emoji as the server accepts, counting characters as the server does", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "🦊".repeat(12));
    expect(screen.getByLabelText("Nickname")).toHaveValue("🦊".repeat(12));
    expect(screen.getByText("12/20")).toBeInTheDocument();
  });

  it("stops at 20 characters and shows the count, so a long name isn't cut silently", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "abcdefghijklmnopqrstuvwxyz");
    expect(screen.getByLabelText("Nickname")).toHaveValue("abcdefghijklmnopqrst");
    expect(screen.getByText("20/20")).toBeInTheDocument();
  });

  it("offers last time's nickname", async () => {
    lastNickname.set("Grace");
    await reachNickname();
    expect(screen.getByLabelText("Nickname")).toHaveValue("Grace");
  });

  it("brings the student back to the nickname box with the server's reason when the name is taken", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "Ada");
    await user.click(screen.getByRole("button", { name: "Join game" }));
    server.accept();
    server.send({ type: "join_rejected", reason: "nickname_taken" });

    expect(await screen.findByRole("alert")).toHaveTextContent("Someone already has that nickname. Try another.");
    expect(screen.getByLabelText("Nickname")).toHaveAccessibleDescription("Someone already has that nickname. Try another.");
  });

  it("sends a kicked student to the code screen, not back to the nickname box", async () => {
    const user = await reachNickname();
    await user.type(screen.getByLabelText("Nickname"), "Ada");
    await user.click(screen.getByRole("button", { name: "Join game" }));
    server.accept();
    server.send({ type: "join_rejected", reason: "kicked" });

    expect(await screen.findByRole("alert")).toHaveTextContent("You were removed from this game.");
    expect(screen.getByLabelText("Game code")).toBeInTheDocument();
  });

  it("explains generated nicknames instead of asking for one", async () => {
    gameLookup({ ...joinable, generatedNicknames: true });
    render(<PlayerApp />);
    const user = await enterCode();

    expect(await screen.findByText(/You'll get a fun one when you join/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Nickname")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Join game" }));
    server.accept();
    expect(server.sent()[0]).toMatchObject({ type: "join" });
  });

  it("goes back to the code screen on Different code and clears the code from the address bar", async () => {
    const user = await reachNickname();
    await user.click(screen.getByRole("button", { name: "Different code" }));
    expect(screen.getByLabelText("Game code")).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(""));
  });
});

describe("returning to a game", () => {
  it("resumes a saved seat from the link without asking for a nickname again", async () => {
    playerSeat.set(CODE, { token: "seat-token", nickname: "Ada" });
    window.history.replaceState(null, "", `/play/?c=${CODE}`);
    render(<PlayerApp />);

    server.accept();
    expect(server.sent()).toContainEqual({ type: "resume", token: "seat-token" });
    expect(screen.queryByLabelText("Nickname")).not.toBeInTheDocument();
  });
});
