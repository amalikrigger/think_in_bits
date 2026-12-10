import { reportClientError } from "./api";
import { codeFromSearch } from "./code-in-url";
import { hostSession } from "./storage";

// Errors nobody sees are errors nobody fixes: a blank projector or phone mid-class used to
// leave no trace. The error boundary and these window handlers send each error to the
// server's class log (C7), with the page's role and game code but never a nickname.
// reportClientError caps a page load at 5 reports, shared by both.

export type ErrorContext = { role: "host" | "player"; code: string | null };

/** Which app this page is, and the game it has open: the teacher's tab remembers it, a student's is in the address (?c=). */
export function errorContext(): ErrorContext {
  if (window.location.hash === "#host") return { role: "host", code: hostSession.game()?.code ?? null };
  return { role: "player", code: codeFromSearch(window.location.search) };
}

/**
 * Reports anything thrown (an Error, a string, a rejected value). Returns whether it was sent.
 * Other thrown values are named by type only: an object could hold a student's nickname.
 */
export function reportError(error: unknown): boolean {
  const { role, code } = errorContext();
  const message = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === "string" ? error : `Non-Error thrown (${typeof error})`;
  return reportClientError({ role, code, message, stack: error instanceof Error ? (error.stack ?? null) : null });
}

// Browser noise with nothing to act on: a cross-origin script's hidden error, and Chrome's
// harmless ResizeObserver warning. Reporting them would spend the page's 5 reports.
const NOISE = /^(Script error\.?|ResizeObserver loop)/;

/** Adds the window `error` and `unhandledrejection` handlers. Returns a function that removes them. */
export function installGlobalErrorHandlers(): () => void {
  const onError = (event: ErrorEvent) => {
    if (NOISE.test(event.message ?? "")) return;
    reportError(event.error ?? event.message);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    reportError(event.reason);
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
