// When the GameRoom must write its state, as a pure function so it is testable without a runtime.

/** The idle-expiry clock is saved at most this often: on its own it is not worth a write per message. */
export const EXPIRY_SAVE_STEP_MS = 5 * 60 * 1000;

export type SavedSnapshot = { json: string; expiresAt: number } | null;

/**
 * True when storage would differ from memory in a way that matters. A message that changes
 * nothing (a rejected answer, a refused join, a repeated command) must cost no write, or one
 * student could spend the free plan's daily writes and freeze every game until midnight UTC.
 * The alarm follows the saved expiry, so once that passes while the game is in use, save again.
 */
export function needsSave(saved: SavedSnapshot, json: string, expiresAt: number, now: number): boolean {
  if (!saved) return true;
  if (json !== saved.json) return true;
  return expiresAt - saved.expiresAt >= EXPIRY_SAVE_STEP_MS || saved.expiresAt <= now;
}
