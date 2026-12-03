// @vitest-environment jsdom
import { defaultSettings, type HostCommand, type QuizSettings } from "@bitblitz/schema";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "./SettingsPanel";

// Lobby settings. Every change is a command to the server; the panel shows whatever
// settings the server sends back, so these tests check the commands a press produces.

function renderSettings(overrides: Partial<QuizSettings> = {}) {
  const command = vi.fn<(c: HostCommand) => void>();
  render(<SettingsPanel settings={{ ...defaultSettings(), ...overrides }} command={command} />);
  const patches = () => command.mock.calls.map(([c]) => (c.kind === "update_settings" ? c.patch : c));
  return { patches };
}

describe("settings panel", () => {
  it("is a labelled region of named groups", () => {
    renderSettings();
    expect(screen.getByRole("region", { name: "Game settings" })).toBeInTheDocument();
    for (const group of ["Pacing", "Scoring", "Students", "Order", "Sound", "Timing", "Room"]) {
      expect(screen.getByRole("group", { name: group })).toBeInTheDocument();
    }
  });

  it("shows each switch's state and sends the flipped value", async () => {
    const { patches } = renderSettings({ lateJoin: true, autoplay: false });
    const lateJoin = screen.getByRole("switch", { name: "Allow late joining" });
    expect(lateJoin).toBeChecked();
    expect(screen.getByRole("switch", { name: /Autoplay/ })).not.toBeChecked();

    await userEvent.click(lateJoin);
    expect(patches()).toEqual([{ lateJoin: false }]);
  });

  it("can be operated from the keyboard", async () => {
    const { patches } = renderSettings({ showAnswersOnDevice: true });
    screen.getByRole("switch", { name: /Show answer text on devices/ }).focus();
    await userEvent.keyboard(" ");
    expect(patches()).toEqual([{ showAnswersOnDevice: false }]);
  });

  it("commits a typed number on Enter, clamped to the allowed range", async () => {
    const { patches } = renderSettings({ revealSec: 6 });
    const reveal = screen.getByRole("textbox", { name: /^Reveal/ });
    await userEvent.clear(reveal);
    await userEvent.type(reveal, "15{Enter}");
    await userEvent.clear(reveal);
    await userEvent.type(reveal, "999{Enter}");
    expect(patches()).toEqual([{ revealSec: 15 }, { revealSec: 60 }]);
  });

  it("ignores a blank or nonsense number instead of sending it", async () => {
    const { patches } = renderSettings({ leaderboardSec: 6 });
    const field = screen.getByRole("textbox", { name: /^Leaderboard\s*2–60/ });
    await userEvent.clear(field);
    await userEvent.tab();
    await userEvent.type(field, "abc{Enter}");
    expect(patches()).toEqual([]);
  });

  it("steps numbers with − and +, disabling each at its limit", async () => {
    const { patches } = renderSettings({ pointsMultiplier: 5 });
    expect(screen.getByRole("button", { name: "Increase Points multiplier" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Decrease Points multiplier" }));
    expect(patches()).toEqual([{ pointsMultiplier: 4.5 }]);
  });

  it("only shows seconds per question once a shared time limit is switched on", async () => {
    const { patches } = renderSettings({ timeLimitOverrideSec: null });
    expect(screen.queryByRole("textbox", { name: /Seconds per question/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: /Same time limit for every question/ }));
    expect(patches()).toEqual([{ timeLimitOverrideSec: 20 }]);
  });

  it("shows team size and scoring only when teams are on, and keeps the other team settings when changing one", async () => {
    const teams = { enabled: true, size: 4, scoring: "average" as const };
    const { patches } = renderSettings({ teams });
    await userEvent.click(screen.getByRole("button", { name: "Increase Team size" }));
    expect(patches()).toEqual([{ teams: { ...teams, size: 5 } }]);
  });
});
