import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "../lib/client-errors";

// One unexpected render error used to blank the projector or a phone mid-class. The
// boundary shows a calm screen instead, reports the error once, and reloads: a reload is how
// both apps reconnect (the teacher's tab and the student's seat resume from storage).
//
// The automatic reload happens at most once a minute, so an error that recurs on every load
// leaves the screen up with its Reload button instead of reloading in a loop.

const AUTO_RELOAD_MS = 5000;
const AUTO_RELOAD_KEY = "bitblitz:auto-reload-at";
const AUTO_RELOAD_GAP_MS = 60_000;

type Props = { children: ReactNode; reload?: () => void };

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    if (error instanceof Error && info.componentStack && error.stack && !error.stack.includes(info.componentStack)) {
      // The component stack says which screen broke; the JS stack alone often doesn't.
      error.stack = `${error.stack}\nComponent stack:${info.componentStack}`;
    }
    reportError(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return <CrashScreen reload={this.props.reload ?? (() => window.location.reload())} />;
  }
}

function CrashScreen({ reload }: { reload: () => void }) {
  useEffect(() => {
    if (!mayAutoReload()) return;
    const timer = setTimeout(() => {
      markAutoReload();
      reload();
    }, AUTO_RELOAD_MS);
    return () => clearTimeout(timer);
  }, [reload]);

  return (
    <div className="bb-screen flex flex-col items-center justify-center gap-6 px-6 text-center" role="alert">
      <p className="text-2xl font-bold">Something went wrong. Reconnecting…</p>
      <button type="button" className="bb-btn bb-btn-primary" onClick={reload}>
        Reload
      </button>
    </div>
  );
}

function mayAutoReload(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(AUTO_RELOAD_KEY) ?? 0);
    return Date.now() - last > AUTO_RELOAD_GAP_MS;
  } catch {
    return false; // no storage: can't tell a loop from a one-off, so leave it to the button
  }
}

function markAutoReload() {
  try {
    window.sessionStorage.setItem(AUTO_RELOAD_KEY, String(Date.now()));
  } catch {
    // see mayAutoReload
  }
}
