import { describe, expect, it } from "vitest";
import { ClientMessage, HostCommand, Nickname, SettingsPatch } from "./index";

// The WebSocket contract the server checks every incoming message against (PLAN.md "Contracts").
// A phone is not trusted, so anything malformed must fail here, before it reaches the engine.

const parses = (schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown) => schema.safeParse(value).success;

describe("answers from a phone", () => {
  const answer = (choice: unknown, questionIndex: unknown = 0) => ({ type: "answer", questionIndex, choice });

  it.each([
    ["one pick", [0]],
    ["six picks (the most answers a question can have)", [0, 1, 2, 3, 4, 5]],
  ])("accepts %s", (_label, choice) => {
    expect(parses(ClientMessage, answer(choice))).toBe(true);
  });

  it.each([
    ["no picks", []],
    ["seven picks", [0, 1, 2, 3, 4, 5, 0]],
    ["a negative slot", [-1]],
    ["a fractional slot", [0.5]],
    ["slot 10", [10]],
    ["NaN", [Number.NaN]],
    ["Infinity", [Number.POSITIVE_INFINITY]],
    ["a slot as text", ["0"]],
    ["a single number instead of a list", 0],
  ])("refuses %s", (_label, choice) => {
    expect(parses(ClientMessage, answer(choice))).toBe(false);
  });

  it.each([[-1], [1.5], ["0"], [null]])("refuses question index %j", (questionIndex) => {
    expect(parses(ClientMessage, answer([0], questionIndex))).toBe(false);
  });
});

describe("joining and resuming", () => {
  it("refuses a nickname request longer than 100 characters before the engine sees it", () => {
    expect(parses(ClientMessage, { type: "join", nickname: "a".repeat(100) })).toBe(true);
    expect(parses(ClientMessage, { type: "join", nickname: "a".repeat(101) })).toBe(false);
  });

  it("refuses an empty or oversized resume token", () => {
    expect(parses(ClientMessage, { type: "resume", token: "" })).toBe(false);
    expect(parses(ClientMessage, { type: "resume", token: "t".repeat(201) })).toBe(false);
  });

  it("refuses a message type it does not know", () => {
    expect(parses(ClientMessage, { type: "cheat", points: 9999 })).toBe(false);
  });
});

describe("nicknames the teacher types (rename)", () => {
  it.each([
    ["20 letters", "a".repeat(20), true],
    ["21 letters", "a".repeat(21), false],
    ["20 emoji (counted as 20 characters, not 40)", "🙂".repeat(20), true],
    ["21 emoji", "🙂".repeat(21), false],
    ["only spaces", "   ", false],
    ["Arabic", "مرحبا", true],
  ])("%s → %s", (_label, nickname, ok) => {
    expect(parses(Nickname, nickname)).toBe(ok);
  });
});

describe("teacher commands", () => {
  it("Next, Skip and Reveal now must say which screen they were pressed on", () => {
    for (const kind of ["next", "skip", "reveal_now"]) {
      expect(parses(HostCommand, { kind }), kind).toBe(false);
      expect(parses(HostCommand, { kind, seen: { phase: "question", questionIndex: 0 } }), kind).toBe(true);
    }
  });

  it("refuses a seen screen with a phase that does not exist or an index below -1", () => {
    expect(parses(HostCommand, { kind: "next", seen: { phase: "bonus_round", questionIndex: 0 } })).toBe(false);
    expect(parses(HostCommand, { kind: "next", seen: { phase: "lobby", questionIndex: -2 } })).toBe(false);
  });

  it("refuses kick and rename without a player", () => {
    expect(parses(HostCommand, { kind: "kick", playerId: "" })).toBe(false);
    expect(parses(HostCommand, { kind: "rename", playerId: "", nickname: "Ada" })).toBe(false);
  });
});

describe("settings changes from the lobby", () => {
  it("a patch carries only what it names, so changing one setting never resets the others to defaults", () => {
    expect(SettingsPatch.parse({ autoplay: true })).toEqual({ autoplay: true });
    expect(SettingsPatch.parse({})).toEqual({});
  });

  it("can switch the time-limit override back off", () => {
    expect(SettingsPatch.parse({ timeLimitOverrideSec: null })).toEqual({ timeLimitOverrideSec: null });
  });

  it.each([[{ pointsMultiplier: 6 }], [{ pointsMultiplier: -0.5 }], [{ lobbyCapacity: 0 }], [{ shuffle: true }], [{ autoplay: 1 }]])(
    "refuses %j",
    (patch) => {
      expect(parses(SettingsPatch, patch)).toBe(false);
    },
  );
});
