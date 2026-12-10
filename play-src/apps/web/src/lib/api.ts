import type { QuizProblem } from "@bitblitz/schema";
import { hostDevice } from "./storage";

// HTTP calls to the game server. In dev, Vite proxies /api to wrangler on :8787, so the
// default base is same-origin. A deployed build sets VITE_API_BASE to the workers.dev URL.
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? "";

export function wsUrl(code: string): string {
  const base = API_BASE || window.location.origin;
  return `${base.replace(/^http/, "ws")}/api/games/${code}/ws`;
}

export type GameInfo =
  | { exists: false }
  | { exists: true; title: string; phase: string; joinable: boolean; locked: boolean; generatedNicknames: boolean };

/**
 * `exists: false` means the server answered and has no such game. A network failure or a
 * server error throws instead, so callers can tell "wrong code" from "no Wi-Fi".
 */
export async function fetchGameInfo(code: string): Promise<GameInfo> {
  const response = await fetch(`${API_BASE}/api/games/${code}`);
  if (response.status === 404) return { exists: false };
  if (!response.ok) throw new Error(`game info unavailable (${response.status})`);
  return (await response.json()) as GameInfo;
}

export type LoginResult = { ok: true; token: string; expiresAt: number } | { ok: false; message: string };

export async function hostLogin(passphrase: string): Promise<LoginResult> {
  try {
    const device = hostDevice.get();
    const response = await fetch(`${API_BASE}/api/host/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(device ? { "X-Host-Device": device } : {}) },
      body: JSON.stringify({ passphrase }),
    });
    const body = (await response.json().catch(() => ({}))) as { token?: string; expiresAt?: number; device?: string; error?: string };
    if (response.ok && body.token) {
      if (body.device) hostDevice.set(body.device);
      return { ok: true, token: body.token, expiresAt: body.expiresAt ?? 0 };
    }
    if (response.status === 429) {
      const minutes = Math.ceil(Number(response.headers.get("Retry-After") ?? 600) / 60);
      return { ok: false, message: `Too many tries. Wait about ${minutes} minute${minutes === 1 ? "" : "s"}.` };
    }
    return { ok: false, message: body.error ? capitalise(body.error) : `Login failed (${response.status}).` };
  } catch {
    return { ok: false, message: "Can't reach the game server. Is it running?" };
  }
}

// Some server messages start lowercase; on screen they begin a sentence.
const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export type CreateResult =
  | { ok: true; code: string; hostKey: string }
  | { ok: false; message: string; problems?: QuizProblem[]; loggedOut?: boolean };

export async function createGame(token: string, quiz: unknown): Promise<CreateResult> {
  try {
    const response = await fetch(`${API_BASE}/api/games`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ quiz }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      hostKey?: string;
      error?: string;
      problems?: QuizProblem[];
    };
    if (response.status === 201 && body.code && body.hostKey) return { ok: true, code: body.code, hostKey: body.hostKey };
    return {
      ok: false,
      message: body.error ?? `Couldn't create the game (${response.status}).`,
      problems: body.problems,
      loggedOut: response.status === 401,
    };
  } catch {
    return { ok: false, message: "Can't reach the game server. Is it running?" };
  }
}

/** Never throws: a failed upload is reported, the game still runs with the image's alt text. */
export async function uploadMedia(code: string, hostKey: string, file: File): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE}/api/games/${code}/media/${encodeURIComponent(file.name)}`, {
      method: "PUT",
      headers: { "X-Host-Key": hostKey, "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function mediaUrl(code: string, src: string): string {
  // Absolute URLs are used as-is; bare file names point at the game's uploaded media.
  if (/^https?:\/\//.test(src)) return src;
  return `${API_BASE}/api/games/${code}/media/${encodeURIComponent(src)}`;
}

export async function downloadResults(code: string, hostKey: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/games/${code}/results.csv`, { headers: { "X-Host-Key": hostKey } });
  if (!response.ok) throw new Error(`results unavailable (${response.status})`);
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement("a"), { href: url, download: `bitblitz-${code}-results.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking synchronously cancels the download in Safari; give the browser a moment to start it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------- client error log (POST /api/client-log) ----------

export type ClientErrorReport = {
  role: "host" | "player";
  /** The game's 6-digit code, when one is open. Anything else is left out. */
  code?: string | null;
  message: string;
  stack?: string | null;
  path?: string;
};

/** Reports a page makes at most, so an error in a render loop can't flood the server log. */
export const CLIENT_ERROR_BUDGET = 5;
let clientErrorsSent = 0;

/**
 * Sends one error to the server log. Never throws and never waits: reporting must not be
 * able to cause a second error. The first CLIENT_ERROR_BUDGET reports of a page load are
 * sent; later ones are dropped. Returns whether this one was sent.
 */
export function reportClientError(report: ClientErrorReport): boolean {
  if (clientErrorsSent >= CLIENT_ERROR_BUDGET) return false;
  clientErrorsSent++;
  // Trimmed to the server's limits, so a long stack is still logged rather than rejected.
  const body: Record<string, string> = { role: report.role, message: report.message.slice(0, 500) || "(no message)" };
  if (report.code && /^\d{6}$/.test(report.code)) body.code = report.code;
  if (report.stack) body.stack = report.stack.slice(0, 2000);
  body.path = (report.path ?? window.location.pathname).slice(0, 200);
  try {
    // keepalive: the report still goes out if the error boundary's reload follows at once.
    void fetch(`${API_BASE}/api/client-log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // fetch itself missing or throwing synchronously: nothing more to do
  }
  return true;
}

/** Test seam: a fresh page load's reporting budget. */
export function resetClientErrorBudget(): void {
  clientErrorsSent = 0;
}
