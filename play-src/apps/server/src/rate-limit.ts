// Throttling rules as pure functions, so they are testable without a runtime.
// The LoginLimiter Durable Object (one per client IP) persists the login state; the
// GameRoom keeps a per-connection message budget in memory.

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 10 * 60 * 1000;
/**
 * Passphrase checks allowed per window, for all over-limit addresses together. A school puts
 * the teacher and every student behind one IP, so an IP over its limit still gets its passphrase
 * checked (a correct one gets in), but these extra checks share this one small budget.
 */
export const LOGIN_OVERFLOW_MAX = 30;

export type LoginAttempts = { failures: number[] };

export type LoginDecision = { allowed: true } | { allowed: false; retryAfterSec: number };

export function decideLogin(attempts: LoginAttempts, now: number, max = LOGIN_MAX_FAILURES): LoginDecision {
  const recent = attempts.failures.filter((t) => now - t < LOGIN_WINDOW_MS);
  if (recent.length < max) return { allowed: true };
  const oldest = Math.min(...recent);
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - now) / 1000)) };
}

export function recordFailure(attempts: LoginAttempts, now: number): LoginAttempts {
  return { failures: [...attempts.failures.filter((t) => now - t < LOGIN_WINDOW_MS), now] };
}

/**
 * Decides, and if allowed counts the attempt as a failure straight away. Checking first and
 * recording the failure only after the slow passphrase check would let a burst of parallel
 * requests all pass the check with zero failures on record. A success clears the record.
 */
export function reserveLoginAttempt(attempts: LoginAttempts, now: number, max = LOGIN_MAX_FAILURES): { decision: LoginDecision; attempts: LoginAttempts } {
  const decision = decideLogin(attempts, now, max);
  return { decision, attempts: decision.allowed ? recordFailure(attempts, now) : attempts };
}

// Per-WebSocket message budget: a token bucket. A real client sends a handful of messages
// per question (an answer, a few pongs); anything far beyond that is a bug or a flood, and
// every message costs the room a full engine step and a storage write.
export const SOCKET_BURST = 30;
export const SOCKET_REFILL_PER_SEC = 10;

export type MessageBudget = { tokens: number; at: number };

export function spendMessage(budget: MessageBudget | undefined, now: number): { allowed: boolean; budget: MessageBudget } {
  const previous = budget ?? { tokens: SOCKET_BURST, at: now };
  const refilled = Math.min(SOCKET_BURST, previous.tokens + (Math.max(0, now - previous.at) / 1000) * SOCKET_REFILL_PER_SEC);
  if (refilled < 1) return { allowed: false, budget: { tokens: refilled, at: now } };
  return { allowed: true, budget: { tokens: refilled - 1, at: now } };
}

// Client error reports (POST /api/client-log): a crashing page may report in a loop, so each
// address gets a small sliding window. Counted in memory only: a report must not cost a write.
export const CLIENT_LOG_MAX = 20;
export const CLIENT_LOG_WINDOW_MS = 60 * 1000;

export function spendClientLog(sentAt: number[], now: number): { allowed: boolean; sentAt: number[] } {
  const recent = sentAt.filter((t) => now - t < CLIENT_LOG_WINDOW_MS);
  if (recent.length >= CLIENT_LOG_MAX) return { allowed: false, sentAt: recent };
  return { allowed: true, sentAt: [...recent, now] };
}
