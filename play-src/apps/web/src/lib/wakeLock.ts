import { useEffect } from "react";

// Keeps a phone's screen on while a game is running. iPhones lock after 30 s by default, and
// a locked phone drops its socket in the middle of a long calculation question.
// The browser releases the lock by itself whenever the page is hidden, so it is asked for
// again each time the page becomes visible. Browsers without the API (older Safari) and
// refusals (battery saver) are ignored: the game works the same, the screen just may sleep.

type Sentinel = { release(): Promise<void>; readonly released?: boolean };
type WakeLockApi = { request(type: "screen"): Promise<Sentinel> };

function wakeLockApi(): WakeLockApi | null {
  if (typeof navigator === "undefined") return null;
  const api = (navigator as { wakeLock?: Partial<WakeLockApi> }).wakeLock;
  return api && typeof api.request === "function" ? (api as WakeLockApi) : null;
}

export function useWakeLock(active: boolean) {
  useEffect(() => {
    const api = wakeLockApi();
    if (!active || !api) return;
    let sentinel: Sentinel | null = null;
    let requesting = false;
    let cancelled = false;

    const request = async () => {
      if (cancelled || requesting || document.visibilityState !== "visible") return;
      if (sentinel && !sentinel.released) return;
      requesting = true;
      try {
        const next = await api.request("screen");
        if (cancelled) void next.release().catch(() => undefined);
        else sentinel = next;
      } catch {
        // Not allowed right now (battery saver, not visible): the screen may sleep, nothing more.
      } finally {
        requesting = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void request();
    };

    void request();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      const held = sentinel;
      sentinel = null;
      if (held && !held.released) void held.release().catch(() => undefined);
    };
  }, [active]);
}
