import confetti from "canvas-confetti";
import type { LeaderboardEntry } from "@bitblitz/schema";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import { formatPoints } from "../lib/format";

// Builds 3rd → 2nd → 1st, then confetti, once per mount (a player dropping off during the
// podium must not set off another burst). Confetti is skipped under reduced motion.
// Column heights are viewport-relative so the podium fits a 1280×720 projector.

const PLACES = [
  { place: 2, height: "clamp(6rem, 20vh, 14rem)", color: "var(--tib-accent-animation)", delay: 1.2 },
  { place: 1, height: "clamp(8rem, 27vh, 18rem)", color: "var(--tib-primary-color)", delay: 2.2 },
  { place: 3, height: "clamp(4.5rem, 14vh, 10rem)", color: "var(--tib-accent-game)", delay: 0.3 },
];

// The last column lands about a second after its delay; past this, the build is over even if
// an animation-complete event was missed (a hidden tab pauses animation frames).
const BUILT_AFTER_MS = 3600;

/**
 * `build` plays the 3rd → 2nd → 1st reveal with confetti; off, the podium simply stands (the
 * "Final results" screen). `onBuilt` fires once the podium is standing, at once without a build.
 */
export function Podium({ entries, build = true, onBuilt }: { entries: LeaderboardEntry[]; build?: boolean; onBuilt?: () => void }) {
  const reduced = useReducedMotion() || !build;
  const fired = useRef(false);
  const built = useRef(false);
  const onBuiltRef = useRef(onBuilt);
  onBuiltRef.current = onBuilt;
  const finish = () => {
    if (built.current) return;
    built.current = true;
    onBuiltRef.current?.();
  };

  useEffect(() => {
    if (reduced || entries.length === 0) return finish();
    const timer = setTimeout(finish, BUILT_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, entries.length]);

  useEffect(() => {
    if (reduced || entries.length === 0 || fired.current) return;
    fired.current = true;
    const timer = setTimeout(() => {
      void confetti({
        particleCount: 160,
        spread: 90,
        origin: { y: 0.6 },
        colors: ["#00e5ff", "#ff6b6b", "#7bd88f", "#a78bfa", "#ffd166"],
        disableForReducedMotion: true,
      });
    }, 2900);
    return () => clearTimeout(timer);
  }, [entries, reduced]);

  return (
    <ol className="mx-auto flex w-full max-w-4xl items-end justify-center gap-2 sm:gap-6" aria-label="Podium">
      {PLACES.map(({ place, height, color, delay }) => {
        const entry = entries[place - 1];
        if (!entry) return <li key={place} className="flex-1" aria-hidden="true" />;
        return (
          <motion.li
            key={place}
            className="flex min-w-0 flex-1 flex-col items-center gap-2 sm:gap-3"
            initial={reduced ? false : { opacity: 0, y: 60 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduced ? 0 : delay, type: "spring", stiffness: 140, damping: 16 }}
            onAnimationComplete={place === 1 ? finish : undefined}
            aria-label={`${place === 1 ? "First" : place === 2 ? "Second" : "Third"}: ${entry.nickname}, ${entry.score} points`}
          >
            <span className="w-full truncate text-center text-lg font-extrabold sm:text-3xl">{entry.nickname}</span>
            <span className="text-base font-bold tabular-nums text-muted sm:text-2xl">{formatPoints(entry.score)}</span>
            <div
              className="flex w-full items-start justify-center rounded-t-3xl pt-4"
              style={{
                height,
                background: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 35%, #0a0a0a))`,
                boxShadow: `0 0 40px ${color}55`,
              }}
            >
              <span className="text-4xl font-extrabold text-[#0a0a0a] sm:text-5xl lg:text-7xl" aria-hidden="true">
                {place}
              </span>
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}
