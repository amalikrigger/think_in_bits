import type { Phase } from "@bitblitz/schema";
import { useEffect, useRef } from "react";

// Game sounds on the projector (class feedback, 9 Dec 2026: "needs cool game sounds").
// They are synthesised with Web Audio, so there are no files to download, license or upload,
// and they play even when a quiz names no music. Phones stay silent, like the music.

export type Cue = "join" | "tick" | "go" | "reveal" | "fanfare";

/** What the projector looks like at one moment, as far as the sounds care. */
export type SfxMoment = {
  phase: Phase | null;
  questionIndex: number;
  playerCount: number;
  /** Whole seconds left on the running clock (rounded up), or null when no clock runs. */
  secondsLeft: number | null;
  paused: boolean;
};

/** Seconds at the end of a question that tick, so the room hears time running out. */
export const FINAL_TICKS = 5;

/** The cues one change of screen should play. Pure, so the rules are tested without audio. */
export function sfxCues(before: SfxMoment | null, now: SfxMoment): Cue[] {
  if (!before || now.paused) return [];
  const cues: Cue[] = [];
  const phaseChanged = before.phase !== now.phase || before.questionIndex !== now.questionIndex;
  if (now.phase === "lobby" && before.phase === "lobby" && now.playerCount > before.playerCount) cues.push("join");
  if (phaseChanged) {
    if (now.phase === "countdown") cues.push("tick");
    if (now.phase === "question") cues.push("go");
    if (now.phase === "reveal") cues.push("reveal");
    if (now.phase === "podium") cues.push("fanfare");
    return cues;
  }
  const s = now.secondsLeft;
  const ticking =
    (now.phase === "countdown" && s !== null && s >= 1) || (now.phase === "question" && s !== null && s >= 1 && s <= FINAL_TICKS);
  if (ticking && before.secondsLeft !== null && s < before.secondsLeft) cues.push("tick");
  return cues;
}

type Note = { freq: number; at: number; dur: number; type?: OscillatorType; gain?: number; slideTo?: number };

const PATTERNS: Record<Cue, Note[]> = {
  join: [
    { freq: 660, at: 0, dur: 0.08, type: "triangle", gain: 0.25 },
    { freq: 990, at: 0.06, dur: 0.1, type: "triangle", gain: 0.2 },
  ],
  tick: [{ freq: 1200, at: 0, dur: 0.05, type: "square", gain: 0.12 }],
  go: [{ freq: 440, at: 0, dur: 0.25, type: "sawtooth", gain: 0.15, slideTo: 880 }],
  reveal: [
    { freq: 523.25, at: 0, dur: 0.18, type: "triangle", gain: 0.3 },
    { freq: 783.99, at: 0.12, dur: 0.35, type: "triangle", gain: 0.3 },
  ],
  fanfare: [
    { freq: 523.25, at: 0, dur: 0.16, type: "square", gain: 0.15 },
    { freq: 659.25, at: 0.16, dur: 0.16, type: "square", gain: 0.15 },
    { freq: 783.99, at: 0.32, dur: 0.16, type: "square", gain: 0.15 },
    { freq: 1046.5, at: 0.48, dur: 0.6, type: "square", gain: 0.18 },
  ],
};

let context: AudioContext | null = null;

function play(cue: Cue): void {
  const Ctor = typeof window === "undefined" ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!Ctor) return;
  context ??= new Ctor();
  // Browsers start audio suspended until the teacher has clicked something; resume quietly.
  if (context.state === "suspended") void context.resume().catch(() => undefined);
  const start = context.currentTime;
  for (const note of PATTERNS[cue]) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = note.type ?? "sine";
    osc.frequency.setValueAtTime(note.freq, start + note.at);
    if (note.slideTo) osc.frequency.exponentialRampToValueAtTime(note.slideTo, start + note.at + note.dur);
    gain.gain.setValueAtTime(0.0001, start + note.at);
    gain.gain.exponentialRampToValueAtTime(note.gain ?? 0.2, start + note.at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + note.at + note.dur);
    osc.connect(gain).connect(context.destination);
    osc.start(start + note.at);
    osc.stop(start + note.at + note.dur + 0.05);
  }
}

/** Plays the game sounds for each change the projector shows, while sound is on. */
export function useGameSfx(moment: SfxMoment, soundOn: boolean, player: (cue: Cue) => void = play): void {
  const previous = useRef<SfxMoment | null>(null);
  const { phase, questionIndex, playerCount, secondsLeft, paused } = moment;
  useEffect(() => {
    const now = { phase, questionIndex, playerCount, secondsLeft, paused };
    const cues = soundOn ? sfxCues(previous.current, now) : [];
    previous.current = now;
    for (const cue of cues) {
      try {
        player(cue);
      } catch {
        // A browser without Web Audio, or one that refuses it, just stays quiet.
      }
    }
  }, [phase, questionIndex, playerCount, secondsLeft, paused, soundOn, player]);
}
