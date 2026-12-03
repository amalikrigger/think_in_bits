import { describe, expect, it } from "vitest";
import { answerColumns, boardSignature, isShortAnswer, hiddenPlayerCount, leaderboardRows, lobbyPillSize, promptScale } from "./stage";

describe("promptScale", () => {
  it("steps type down as prompts get longer, up to the 500-character limit", () => {
    expect(promptScale(40)).toBe(1);
    expect(promptScale(90)).toBe(1);
    expect(promptScale(91)).toBe(0.9);
    expect(promptScale(200)).toBe(0.78);
    expect(promptScale(500)).toBe(0.62);
  });
});

describe("leaderboardRows", () => {
  it("fits the common projector and laptop heights without scrolling", () => {
    expect(leaderboardRows(1080)).toBe(12); // projector: capped
    expect(leaderboardRows(768)).toBe(9); // 1366×768 laptop or Chromebook
    expect(leaderboardRows(720)).toBe(8); // short projector
    expect(leaderboardRows(400)).toBe(5); // never fewer than the top five
  });
});

describe("answerColumns", () => {
  it("stacks on phones, pairs up on wide screens, and always grids shapes-only", () => {
    expect(answerColumns(4, 320, false)).toBe(1);
    expect(answerColumns(6, 360, false)).toBe(1);
    expect(answerColumns(6, 430, false)).toBe(2);
    expect(answerColumns(4, 820, false)).toBe(2);
    expect(answerColumns(4, 320, true)).toBe(2);
  });

  it("pairs up short answers even on the smallest phones, so four or six tiles stay above the fold", () => {
    expect(answerColumns(4, 320, false, true)).toBe(2);
    expect(answerColumns(6, 320, false, true)).toBe(2);
    expect(answerColumns(2, 320, false, true)).toBe(1);
    expect(answerColumns(4, 320, false, false)).toBe(1);
  });
});

describe("isShortAnswer", () => {
  it("counts what the student sees, so short maths counts as short", () => {
    expect(isShortAnswer("4")).toBe(true);
    expect(isShortAnswer("$(2, -3)$")).toBe(true);
    expect(isShortAnswer("$\\sqrt{7}$")).toBe(true);
    expect(isShortAnswer("$90^\\circ$")).toBe(true);
    expect(isShortAnswer(null)).toBe(true);
  });

  it("treats sentences and long equations as long", () => {
    expect(isShortAnswer("centre $(3, -2)$, radius $5$")).toBe(false);
    expect(isShortAnswer("$(x+3)^2+(y-1)^2=16$")).toBe(false);
    expect(isShortAnswer("Thirteen chars")).toBe(false);
  });
});

describe("lobbyPillSize", () => {
  it("shrinks nickname pills as the room fills", () => {
    expect(lobbyPillSize(4)).toBe("lg");
    expect(lobbyPillSize(30)).toBe("md");
    expect(lobbyPillSize(60)).toBe("sm");
  });
});

describe("boardSignature", () => {
  const board = [
    { playerId: "a", nickname: "Alpha", score: 2000, rank: 1, previousRank: 2, team: null },
    { playerId: "c", nickname: "Charlie", score: 1500, rank: 2, previousRank: 1, team: null },
  ];

  it("stays the same when the same standings are sent again, so the climb animation does not replay", () => {
    // A phone dropping off re-sends the host view: a new array with identical standings.
    expect(boardSignature(board.map((e) => ({ ...e })))).toBe(boardSignature(board));
  });

  it("changes when the standings change", () => {
    const after = [{ ...board[0]!, score: 2600 }, board[1]!];
    expect(boardSignature(after)).not.toBe(boardSignature(board));
    expect(boardSignature([board[1]!, board[0]!])).not.toBe(boardSignature(board));
  });
});

describe("hiddenPlayerCount", () => {
  it("counts the whole class, not just the rows the server sent", () => {
    // 30 players, the server sends the top 10, a 1366 × 768 projector fits 9.
    expect(hiddenPlayerCount(30, 9)).toBe(21);
    expect(hiddenPlayerCount(30, 10)).toBe(20);
    expect(hiddenPlayerCount(5, 5)).toBe(0);
  });
});
