import { useEffect, useState } from "react";
import { fetchGameInfo } from "../lib/api";
import { spacedCode } from "../lib/format";
import { hostSession, lastHostGame, type HostGame, type SavedHostGame } from "../lib/storage";
import { GameScreen } from "./GameScreen";
import { LoginScreen } from "./LoginScreen";
import { UploadScreen } from "./UploadScreen";

// Teacher flow: log in → upload a quiz → run the game. A refresh mid-game returns
// straight to the game, because the tab remembers the game code and host key. A closed
// tab loses that, so the game is also kept in localStorage and offered back after login.

export function HostApp() {
  const [token, setToken] = useState(() => {
    const saved = hostSession.token();
    return saved && saved.expiresAt > Date.now() ? saved.token : null;
  });
  const [game, setGame] = useState<HostGame | null>(() => {
    const restored = hostSession.game();
    // A game restored from this tab is kept beyond it too, in case the tab is closed later.
    if (restored && lastHostGame.get()?.code !== restored.code) {
      lastHostGame.set({ code: restored.code, hostKey: restored.hostKey, title: restored.title ?? "", savedAt: Date.now() });
    }
    return restored;
  });
  const [loginMessage, setLoginMessage] = useState<string | null>(() => {
    const saved = hostSession.token();
    return saved && saved.expiresAt <= Date.now() ? "Your login has expired. Please log in again." : null;
  });

  function open(next: HostGame) {
    hostSession.setGame(next);
    lastHostGame.set({ code: next.code, hostKey: next.hostKey, title: next.title ?? "", savedAt: Date.now() });
    setGame(next);
  }

  if (game) {
    return (
      <GameScreen
        game={game}
        onLeave={() => {
          hostSession.setGame(null);
          lastHostGame.set(null);
          setGame(null);
        }}
      />
    );
  }

  if (!token) {
    return (
      <LoginScreen
        message={loginMessage}
        onLoggedIn={(value) => {
          hostSession.setToken(value);
          setToken(value.token);
          setLoginMessage(null);
        }}
      />
    );
  }

  return (
    <UploadScreen
      token={token}
      resume={<ResumeGame onResume={(saved) => open({ code: saved.code, hostKey: saved.hostKey, title: saved.title })} />}
      onLoggedOut={() => {
        hostSession.setToken(null);
        setToken(null);
        setLoginMessage("Your login has expired. Please log in again, then create the game.");
      }}
      onCreated={open}
    />
  );
}

/** Offers the game this browser was running, if the server still has it. */
function ResumeGame({ onResume }: { onResume: (saved: SavedHostGame) => void }) {
  const [saved, setSaved] = useState<SavedHostGame | null>(null);

  useEffect(() => {
    const candidate = lastHostGame.get();
    if (!candidate) return;
    let cancelled = false;
    fetchGameInfo(candidate.code)
      .then((info) => {
        if (cancelled) return;
        // An ended game has nothing to resume, and its host key should not linger on a shared computer.
        if (info.exists && info.phase !== "ended") setSaved({ ...candidate, title: candidate.title || info.title });
        else lastHostGame.set(null);
      })
      // No Wi-Fi: keep the saved game for next time, but don't offer what can't be checked.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!saved) return null;
  return (
    <div className="bb-card mb-6 flex flex-wrap items-center gap-3 border border-primary/40 p-5">
      <p className="min-w-0 flex-1 text-muted">You have a game still running in this browser.</p>
      <button type="button" className="bb-btn bb-btn-primary" onClick={() => onResume(saved)}>
        Resume game {spacedCode(saved.code)}
        {saved.title ? ` (${saved.title})` : ""}
      </button>
      <button
        type="button"
        className="bb-btn bb-btn-quiet"
        onClick={() => {
          lastHostGame.set(null);
          setSaved(null);
        }}
      >
        Forget it
      </button>
    </div>
  );
}
