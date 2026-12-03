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
});
