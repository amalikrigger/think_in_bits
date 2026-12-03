import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, hueDistance } from "./contrast";

// The answer tiles' colours, read from the real stylesheets (tokens.css, and the site's
// variables.css it imports), so a palette change is checked where it is made.

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const css = read("../styles/tokens.css") + read("../../../../../templates/base/variables.css");

function resolve(name: string): string {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(css);
  if (!m) throw new Error(`no ${name} in the stylesheets`);
  const value = m[1]!.trim();
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  return ref ? resolve(ref[1]!) : value;
}

const TILE_TEXT = "#0a0a0a"; // AnswerTile's text-[#0a0a0a]
const tiles = [1, 2, 3, 4, 5, 6].map((n) => resolve(`--bb-tile-${n}`));

describe("contrastRatio", () => {
  it("matches the WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});

describe("answer tile palette", () => {
  it("keeps the tile text at WCAG AA contrast on every tile colour", () => {
    for (const colour of tiles) expect(contrastRatio(colour, TILE_TEXT), colour).toBeGreaterThanOrEqual(4.5);
  });

  it("makes tile 1 and tile 3 clearly different hues (cyan and teal were near-identical)", () => {
    expect(hueDistance(tiles[0]!, tiles[2]!)).toBeGreaterThanOrEqual(40);
  });

  it("keeps every pair of tile colours apart on the colour wheel", () => {
    for (let i = 0; i < tiles.length; i++)
      for (let j = i + 1; j < tiles.length; j++) expect(hueDistance(tiles[i]!, tiles[j]!), `${tiles[i]} vs ${tiles[j]}`).toBeGreaterThanOrEqual(25);
  });
});
