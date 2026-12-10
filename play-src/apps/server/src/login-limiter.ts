import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS, reserveLoginAttempt, spendClientLog, type LoginAttempts, type LoginDecision } from "./rate-limit";

/**
 * One instance per client IP: remembers recent failed teacher logins. One more instance,
 * "over-limit-checks", holds the shared budget for addresses already over their own limit.
 * Instances named "client-log:<ip>" count that address's error reports instead (in memory).
 */
export class LoginLimiter extends DurableObject<Env> {
  /** Recent client error reports from this address. Losing it on eviction just refills the budget. */
  private clientLogs: number[] = [];

  async allowClientLog(): Promise<boolean> {
    const { allowed, sentAt } = spendClientLog(this.clientLogs, Date.now());
    this.clientLogs = sentAt;
    return allowed;
  }

  /** Admits an attempt and records it as a failure until `succeed` clears it; one storage round trip, so it is atomic. */
  async reserve(max: number = LOGIN_MAX_FAILURES): Promise<LoginDecision> {
    const now = Date.now();
    const { decision, attempts } = reserveLoginAttempt(await this.attempts(), now, max);
    if (decision.allowed) {
      await this.ctx.storage.put("attempts", attempts);
      // Forget this address once its window has passed, so storage doesn't grow one entry per IP forever.
      await this.ctx.storage.setAlarm(now + LOGIN_WINDOW_MS);
    }
    return decision;
  }

  async succeed(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }

  private async attempts(): Promise<LoginAttempts> {
    return (await this.ctx.storage.get<LoginAttempts>("attempts")) ?? { failures: [] };
  }
}
