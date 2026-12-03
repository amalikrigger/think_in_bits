import { describe, expect, it } from "vitest";
import { EXPIRY_SAVE_STEP_MS, needsSave } from "./persistence";

describe("when the game room writes to storage", () => {
  const now = 1_000_000;
  const saved = { json: '{"phase":"question"}', expiresAt: now + 6 * 3600_000 };

  it("writes the first time after waking, when it doesn't know what storage holds", () => {
    expect(needsSave(null, saved.json, saved.expiresAt, now)).toBe(true);
  });

  it("does not write when a message changed nothing (rejected answer, refused join, flood)", () => {
    expect(needsSave(saved, saved.json, saved.expiresAt + 1000, now)).toBe(false);
  });

  it("writes when the game state changed", () => {
    expect(needsSave(saved, '{"phase":"reveal"}', saved.expiresAt, now)).toBe(true);
  });

  it("writes the moved expiry only once it has moved a full step", () => {
    expect(needsSave(saved, saved.json, saved.expiresAt + EXPIRY_SAVE_STEP_MS - 1, now)).toBe(false);
    expect(needsSave(saved, saved.json, saved.expiresAt + EXPIRY_SAVE_STEP_MS, now)).toBe(true);
  });

  it("writes when the saved expiry has passed but the game is still in use, so the alarm moves on", () => {
    expect(needsSave(saved, saved.json, saved.expiresAt + 1000, saved.expiresAt)).toBe(true);
  });
});
