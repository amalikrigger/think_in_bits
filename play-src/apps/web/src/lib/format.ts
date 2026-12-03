export const formatPoints = (n: number): string => n.toLocaleString("en-GB");

export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

/** Game codes read better on a projector as two groups: 482 913. */
export const spacedCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;

/** "1 player", "30 players". */
export const countOf = (n: number, noun: string): string => `${formatPoints(n)} ${noun}${n === 1 ? "" : "s"}`;

/** Characters as the server counts them (code points), so "🦊" is one, not two UTF-16 units. */
export const charCount = (s: string): number => Array.from(s).length;

/** Cuts text to at most `max` code points (a browser's maxLength counts UTF-16 units instead). */
export const clampChars = (s: string, max: number): string => (charCount(s) <= max ? s : Array.from(s).slice(0, max).join(""));
