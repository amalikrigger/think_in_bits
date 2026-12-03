import { NICKNAME_MAX_CHARS, type JoinRejection } from "@bitblitz/schema";
import { seededRandom } from "./random";

// Nickname rules. Real names never reach the cloud by design, but students will still
// try rude ones, so the filter is on by default.

// Every check below runs on a normalised form of the name: compatibility forms folded (NFKC),
// lower case, look-alike letters from other scripts mapped to Latin, accents and stacked marks
// removed, leetspeak undone. Then it is split into words, and runs of single letters
// ("f u c k", "F.U.C.K") are joined back into one word.
//
// Roots are matched in one of three ways, chosen per root so real names get through:
// - WORDS: the whole word only. For short roots that sit inside real names
//   ("cum" in Cumberbatch, "nazi" in Nazir, "sex" in Essex, "ass" in Hassan).
// - PREFIXES: any word starting with the root ("shithead", "dickhead"), except the real names and
//   places in ALLOWED_WORDS ("Shitij", "Dickson", "Arsenal", "Cockburn").
// - ANYWHERE: inside the name with its spaces removed. Only for long roots that never occur
//   inside an ordinary name, plus pun names that only work read aloud ("Mike Hunt").
// A false positive just means "pick another name", but every one in the tests is a real student.

const WORDS = new Set([
  "ass", "asses", "cum", "cums", "tit", "tits", "titty", "titties", "kys", "kms", "prick", "pricks", "slag", "slags",
  "nonce", "nonces", "nazi", "nazis", "rape", "raped", "rapes", "rapist", "rapey", "porn", "porno", "fag", "fags",
  "fanny", "paki", "pakis", "chink", "chinks", "coon", "coons", "wog", "wogs", "pikey", "gypo", "gyppo", "tranny",
  "mong", "mongs", "thot", "fuk", "fuks", "fck", "fcuk", "fuq", "fking", "fuking", "sht", "btch", "nob", "knob",
  "jass", "fap",
]);

const PREFIXES = [
  "shit", "dick", "cock", "sex", "arse", "piss", "twat", "wank", "boob", "minge", "pedo", "spaz", "spastic", "jizz",
  "spunk", "clit", "tosser", "skank", "bollock", "knobend", "knobhead",
];

const ANYWHERE = [
  "fuck", "cunt", "bitch", "pussy", "penis", "vagina", "whore", "slut", "nigg", "nigr", "retard", "hitler", "bastard",
  "asshole", "arsehole", "killyourself", "dildo", "bellend", "paedo", "faggot", "cocksucker", "dickhead", "shithead",
  "cumshot", "cumslut", "molest", "pornhub", "motherf",
  // pun names
  "mikehunt", "hughjass", "bendover", "mikeoxlong", "hughgrection", "hughjanus", "seymourbutts", "moelester",
  "dixienormous", "philmccrack", "philmcrack", "hughmungus", "amandahump", "ivanaerection",
];

// Real names, places and ordinary words that start with a PREFIXES root or contain an ANYWHERE
// root. They are only allowed as whole words: "Scunthorpe" is fine, "Scuntface" is not.
const ALLOWED_WORDS = new Set([
  "shitij", "shital", "shitala", "dickson", "dickinson", "dickens", "dickenson", "dickerson", "dickie", "dickey",
  "dickon", "cockburn", "cockerill", "cockerell", "cockney", "cockatoo", "cockatiel", "cockpit", "cockerel", "cockroach",
  "cockle", "cockles", "cocktail", "cockermouth", "cockfosters", "sexton", "sextant", "sextet", "sextuple", "arsenal", "arsene", "arsenic", "arsenio",
  "pissarro", "wankhede", "pedometer", "clitheroe", "scunthorpe", "penistone", "bellenden", "boobook",
]);

/** Emoji used as innuendo; blocked wherever they appear, with any skin tone. */
const BLOCKED_EMOJI = ["\u{1F346}", "\u{1F4A6}", "\u{1F351}", "\u{1F445}", "\u{1F595}"]; // 🍆 💦 🍑 👅 🖕

const LEET: Record<string, string> = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "l", "+": "t", "€": "e",
};

// Cyrillic and Greek letters that look like Latin ones (lower case; input is lower-cased first),
// plus Latin letters that NFD does not split into a base letter and an accent.
const CONFUSABLES: Record<string, string> = {
  а: "a", в: "b", е: "e", ё: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i",
  ї: "i", ј: "j", ѕ: "s", ԁ: "d", ԛ: "q", ԝ: "w", ӏ: "l", ү: "y", һ: "h", ɡ: "g", г: "r", п: "n", ь: "b", з: "3",
  α: "a", β: "b", γ: "y", ε: "e", η: "n", ι: "i", κ: "k", μ: "u", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x",
  ω: "w", ϲ: "c", ς: "c", ı: "i", ł: "l", ø: "o", đ: "d", ð: "d", ħ: "h", ß: "ss", æ: "ae", œ: "oe", ŀ: "l",
};

/** Lower case, other scripts' look-alikes as Latin, accents and stacked marks removed. */
function foldLookAlikes(text: string): string {
  return [...text.normalize("NFKC").toLowerCase()]
    .map((ch) => CONFUSABLES[ch] ?? ch)
    .join("")
    .normalize("NFD")
    .replace(/[\p{M}\p{Cf}]/gu, "");
}

/** The name as words of a-z only, ready to match roots against. */
function filterWords(nickname: string): string[] {
  // Split "BigTits" into "Big Tits" before the case is lost.
  const spaced = nickname.normalize("NFKC").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2");
  const plain = [...foldLookAlikes(spaced)].map((ch) => LEET[ch] ?? ch).join("");
  const words: string[] = [];
  let letters = "";
  for (const word of plain.split(/[^a-z]+/).filter(Boolean)) {
    if (word.length === 1) {
      letters += word;
      continue;
    }
    if (letters) words.push(letters);
    letters = "";
    words.push(word);
  }
  if (letters) words.push(letters);
  return words;
}

/** Kept for callers that want the old single-string form: letters only, leetspeak undone. */
export function normaliseForFilter(nickname: string): string {
  return filterWords(nickname).join("");
}

function wordsAreRude(words: string[]): boolean {
  if (words.some((w) => WORDS.has(w))) return true;
  if (words.some((w) => !ALLOWED_WORDS.has(w) && PREFIXES.some((root) => w.startsWith(root)))) return true;
  const joined = words.filter((w) => !ALLOWED_WORDS.has(w)).join("");
  return ANYWHERE.some((root) => joined.includes(root));
}

export function isInappropriate(nickname: string): boolean {
  if (BLOCKED_EMOJI.some((emoji) => nickname.includes(emoji))) return true;
  const words = filterWords(nickname);
  if (wordsAreRude(words)) return true;
  // Spellings that dodge the filter by sound: "fvck", "cvnt", "phuck".
  const bySound = filterWords(nickname.replace(/ph/gi, "f").replace(/v/gi, "u"));
  return wordsAreRude(bySound);
}

/** More combining marks than this on one character is zalgo, not a real script. */
const MAX_MARKS_PER_CHARACTER = 3;
const STACKED_MARKS = new RegExp(`(\\p{M}{${MAX_MARKS_PER_CHARACTER}})\\p{M}+`, "gu");

/**
 * Folds compatibility look-alikes (fullwidth "Ａda", ligatures) to plain text, drops control,
 * format (zero-width), private-use and unassigned characters, strips stacked combining marks
 * past MAX_MARKS_PER_CHARACTER (zalgo), then trims and collapses whitespace.
 */
export function cleanNickname(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/gu, "")
    // Count marks on the decomposed form, so "Á" plus five more accents is capped like "A" plus six.
    .normalize("NFD")
    .replace(STACKED_MARKS, "$1")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

/** A name must show something: a letter, a digit or an emoji. Braille blanks and bare accents render as nothing. */
const VISIBLE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

/** The form two names are compared in, so "Аda" with a Cyrillic А, "ADA" and "Ádá" all clash with "Ada". */
function nicknameKey(name: string): string {
  return foldLookAlikes(cleanNickname(name)).replace(/\s+/g, " ").trim();
}

export function sameNickname(a: string, b: string): boolean {
  return nicknameKey(a) === nicknameKey(b);
}

export type NicknameCheck = { ok: true; nickname: string } | { ok: false; reason: JoinRejection };

export function checkNickname(raw: string, taken: readonly string[], profanityFilter: boolean): NicknameCheck {
  const nickname = cleanNickname(raw);
  if (!VISIBLE.test(nickname) || [...nickname].length > NICKNAME_MAX_CHARS) return { ok: false, reason: "nickname_invalid" };
  if (profanityFilter && isInappropriate(nickname)) return { ok: false, reason: "nickname_inappropriate" };
  if (taken.some((t) => sameNickname(t, nickname))) return { ok: false, reason: "nickname_taken" };
  return { ok: true, nickname };
}

const ADJECTIVES = [
  "Turbo", "Pixel", "Cosmic", "Quantum", "Neon", "Swift", "Binary", "Laser", "Sonic", "Hyper",
  "Rapid", "Electric", "Lucky", "Mighty", "Clever", "Brave", "Atomic", "Solar", "Lunar", "Crystal",
];
const NOUNS = [
  "Byte", "Comet", "Falcon", "Otter", "Panda", "Rocket", "Tiger", "Vector", "Photon", "Circuit",
  "Gecko", "Nova", "Koala", "Orbit", "Raptor", "Prism", "Lynx", "Matrix", "Phoenix", "Quasar",
];

/** A friendly unique name for "generated nicknames only" mode. */
export function generateNickname(seed: number, joinSeq: number, taken: readonly string[]): string {
  const random = seededRandom(seed ^ Math.imul(joinSeq + 1, 0x9e3779b1));
  for (let attempt = 0; attempt < 20; attempt++) {
    const name = `${ADJECTIVES[Math.floor(random() * ADJECTIVES.length)]} ${NOUNS[Math.floor(random() * NOUNS.length)]}`;
    if (!taken.some((t) => sameNickname(t, name))) return name;
  }
  // 400 combinations; past that, a number keeps it unique.
  return `Player ${joinSeq + 1}`;
}
