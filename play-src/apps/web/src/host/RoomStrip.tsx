import type { HostCommand, HostView } from "@bitblitz/schema";
import { joinAddress } from "../lib/code-in-url";
import { secondsLeft } from "../lib/countdown";
import { spacedCode } from "../lib/format";
import { useCountdown } from "../lib/useGameSocket";

// The strip under the reveal and the leaderboard. Left: the join address and a big game
// code, so a late arrival can join from the back row. Right: with autoplay running, a
// draining "Moving on in 8s" bar (not "Next", which would read like the Next button). Clicking it (or Space) pauses, so the teacher can finish
// explaining the "Why" before the game moves on.

export function RoomStrip({ view, code, command }: { view: HostView; code: string; command: (c: HostCommand) => void }) {
  const address = joinAddress(window.location.origin, import.meta.env.BASE_URL);
  return (
    <div className="bb-room-strip flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 overflow-hidden py-1">
      <p className="flex min-w-0 items-baseline gap-3 font-bold">
        <span className="truncate text-muted">Join at {address}</span>
        <span className="bb-strip-code font-extrabold tabular-nums text-ink" aria-label={`Game code ${code.split("").join(" ")}`}>
          {spacedCode(code)}
        </span>
      </p>
      {view.timer && <NextBar view={view} command={command} />}
    </div>
  );
}

function NextBar({ view, command }: { view: HostView; command: (c: HostCommand) => void }) {
  const countdown = useCountdown(view.timer, view.paused);
  if (!countdown) return null;
  const seconds = secondsLeft(countdown.msRemaining);
  const { paused } = view;
  return (
    <button
      type="button"
      className="bb-next-bar relative ml-auto min-w-[14rem] flex-1 overflow-hidden rounded-full bg-surface-raised px-5 text-left font-bold sm:max-w-md"
      onClick={() => command({ kind: paused ? "resume" : "pause" })}
      aria-label={paused ? `Paused with ${seconds} seconds to go. Resume` : `Moving on in ${seconds} seconds. Hold`}
    >
      {/* The fill drains with the clock; the label stays above it. */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 ${paused ? "bg-white/15" : "bg-primary/35"}`}
        style={{ width: `${countdown.fraction * 100}%` }}
      />
      <span className="relative" aria-hidden="true">
        {paused ? "Paused · click or Space to go on" : `Moving on in ${seconds}s · click or Space to hold`}
      </span>
    </button>
  );
}
