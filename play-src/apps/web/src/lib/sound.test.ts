import { describe, expect, it } from "vitest";
import { builtInTrack, musicSource } from "./sound";

const url = (file: string) => `https://server/media/${file}`;
const builtIn = (slot: string) => `/play/assets/${slot}-built-in.mp3`;

describe("musicSource", () => {
  it("plays the quiz's own uploaded track first", () => {
    expect(musicSource("lobby", { lobby: "mine.mp3" }, ["mine.mp3"], url, builtIn)).toBe("https://server/media/mine.mp3");
  });

  it("falls back to the built-in track when the quiz names none (class feedback, 9 Dec 2026)", () => {
    expect(musicSource("question", null, [], url, builtIn)).toBe("/play/assets/question-built-in.mp3");
    expect(musicSource("podium", { lobby: "mine.mp3" }, ["mine.mp3"], url, builtIn)).toBe("/play/assets/podium-built-in.mp3");
  });

  it("falls back to the built-in track when the named file was never uploaded", () => {
    expect(musicSource("lobby", { lobby: "missing.mp3" }, [], url, builtIn)).toBe("/play/assets/lobby-built-in.mp3");
  });

  it("is silent on screens without a music slot, or when no track exists", () => {
    expect(musicSource(undefined, null, [], url, builtIn)).toBeNull();
    expect(musicSource("lobby", null, [], url, () => null)).toBeNull();
  });
});

describe("builtInTrack", () => {
  // The real bundled tracks (chosen 11 Dec 2026; see assets/music/CREDITS.md): every slot has one.
  it("ships a built-in track for every music slot", () => {
    for (const slot of ["lobby", "question", "podium"] as const) expect(builtInTrack(slot)).toMatch(/\.mp3/);
  });

  it("finds a slot's bundled file by name", () => {
    const tracks = { "../assets/music/lobby.mp3": "/play/assets/lobby-abc.mp3", "../assets/music/podium.mp3": "/play/assets/podium-def.mp3" };
    expect(builtInTrack("lobby", tracks)).toBe("/play/assets/lobby-abc.mp3");
    expect(builtInTrack("question", tracks)).toBeNull();
  });
});
