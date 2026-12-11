import type { Phase, QuizMusic } from "@bitblitz/schema";
import { useEffect, useRef } from "react";
import { mediaUrl } from "./api";

// Music slots. The quiz JSON may name a file per slot (uploaded with the quiz). A slot it leaves
// empty plays the game's built-in track for that slot, from src/assets/music/<slot>.mp3, so every
// quiz has music (class feedback, 9 Dec 2026). With no built-in file, that slot stays silent.
// Only the projector plays sound: thirty phones playing music at once helps nobody.

const BUILT_IN = import.meta.glob<string>("../assets/music/*.mp3", { eager: true, query: "?url", import: "default" });

/** The bundled track for a slot, if the game ships one. */
export function builtInTrack(slot: keyof QuizMusic, tracks: Record<string, string> = BUILT_IN): string | null {
  const entry = Object.entries(tracks).find(([path]) => path.endsWith(`/${slot}.mp3`));
  return entry ? entry[1] : null;
}

/** Where a slot's music comes from: the quiz's own uploaded file first, then the built-in track. */
export function musicSource(
  slot: keyof QuizMusic | undefined,
  music: QuizMusic | null,
  uploaded: readonly string[],
  mediaUrlFor: (file: string) => string,
  builtIn: (slot: keyof QuizMusic) => string | null = builtInTrack,
): string | null {
  if (!slot) return null;
  const named = music?.[slot];
  if (named && /^https?:\/\//.test(named)) return mediaUrlFor(named);
  if (named && uploaded.includes(named)) return mediaUrlFor(named);
  return builtIn(slot);
}

const SLOT_FOR_PHASE: Partial<Record<Phase, keyof QuizMusic>> = {
  lobby: "lobby",
  countdown: "question",
  question: "question",
  podium: "podium",
};

export function useSound(
  code: string,
  phase: Phase | null,
  music: QuizMusic | null,
  uploaded: readonly string[],
  soundOn: boolean,
  musicOn: boolean,
) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const current = useRef<string | null>(null);

  useEffect(() => {
    const slot = phase ? SLOT_FOR_PHASE[phase] : undefined;
    const source = musicSource(slot, music, uploaded, (file) => mediaUrl(code, file));
    const src = soundOn && musicOn ? source : null;
    if (src === current.current) return;
    audio.current?.pause();
    audio.current = null;
    current.current = src;
    if (!src) return;
    const element = new Audio(src);
    element.loop = slot !== "podium";
    element.volume = 0.5;
    // Browsers block autoplay until the teacher has clicked something; that's fine. Some
    // browsers (and jsdom) return nothing or throw instead of a promise: music must never
    // break the projector, so every outcome is ignored.
    try {
      void element.play()?.catch(() => undefined);
    } catch {
      // No audio here: stay silent.
    }
    audio.current = element;
  }, [code, phase, music, uploaded, soundOn, musicOn]);

  useEffect(() => () => audio.current?.pause(), []);
}
