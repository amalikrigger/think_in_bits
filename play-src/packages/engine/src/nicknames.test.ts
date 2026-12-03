import { describe, expect, it } from "vitest";
import { checkNickname, cleanNickname, isInappropriate, sameNickname } from "./nicknames";

// The profanity filter for a UK class of 16-17 year olds. Two ways to fail: a rude name reaches
// the projector, or a student's real name is refused. Both tables below are the contract.

describe("nickname filter: must block", () => {
  it.each([
    // English and UK slang
    "tits", "Big Tits", "cum", "dildo", "nonce", "paedo", "kys", "bellend", "knobhead", "prick", "slag", "skank",
    "tosser", "minge", "wanker", "twat", "fanny", "spunk", "shithead", "arsehole", "dickhead", "cocksucker",
    // slurs
    "paki", "spaz", "faggot", "nigga", "retard",
    // spelt to dodge a filter
    "fvck", "phuck", "fcuk", "sh1t", "F.U.C.K", "f u c k", "b1tch", "a$$hole", "N4z1", "c0ck", "d!ck", "fúck", "BigTits",
    // pun names read aloud
    "Mike Hunt", "Hugh Jass", "MikeHunt", "Ben Dover", "Mike Oxlong", "Hugh G Rection", "Seymour Butts", "Moe Lester",
    // rude emoji
    "🍆💦", "🍆", "💦", "🍑", "👅", "🖕", "🖕🏽", "Ada 🍆",
    // look-alike letters from other scripts: Cyrillic с and а, Greek ο
    "fuсk", "fuсk", "сunt", "shοe shіt",
    // zalgo: stacked combining marks over a rude word
    "f́̂̃̄u̅̆̇c̈̉k̊̋̌̍",
  ])("blocks %s", (name) => {
    expect(isInappropriate(name)).toBe(true);
  });

  it("blocks rude names in checkNickname with the inappropriate reason", () => {
    expect(checkNickname("🍆💦", [], true)).toEqual({ ok: false, reason: "nickname_inappropriate" });
    expect(checkNickname("Mike Hunt", [], true)).toEqual({ ok: false, reason: "nickname_inappropriate" });
  });

  // Decision: "Dick" on its own is blocked. It is a real (old-fashioned) short form of Richard,
  // but in a class of 16-17 year olds the slang reading wins, the name is rare in that age group,
  // and the student can join as "Richard" or "Rich"; the teacher can also rename. Names that only
  // start with it (Dickson, Dickinson, Dickens) are allowed.
  it("blocks Dick on its own (documented decision), but not surnames that start with it", () => {
    expect(isInappropriate("Dick")).toBe(true);
    expect(isInappropriate("Dick Smith")).toBe(true);
    expect(isInappropriate("Dickson")).toBe(false);
  });
});

describe("nickname filter: must allow", () => {
  it.each([
    // real names and places that contain a rude root
    "Nazir", "Nazim", "Dickson", "Dickinson", "Dickens", "Shitij", "Shital", "Arsenal", "Arsène", "Scunthorpe", "Cockburn",
    "Hancock", "Peacock", "Sussex", "Essex", "Essex Eagle", "Middlesex", "Sexton", "Sextant", "Cumberbatch", "Cumming", "Assel", "Hassan",
    "Penistone", "Clitheroe", "Atwater", "Swankie", "Dikshit", "Fukuda", "Pornchai", "Phuc", "Phuong", "Grape Ape", "Parsec",
    "Therapist", "Pakistan", "Nigel", "Titus", "Prickett", "Hitchcock", "Bassett", "Glasgow", "Matsushita", "Pedro", "Torpedo",
    // ordinary names from many cultures
    "Mohammed", "Muhammad", "Siobhan", "Nguyễn", "Zoë", "Oluwaseun", "Priya", "Aoife", "Saoirse", "Chukwuemeka", "Kwame",
    "Wojciech", "Małgorzata", "Søren", "Björn", "Αλέξανδρος", "Дмитрий", "Наташа", "李华", "さくら", "민준", "Ахмед",
    "Siddharth", "Lakshmi", "Thanh", "Huong", "Joaquín", "José", "Fatima", "Aaliyah", "Darragh", "Rhys", "Ffion", "Dafydd",
    // emoji that are fine
    "🦊", "Ada 🚀", "🍌", "🥒 Rick", "1️⃣ Fan",
    // generated-style names and numbers
    "Turbo Byte", "Player 1", "Ada99", "Vanessa", "Steve", "Ravi",
  ])("allows %s", (name) => {
    expect(isInappropriate(name)).toBe(false);
    expect(checkNickname(name, [], true)).toMatchObject({ ok: true });
  });
});

describe("zalgo and look-alikes", () => {
  it("strips stacked combining marks (zalgo) beyond what real scripts use", () => {
    const zalgo = "Á̂̃̄̅̆da";
    const cleaned = cleanNickname(zalgo);
    expect([...cleaned.normalize("NFD")].filter((c) => /\p{M}/u.test(c)).length).toBeLessThanOrEqual(3);
    expect(checkNickname(zalgo, [], true)).toMatchObject({ ok: true });
  });

  it("keeps real accents and scripts that use marks", () => {
    for (const name of ["Nguyễn", "Zoë", "José", "กิตติ์", "स्त्री", "1️⃣"]) expect(cleanNickname(name)).toBe(name.normalize("NFKC"));
  });

  it("treats a look-alike of a taken name as taken", () => {
    expect(checkNickname("Аda", ["Ada"], true)).toEqual({ ok: false, reason: "nickname_taken" }); // Cyrillic А
    expect(checkNickname("Adа", ["Ada"], true)).toEqual({ ok: false, reason: "nickname_taken" }); // Cyrillic а
    expect(checkNickname("Αda", ["Ada"], true)).toEqual({ ok: false, reason: "nickname_taken" }); // Greek Α
    expect(checkNickname("Á́da", ["Ada"], true)).toEqual({ ok: false, reason: "nickname_taken" });
    expect(sameNickname("Zoë", "Zoe")).toBe(true);
    expect(sameNickname("ADA", "ada")).toBe(true);
    expect(sameNickname("Ada", "Adam")).toBe(false);
    expect(sameNickname("Дмитрий", "Dmitry")).toBe(false);
  });

  it("the teacher's rename (filter off) still lets through anything not taken", () => {
    expect(checkNickname("Dick", [], false)).toMatchObject({ ok: true });
  });
});
