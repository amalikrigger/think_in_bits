import type { TileStyle } from "../lib/tiles";

// The six answer shapes as SVG, all drawn in one 24×24 box and sized by eye to the same visual
// weight. Text glyphs (▲ ◆ ● ■ ★ ⬢) come from different fonts on different devices and
// render at very different sizes, so a small triangle sat next to a big hexagon.

const SHAPES: Record<string, string> = {
  triangle: "12,2.5 22.5,20.5 1.5,20.5",
  diamond: "12,1.5 22.5,12 12,22.5 1.5,12",
  square: "4.5,4.5 19.5,4.5 19.5,19.5 4.5,19.5",
  star: "12.0,1.8 14.7,8.9 22.3,9.3 16.4,14.0 18.3,21.3 12.0,17.2 5.7,21.3 7.6,14.0 1.7,9.3 9.3,8.9",
  hexagon: "12.0,2.2 20.5,7.1 20.5,16.9 12.0,21.8 3.5,16.9 3.5,7.1",
};

export function TileShape({ tile, className = "" }: { tile: TileStyle; className?: string }) {
  return (
    <svg data-shape={tile.shapeName} viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="currentColor" aria-hidden="true" className={className}>
      {tile.shapeName === "circle" ? <circle cx="12" cy="12" r="9" /> : <polygon points={SHAPES[tile.shapeName]} />}
    </svg>
  );
}
