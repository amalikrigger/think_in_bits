// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeServer, skipAnimations, type FakeServer } from "../test/fake-server";
import { aHostView, CODE, somePlayers } from "../test/views";
import { GameScreen } from "./GameScreen";

// The projector's lobby, driven through the real GameScreen: the test plays the game server,
// pushes HostViews and reads the host commands the teacher's presses send.

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

let server: FakeServer;

beforeEach(() => {
  skipAnimations();
  server = installFakeServer();
});

afterEach(() => vi.unstubAllGlobals());

function openLobby(overrides: Parameters<typeof aHostView>[0] = {}) {
  render(<GameScreen game={{ code: CODE, hostKey: "host-key" }} onLeave={() => {}} />);
  server.accept();
  server.send({ type: "host_welcome", code: CODE });
  server.view(aHostView(overrides));
}

const playerList = () => within(screen.getByRole("list", { name: "Players" }));

describe("joining details", () => {
  it("authenticates with the host key as soon as the socket opens", () => {
    openLobby();
    expect(server.sent()[0]).toEqual({ type: "host_auth", key: "host-key" });
  });

  it("shows the join address, the code in two groups (read digit by digit) and the quiz title", () => {
    openLobby();
    expect(screen.getByText("Join at")).toBeInTheDocument();
    expect(screen.getByText("482 913")).toHaveAccessibleName("Game code 4 8 2 9 1 3");
    expect(screen.getByText("1.3 Circles: warm-up")).toBeInTheDocument();
  });

  it("draws a QR code that carries the game code", async () => {
    openLobby();
    const qr = await screen.findByRole("img", { name: "QR code that opens the join page" });
    expect(qr.querySelector("svg")).not.toBeNull();
  });
});

describe("player list", () => {
  it("waits for players with Start disabled while the room is empty", () => {
    openLobby({ players: [] });
    expect(screen.getByRole("heading", { name: "0 players" })).toBeInTheDocument();
    expect(screen.getByText("Waiting for players…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start ▶" })).toBeDisabled();
  });

  it("lists every nickname as it arrives, and starts the game", async () => {
    openLobby({ players: somePlayers(1) });
    expect(screen.getByRole("heading", { name: "1 player" })).toBeInTheDocument();
    server.view(aHostView({ players: somePlayers(3) }));

    expect(screen.getByRole("heading", { name: "3 players" })).toBeInTheDocument();
    expect(playerList().getAllByRole("listitem")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Start ▶" }));
    expect(server.commands()).toEqual([{ kind: "start" }]);
  });

  it("lists a full room of 100 players", () => {
    openLobby({ players: somePlayers(100) });
    expect(screen.getByRole("heading", { name: "100 players" })).toBeInTheDocument();
    expect(playerList().getAllByRole("button")).toHaveLength(100);
    expect(playerList().getByRole("button", { name: "Player 100. Manage player" })).toBeInTheDocument();
  });

  it("shows long, emoji and math-looking nicknames as typed", () => {
    const names = ["Supercalifragilistic", "🦊🔥🦊🔥", "$x^2$ fan", "<b>bold</b>"];
    openLobby({ players: somePlayers(4, (i) => ({ nickname: names[i] })) });
    for (const name of names) expect(playerList().getByText(name)).toBeInTheDocument();
  });

  it("marks a player whose phone dropped off as offline", () => {
    openLobby({ players: somePlayers(1, () => ({ nickname: "Ada", connected: false })) });
    expect(playerList().getByRole("button", { name: "Ada (offline). Manage player" })).toBeInTheDocument();
  });

  it("shows that the room is locked", () => {
    openLobby({ players: somePlayers(2), settings: { ...aHostView().settings, locked: true } });
    expect(screen.getByRole("heading", { name: /2 players/ })).toHaveTextContent("Room locked");
    expect(screen.getByRole("button", { name: "🔒 Locked" })).toHaveAttribute("aria-pressed", "true");
  });

  it("starts the game from a presentation clicker once someone has joined", async () => {
    openLobby({ players: [] });
    await userEvent.keyboard("{ArrowRight}");
    expect(server.commands()).toEqual([]);
    server.view(aHostView({ players: somePlayers(1) }));
    await userEvent.keyboard("{PageDown}");
    expect(server.commands()).toEqual([{ kind: "start" }]);
  });
});

describe("managing a player", () => {
  it("removes a player only after a second, confirming tap", async () => {
    openLobby({ players: somePlayers(2, (i) => ({ id: `p${i}`, nickname: i ? "Rude Name" : "Ada" })) });
    await userEvent.click(playerList().getByRole("button", { name: "Rude Name. Manage player" }));
    const manage = screen.getByRole("group", { name: "Manage Rude Name" });
    await userEvent.click(within(manage).getByRole("button", { name: "Remove" }));

    const confirm = screen.getByRole("group", { name: "Remove Rude Name?" });
    expect(server.commands()).toEqual([]);
    await userEvent.click(within(confirm).getByRole("button", { name: "Remove" }));
    expect(server.commands()).toEqual([{ kind: "kick", playerId: "p1" }]);
  });

  it("can back out of removing", async () => {
    openLobby({ players: somePlayers(1, () => ({ nickname: "Ada" })) });
    await userEvent.click(playerList().getByRole("button", { name: "Ada. Manage player" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByRole("group", { name: "Manage Ada" })).toBeInTheDocument();
    expect(server.commands()).toEqual([]);
  });

  it("renames a player from a focused box, trimming the new name", async () => {
    openLobby({ players: somePlayers(1, () => ({ id: "p9", nickname: "Rude Name" })) });
    await userEvent.click(playerList().getByRole("button", { name: "Rude Name. Manage player" }));
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));

    const field = screen.getByLabelText("New nickname for Rude Name");
    expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.type(field, "  Fox {Enter}");
    expect(server.commands()).toEqual([{ kind: "rename", playerId: "p9", nickname: "Fox" }]);
  });
});

describe("cancelling the game from the lobby", () => {
  it("asks first, then ends the game and leaves", async () => {
    const onLeave = vi.fn();
    render(<GameScreen game={{ code: CODE, hostKey: "host-key" }} onLeave={onLeave} />);
    server.accept();
    server.view(aHostView());

    await userEvent.click(screen.getByRole("button", { name: "Cancel game" }));
    expect(screen.getByText("Cancel this game?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(onLeave).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Cancel game" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel game" }));
    expect(server.commands()).toEqual([{ kind: "end" }]);
    expect(onLeave).toHaveBeenCalled();
  });
});
