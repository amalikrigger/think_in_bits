// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FINAL_TICKS, sfxCues, useGameSfx, type SfxMoment } from "./sfx";

const at = (over: Partial<SfxMoment>): SfxMoment => ({ phase: "lobby", questionIndex: -1, playerCount: 0, secondsLeft: null, paused: false, ...over });

describe("sfxCues", () => {
  it("plays nothing for the first screen", () => {
    expect(sfxCues(null, at({ phase: "question", questionIndex: 0, secondsLeft: 3 }))).toEqual([]);
  });

  it("pops when a player joins the lobby, not when one leaves", () => {
    expect(sfxCues(at({ playerCount: 3 }), at({ playerCount: 4 }))).toEqual(["join"]);
    expect(sfxCues(at({ playerCount: 4 }), at({ playerCount: 3 }))).toEqual([]);
  });

  it("marks each change of screen with its own sound", () => {
    expect(sfxCues(at({}), at({ phase: "countdown", questionIndex: 0, secondsLeft: 3 }))).toEqual(["tick"]);
    expect(sfxCues(at({ phase: "countdown", questionIndex: 0 }), at({ phase: "question", questionIndex: 0, secondsLeft: 20 }))).toEqual(["go"]);
    expect(sfxCues(at({ phase: "question", questionIndex: 0 }), at({ phase: "reveal", questionIndex: 0 }))).toEqual(["reveal"]);
    expect(sfxCues(at({ phase: "reveal", questionIndex: 8 }), at({ phase: "podium", questionIndex: 8 }))).toEqual(["fanfare"]);
    expect(sfxCues(at({ phase: "reveal", questionIndex: 0 }), at({ phase: "leaderboard", questionIndex: 0 }))).toEqual([]);
  });

  it("ticks every second of the countdown", () => {
    const c = (s: number) => at({ phase: "countdown", questionIndex: 1, secondsLeft: s });
    expect(sfxCues(c(3), c(2))).toEqual(["tick"]);
    expect(sfxCues(c(2), c(1))).toEqual(["tick"]);
    expect(sfxCues(c(1), c(0))).toEqual([]);
  });

  it(`ticks only in the last ${FINAL_TICKS} seconds of a question`, () => {
    const q = (s: number) => at({ phase: "question", questionIndex: 1, secondsLeft: s });
    expect(sfxCues(q(7), q(6))).toEqual([]);
    expect(sfxCues(q(6), q(5))).toEqual(["tick"]);
    expect(sfxCues(q(2), q(1))).toEqual(["tick"]);
    expect(sfxCues(q(5), q(5))).toEqual([]);
  });

  it("stays quiet while paused", () => {
    const q = (s: number, paused: boolean) => at({ phase: "question", questionIndex: 1, secondsLeft: s, paused });
    expect(sfxCues(q(3, false), q(2, true))).toEqual([]);
  });
});

describe("useGameSfx", () => {
  it("plays the cues while sound is on, and nothing while it is off", () => {
    const played = vi.fn();
    const { rerender } = renderHook(({ moment, on }) => useGameSfx(moment, on, played), {
      initialProps: { moment: at({ playerCount: 1 }), on: true },
    });
    rerender({ moment: at({ playerCount: 2 }), on: true });
    expect(played).toHaveBeenCalledWith("join");
    played.mockClear();
    rerender({ moment: at({ playerCount: 3 }), on: false });
    expect(played).not.toHaveBeenCalled();
  });

  it("never lets a failing audio device break the projector", () => {
    const { rerender } = renderHook(({ moment }) => useGameSfx(moment, true, () => { throw new Error("no audio"); }), {
      initialProps: { moment: at({ playerCount: 1 }) },
    });
    expect(() => rerender({ moment: at({ playerCount: 2 }) })).not.toThrow();
  });
});
