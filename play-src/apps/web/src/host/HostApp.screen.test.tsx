// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hostSession } from "../lib/storage";
import { installFakeServer, json, offline, skipAnimations, stubFetch } from "../test/fake-server";
import { CODE } from "../test/views";
import { HostApp } from "./HostApp";

// The teacher's way in: passphrase, then the upload screen, then the game. The game server's
// HTTP routes are stubbed at fetch.

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

beforeEach(() => {
  skipAnimations();
  installFakeServer();
});

afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

async function logIn(passphrase: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Passphrase"), passphrase);
  await user.click(screen.getByRole("button", { name: "Log in" }));
  return user;
}

describe("login", () => {
  it("focuses the passphrase box and keeps Log in disabled until something is typed", () => {
    stubFetch(() => json({}));
    render(<HostApp />);
    expect(screen.getByLabelText("Passphrase")).toHaveFocus();
    expect(screen.getByLabelText("Passphrase")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Log in" })).toBeDisabled();
  });

  it("can show the passphrase while typing it", async () => {
    stubFetch(() => json({}));
    render(<HostApp />);
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByLabelText("Passphrase")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the server's message for a wrong passphrase and ties it to the field", async () => {
    stubFetch(() => json({ error: "That passphrase isn't right." }, 401));
    render(<HostApp />);
    await logIn("wrong");

    expect(await screen.findByRole("alert")).toHaveTextContent("That passphrase isn't right.");
    expect(screen.getByLabelText("Passphrase")).toHaveAccessibleDescription("That passphrase isn't right.");
    expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
  });

  it("tells the teacher how long to wait after too many tries", async () => {
    stubFetch(() => json({ error: "rate limited" }, 429, { "Retry-After": "90" }));
    render(<HostApp />);
    await logIn("guess");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries. Wait about 2 minutes.");
  });

  it("says when the game server can't be reached", async () => {
    stubFetch(offline);
    render(<HostApp />);
    await logIn("anything");
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the game server. Is it running?");
  });

  it("moves on to the upload screen after a good passphrase", async () => {
    stubFetch(() => json({ token: "host-token", expiresAt: Date.now() + 3_600_000 }));
    render(<HostApp />);
    await logIn("correct horse");
    expect(await screen.findByRole("heading", { name: "Upload a quiz" })).toBeInTheDocument();
  });

  it("explains an expired login instead of silently asking again", () => {
    hostSession.setToken({ token: "old", expiresAt: Date.now() - 1000 });
    render(<HostApp />);
    expect(screen.getByRole("status")).toHaveTextContent("Your login has expired. Please log in again.");
  });

  it("sends the teacher back to log in, with a reason, when the server rejects the token at Create game", async () => {
    hostSession.setToken({ token: "revoked", expiresAt: Date.now() + 3_600_000 });
    stubFetch(() => json({ error: "Log in again." }, 401));
    render(<HostApp />);
    await userEvent.click(screen.getByRole("button", { name: "smoke-test" }));
    await userEvent.click(screen.getByRole("button", { name: "Create game" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Your login has expired. Please log in again, then create the game.");
    expect(screen.getByLabelText("Passphrase")).toBeInTheDocument();
  });
});

describe("refreshing the projector tab", () => {
  it("goes straight back to the running game", () => {
    hostSession.setGame({ code: CODE, hostKey: "host-key" });
    render(<HostApp />);
    expect(screen.getByText("Connecting to game 482 913…")).toBeInTheDocument();
  });
});
