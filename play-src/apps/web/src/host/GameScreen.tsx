import { REJECTION_TEXT, type HostCommand, type HostView, type ServerMessage } from "@bitblitz/schema";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BrandBar, ConnectionBadge } from "../components/BrandBar";
import { Leaderboard } from "../components/Leaderboard";
import { preloadMath } from "../components/MathText";
import { CenteredCard, Screen } from "../components/Screen";
import { spacedCode } from "../lib/format";
import { fullscreenSupported, toggleFullscreen, useIsFullscreen } from "../lib/fullscreen";
import { useGameSfx } from "../lib/sfx";
import { useSound } from "../lib/sound";
import { lastHostGame, type HostGame } from "../lib/storage";
import { useCountdown, useGameSocket } from "../lib/useGameSocket";
import { Lobby } from "./Lobby";
import { PlayersPanel } from "./PlayersPanel";
import { Results } from "./Results";
import { RoomStrip } from "./RoomStrip";
import { Stage } from "./Stage";

// The projector screen. Everything shown comes from the server's HostView; this
// component only renders it and turns button presses into host commands.

export function GameScreen({ game, onLeave }: { game: HostGame; onLeave: () => void }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [answered, setAnswered] = useState<{ count: number; total: number } | null>(null);
  const [uploaded, setUploaded] = useState<string[]>([]);

  const onMessage = useCallback((message: ServerMessage) => {
    if (message.type === "command_rejected") setNotice(REJECTION_TEXT[message.reason]);
    if (message.type === "media") setUploaded(message.names);
    if (message.type === "answer_progress") setAnswered({ count: message.count, total: message.total });
    if (message.type === "view" && message.view.role === "host") setAnswered(message.view.answered);
  }, []);

  const { status, view, send, reconnect, stopReason } = useGameSocket<HostView>({
    code: game.code,
    role: "host",
    hello: () => ({ type: "host_auth", key: game.hostKey }),
    onMessage,
  });

  // Once the game has ended there is nothing to resume: don't leave its host key on the computer.
  const ended = view?.phase === "ended";
  useEffect(() => {
    if (ended && lastHostGame.get()?.code === game.code) lastHostGame.set(null);
  }, [ended, game.code]);

  const command = useCallback(
    (c: HostCommand) => {
      if (!send({ type: "command", command: c })) setNotice("Not connected to the game yet. Hold on…");
    },
    [send],
  );
  useSound(game.code, view?.phase ?? null, view?.music ?? null, uploaded, view?.settings.sound ?? false, view?.settings.music ?? false);
  const clock = useCountdown(view?.timer ?? null, view?.paused ?? false);
  useGameSfx(
    {
      phase: view?.phase ?? null,
      questionIndex: view?.questionIndex ?? -1,
      playerCount: view?.players.length ?? 0,
      secondsLeft: clock ? Math.ceil(clock.msRemaining / 1000) : null,
      paused: view?.paused ?? false,
    },
    view?.settings.sound ?? false,
  );

  useEffect(() => {
    void preloadMath();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (status === "stopped") {
    return (
      <Screen header={<BrandBar />}>
        <CenteredCard className="max-w-md text-center">
          <p className="mb-6 text-2xl font-bold">{stopReason}</p>
          <button type="button" className="bb-btn bb-btn-primary" onClick={onLeave}>
            Start a new game
          </button>
        </CenteredCard>
      </Screen>
    );
  }
  if (!view) {
    return (
      <Screen header={<BrandBar right={<ConnectionBadge status={status} />} />}>
        <CenteredCard className="max-w-md text-center">
          <p className="mb-2 text-xl font-semibold">Connecting to game {spacedCode(game.code)}…</p>
          {status === "reconnecting" && <p className="mb-4 text-muted">Can't reach the game server yet. We'll keep trying.</p>}
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <button type="button" className="bb-btn bb-btn-ghost" onClick={reconnect}>
              Try again now
            </button>
            <button type="button" className="bb-btn bb-btn-quiet" onClick={onLeave}>
              Back to upload
            </button>
          </div>
        </CenteredCard>
      </Screen>
    );
  }

  return (
    <Screen
      header={
        <BrandBar
          compact
          right={
            <>
              <ConnectionBadge status={status} />
              {view.settings.locked && view.phase !== "lobby" && view.phase !== "ended" && (
                <span className="rounded-full bg-coral/20 px-3 py-1 text-sm font-bold text-coral">🔒 Room locked</span>
              )}
              {view.phase !== "lobby" && (
                <span className="hidden rounded-full bg-white/10 px-3 py-1 font-mono text-sm font-bold sm:inline">
                  <span className="sr-only">Game code </span>
                  {spacedCode(game.code)}
                </span>
              )}
            </>
          }
        />
      }
      footer={<ControlBar view={view} command={command} onLeave={onLeave} onNotice={setNotice} />}
      mainClassName="px-4 sm:px-6"
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={`${view.phase}-${view.question?.index ?? ""}`}
          className="flex min-h-0 flex-1 flex-col"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.25 }}
        >
          {view.phase === "lobby" && <Lobby view={view} code={game.code} command={command} />}
          {(view.phase === "countdown" || view.phase === "question" || view.phase === "reveal") && (
            <Stage view={view} code={game.code} answered={answered} />
          )}
          {view.phase === "leaderboard" && view.leaderboard && (
            <section className="flex flex-1 flex-col gap-4 pt-2 lg:gap-6">
              <h1 className="text-center text-3xl font-extrabold lg:text-5xl">Leaderboard</h1>
              <Leaderboard entries={view.leaderboard} teams={view.teams} classSize={view.players.length} />
            </section>
          )}
          {(view.phase === "podium" || view.phase === "ended") && <Results view={view} game={game} />}
        </motion.div>
      </AnimatePresence>
      {/* Outside the animated screen, so the code and the bar don't flicker from reveal to leaderboard. */}
      {(view.phase === "reveal" || view.phase === "leaderboard") && <RoomStrip view={view} code={game.code} command={command} />}

      <AnimatePresence>
        {notice && (
          <motion.p
            role="status"
            className="fixed left-1/2 top-14 z-20 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-surface-raised px-5 py-2 text-center font-semibold shadow-lg"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {notice}
          </motion.p>
        )}
      </AnimatePresence>
    </Screen>
  );
}

function ControlBar({
  view,
  command,
  onLeave,
  onNotice,
}: {
  view: HostView;
  command: (c: HostCommand) => void;
  onLeave: () => void;
  onNotice: (text: string) => void;
}) {
  const [confirm, setConfirm] = useState<"end" | "cancel" | "skip" | null>(null);
  const [more, setMore] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const isFullscreen = useIsFullscreen();
  const { phase, paused, settings } = view;
  const running = phase === "countdown" || phase === "question" || phase === "reveal" || phase === "leaderboard";
  const canStart = phase === "lobby" && view.players.length > 0;
  const nextLabel =
    phase === "lobby"
      ? "Start ▶"
      : phase === "question"
        ? "Reveal now →"
        : phase === "reveal"
          ? view.hasMoreQuestions
            ? "Next →"
            : "Podium →"
          : phase === "leaderboard"
            ? "Next question →"
            : phase === "podium"
              ? "Finish →"
              : null;
  // Presses name the screen they were made on, so a press that crosses the clock or autoplay
  // moving the game on is ignored by the server rather than skipping a screen.
  const seen = { phase, questionIndex: view.questionIndex };
  const next = useCallback(
    () => command(phase === "lobby" ? { kind: "start" } : { kind: "next", seen: { phase, questionIndex: view.questionIndex } }),
    [command, phase, view.questionIndex],
  );

  // A confirmation that outlives the phase it was asked in would end the wrong thing.
  useEffect(() => setConfirm(null), [phase, view.questionIndex]);
  // The Players panel belongs to a running game; it closes once the game reaches the podium.
  useEffect(() => {
    if (!running) setRosterOpen(false);
  }, [running]);

  // Presentation clickers send → or Page Down; Space pauses. Ignored while typing. Space is
  // also ignored while a button has focus (it would fire that button too), but the arrow keys
  // still work there, because the last mouse click leaves focus on a button.
  // F, M, P and ? save reaching for the mouse in front of the class. Skip has no key: it
  // needs its confirmation, and a stray key press must never throw a question away.
  const toggleSound = useCallback(() => command({ kind: "update_settings", patch: { sound: !settings.sound } }), [command, settings.sound]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // With the Players panel open, keys belong to the panel (typing a new name, Escape).
      if (rosterOpen || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      // With the key list open, the only keys that work are the ones that close it.
      if (helpOpen && key !== "?" && key !== "Escape") return;
      if ((key === "ArrowRight" || key === "PageDown") && nextLabel && (phase !== "lobby" || canStart)) {
        event.preventDefault();
        next();
      } else if (key === " " && running && !target?.closest("button")) {
        event.preventDefault();
        command({ kind: paused ? "resume" : "pause" });
      } else if (key === "f") {
        toggleFullscreen();
      } else if (key === "m") {
        toggleSound();
      } else if (key === "p" && running) {
        setHelpOpen(false);
        setRosterOpen(true);
      } else if (key === "?") {
        setHelpOpen((open) => !open);
      } else if (key === "Escape") {
        setHelpOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, paused, running, nextLabel, canStart, next, command, rosterOpen, helpOpen, toggleSound]);

  const secondary = `bb-btn bb-btn-sm bb-btn-quiet ${more ? "" : "hidden sm:inline-flex"}`;

  return (
    <nav aria-label="Teacher controls" className="bb-footer border-t border-white/5 bg-[#0a0a0a]/85 backdrop-blur">
      {/* Portalled: the bar's backdrop-blur would otherwise trap a fixed overlay inside it. */}
      {rosterOpen &&
        createPortal(<PlayersPanel players={view.players} command={command} onClose={() => setRosterOpen(false)} />, document.body)}
      {helpOpen && createPortal(<KeyHelp onClose={() => setHelpOpen(false)} />, document.body)}
      <p className="sr-only">
        Keyboard: right arrow or Page Down advances, Space pauses and resumes, F fullscreen, M sound, P players, question mark lists the keys.
      </p>
      <div className="flex w-full flex-wrap items-center gap-2 px-3 pt-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          {running && (
            <button type="button" className="bb-btn bb-btn-sm bb-btn-quiet" onClick={() => command({ kind: paused ? "resume" : "pause" })}>
              {paused ? "▶ Resume" : "❚❚ Pause"}
            </button>
          )}
          {(phase === "countdown" || phase === "question") &&
            (confirm === "skip" ? (
              <>
                <span className="text-sm text-muted">Skip this question?</span>
                <button type="button" className="bb-btn bb-btn-sm bb-btn-quiet" onClick={() => setConfirm(null)}>
                  Keep
                </button>
                <button
                  type="button"
                  className="bb-btn bb-btn-sm bb-btn-danger"
                  onClick={() => {
                    setConfirm(null);
                    // Notice first, so a "not connected" message from command() replaces it.
                    onNotice(`Question ${view.questionIndex + 1} skipped`);
                    command({ kind: "skip", seen });
                  }}
                >
                  Skip
                </button>
              </>
            ) : (
              <button type="button" className={secondary} onClick={() => setConfirm("skip")}>
                Skip
              </button>
            ))}
          {running && (
            <button type="button" className={secondary} aria-haspopup="dialog" onClick={() => setRosterOpen(true)}>
              Players
            </button>
          )}
          {phase !== "ended" && (
            // Labelled with what a press does; the "Room locked" chip (header, or the lobby heading) shows the state.
            <button type="button" className={secondary} onClick={() => command({ kind: "lock", locked: !settings.locked })}>
              {settings.locked ? "Unlock room" : "Lock room"}
            </button>
          )}
          {running && (
            <button
              type="button"
              className={secondary}
              aria-pressed={settings.autoplay}
              onClick={() => command({ kind: "update_settings", patch: { autoplay: !settings.autoplay } })}
            >
              Autoplay {settings.autoplay ? "on" : "off"}
            </button>
          )}
          <button
            type="button"
            className={secondary}
            aria-pressed={settings.sound}
            aria-label={settings.sound ? "Sound on" : "Sound off"}
            onClick={toggleSound}
          >
            {settings.sound ? "🔊" : "🔇"}
          </button>
          {fullscreenSupported() && (
            <button type="button" className={secondary} aria-pressed={isFullscreen} onClick={toggleFullscreen}>
              {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
          )}
          <button type="button" className={secondary} aria-haspopup="dialog" aria-label="Keyboard shortcuts" onClick={() => setHelpOpen(true)}>
            ?
          </button>
          {phase === "lobby" &&
            (confirm === "cancel" ? (
              <>
                <span className="text-sm text-muted">Cancel this game?</span>
                <button type="button" className="bb-btn bb-btn-sm bb-btn-quiet" onClick={() => setConfirm(null)}>
                  Keep it
                </button>
                <button
                  type="button"
                  className="bb-btn bb-btn-sm bb-btn-danger"
                  onClick={() => {
                    command({ kind: "end" });
                    onLeave();
                  }}
                >
                  Cancel game
                </button>
              </>
            ) : (
              <button type="button" className={secondary} onClick={() => setConfirm("cancel")}>
                Cancel game
              </button>
            ))}
          <button type="button" className="bb-btn bb-btn-sm bb-btn-quiet sm:hidden" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {more ? "Less" : "More…"}
          </button>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {running &&
            (confirm === "end" ? (
              <>
                <span className="text-sm text-muted">End the game now?</span>
                <button type="button" className="bb-btn bb-btn-sm bb-btn-quiet" onClick={() => setConfirm(null)}>
                  Keep playing
                </button>
                <button
                  type="button"
                  className="bb-btn bb-btn-sm bb-btn-danger"
                  onClick={() => {
                    setConfirm(null);
                    command({ kind: "end" });
                  }}
                >
                  End
                </button>
              </>
            ) : (
              <button type="button" className="bb-btn bb-btn-sm bb-btn-quiet" onClick={() => setConfirm("end")}>
                End early
              </button>
            ))}
          {phase === "ended" && (
            <button type="button" className="bb-btn bb-btn-sm bb-btn-ghost" onClick={onLeave}>
              New game
            </button>
          )}
          {nextLabel && (
            <button type="button" className="bb-btn bb-btn-primary min-w-36" disabled={phase === "lobby" && !canStart} onClick={next}>
              {nextLabel}
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}

const KEYS: [string, string][] = [
  ["→ or Page Down", "Next"],
  ["Space", "Pause or resume"],
  ["F", "Fullscreen on or off"],
  ["M", "Sound on or off"],
  ["P", "Players"],
  ["?", "Show or hide this list"],
];

function KeyHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="bb-card w-full max-w-md p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="mb-4 text-2xl font-bold">Keyboard shortcuts</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-lg">
          {KEYS.map(([key, action]) => (
            <div key={key} className="contents">
              <dt className="font-mono font-bold text-primary">{key}</dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-muted">Skip is a button only, because it asks you to confirm.</p>
        <button type="button" className="bb-btn bb-btn-primary mt-5" onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </div>
  );
}
