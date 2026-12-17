import { describe, expect, it } from "vitest";
import { charCount, clampChars, countOf, formatPoints, ordinal, spacedCode } from "./format";
import { hasMath, splitMath } from "./math";
import { TILES, tile } from "./tiles";

describe("ordinal", () => {
  it.each([
    [1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [11, "11th"], [12, "12th"], [13, "13th"], [21, "21st"], [22, "22nd"], [101, "101st"], [111, "111th"],
  ])("%s → %s", (n, expected) => expect(ordinal(n)).toBe(expected));
});

describe("formatting", () => {
  it("groups points with commas and splits the code for the projector", () => {
    expect(formatPoints(1085)).toBe("1,085");
    expect(spacedCode("482913")).toBe("482 913");
  });
});

describe("countOf", () => {
  it("says '1 player', not '1 players'", () => {
    expect(countOf(1, "player")).toBe("1 player");
    expect(countOf(2, "player")).toBe("2 players");
    expect(countOf(1200, "point")).toBe("1,200 points");
  });
});

describe("splitMath", () => {
  it("separates inline KaTeX from plain text", () => {
    expect(splitMath("Centre of $(x-2)^2$ is?")).toEqual([
      { math: false, text: "Centre of " },
      { math: true, text: "(x-2)^2" },
      { math: false, text: " is?" },
    ]);
  });

  it("leaves a lone dollar sign as text", () => {
    expect(splitMath("costs $5")).toEqual([{ math: false, text: "costs $5" }]);
  });

  it("handles several formulas and math-only text", () => {
    expect(splitMath("$a$ and $b$").filter((s) => s.math).map((s) => s.text)).toEqual(["a", "b"]);
  });

  it("reads dollar amounts as money, not as the edges of a formula", () => {
    expect(splitMath("A pen costs $3 and a book costs $12.")).toEqual([{ math: false, text: "A pen costs $3 and a book costs $12." }]);
    expect(hasMath("A pen costs $3 and a book costs $12.")).toBe(false);
  });

  it("still finds a formula next to money", () => {
    expect(splitMath("Pay $5 if $x>2$").filter((s) => s.math).map((s) => s.text)).toEqual(["x>2"]);
  });

  it("treats \\$ as a literal dollar sign", () => {
    expect(splitMath("Cost: \\$x\\$ dollars")).toEqual([{ math: false, text: "Cost: $x$ dollars" }]);
    expect(hasMath("\\$x\\$")).toBe(false);
  });

  // Class, 14 and 17 Dec 2026: "$\\cos 300^\\circ = $" showed as raw TeX on the projector,
  // because the space before the closing $ made the money rule read it as text.
  it("reads a formula that ends in a space, like a 'what is it equal to?' stem", () => {
    expect(splitMath("$\\cos 300^\\circ = $")).toEqual([{ math: true, text: "\\cos 300^\\circ = " }]);
    expect(splitMath("$\\tan 60^\\circ = $ ?").filter((s) => s.math).map((s) => s.text)).toEqual(["\\tan 60^\\circ = "]);
    expect(splitMath("Find $ \\sin x$ here").filter((s) => s.math).map((s) => s.text)).toEqual([" \\sin x"]);
    expect(splitMath("we let $u = $…").filter((s) => s.math).map((s) => s.text)).toEqual(["u = "]);
  });

  it("still reads spaced dollar signs around plain words as money", () => {
    expect(hasMath("between $5 and $ 10")).toBe(false);
    expect(hasMath("Pay $ 5 now, $ 6 later")).toBe(false);
    expect(hasMath("$ $")).toBe(false);
  });

  it("knows when KaTeX is needed at all, so plain quizzes never download it", () => {
    expect(hasMath("Which is a prime?")).toBe(false);
    expect(hasMath("costs $5")).toBe(false);
    expect(hasMath("Solve $x^2=4$")).toBe(true);
  });
});

describe("tiles", () => {
  it("gives all six answer slots a distinct colour and a distinct shape", () => {
    expect(new Set(TILES.map((t) => t.shape)).size).toBe(6);
    expect(new Set(TILES.map((t) => t.color)).size).toBe(6);
    expect(tile(0).shapeName).toBe("triangle");
  });
});

describe("charCount and clampChars (nickname limit, counted as the server does)", () => {
  it("counts an emoji as one character", () => {
    expect(charCount("🦊🦊")).toBe(2);
    expect("🦊🦊".length).toBe(4);
  });

  it("cuts by characters, never splitting an emoji in half", () => {
    expect(clampChars("🦊".repeat(25), 20)).toBe("🦊".repeat(20));
    expect(clampChars("abc", 20)).toBe("abc");
  });
});
