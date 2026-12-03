// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AnswerTile } from "./AnswerTile";

describe("AnswerTile, as a student's phone shows it", () => {
  it("names the tile for screen readers by position, colour, shape and answer", () => {
    render(<AnswerTile index={0} text="42" onPress={() => {}} />);
    expect(screen.getByRole("button")).toHaveAccessibleName(/^Answer 1, .+: 42$/);
  });

  it("calls onPress when tapped", async () => {
    const onPress = vi.fn();
    render(<AnswerTile index={1} text="7" onPress={onPress} />);
    await userEvent.click(screen.getByRole("button"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("says correct or not correct after the reveal", () => {
    render(<AnswerTile index={2} text="x" correct={false} />);
    expect(screen.getByText(/not correct/)).toBeInTheDocument();
  });

  it("draws every shape as an SVG in the same box, so the six glyphs are the same visual size", () => {
    const boxes = [0, 1, 2, 3, 4, 5].map((index) => {
      const { container, unmount } = render(<AnswerTile index={index} text="x" />);
      const svg = container.querySelector("svg[data-shape]");
      const box = svg && { shape: svg.getAttribute("data-shape"), viewBox: svg.getAttribute("viewBox"), width: svg.getAttribute("width") };
      unmount();
      return box;
    });
    expect(boxes.map((b) => b?.shape)).toEqual(["triangle", "diamond", "circle", "square", "star", "hexagon"]);
    expect(new Set(boxes.map((b) => `${b?.viewBox} ${b?.width}`)).size).toBe(1);
  });

});

describe("AnswerTile, on the projector's reveal", () => {
  it("keeps a wrong tile's text and count at full strength, marking it with a dark background and ✗ instead of fading it", () => {
    render(<AnswerTile index={1} text="(−2, 3)" correct={false} count={4} size="projector" />);
    const wrong = screen.getByRole("listitem");
    expect(wrong).not.toHaveClass("opacity-40");
    expect(wrong).toHaveAttribute("data-reveal", "wrong");
    expect(wrong).toHaveClass("text-white");
    expect(wrong).toHaveTextContent("✗");
    expect(wrong).not.toHaveTextContent("✓");
  });

  it("marks the correct tile with ✓ and shows each count as a high-contrast pill", () => {
    render(<AnswerTile index={0} text="(2, −3)" correct count={15} size="projector" />);
    const right = screen.getByRole("listitem");
    expect(right).toHaveAttribute("data-reveal", "correct");
    expect(right).toHaveTextContent("✓");
    expect(screen.getByText("15")).toHaveClass("bg-[#0a0a0a]", "text-white");
  });
});
