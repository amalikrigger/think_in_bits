// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MathText, preloadMath } from "./MathText";

// Quiz text is written by whoever made the file. KaTeX must not turn it into a link or a
// script hook (trust: false), nor into a box as big as the projector (maxSize).

describe("MathText safety options", () => {
  it("doesn't make links from \\href", async () => {
    await preloadMath();
    const { container } = render(<MathText text={"Go $\\href{javascript:alert(1)}{here}$"} />);
    await vi.waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
    expect(container.querySelector("a, [href]")).toBeNull();
  });

  it("caps a huge \\rule at maxSize", async () => {
    await preloadMath();
    const { container } = render(<MathText text={"$\\rule{500em}{1em}$"} />);
    await vi.waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
    // The TeX source stays in the MathML annotation; the drawn rule is what must be capped.
    expect(container.querySelector<HTMLElement>(".katex-rule")?.style.borderRightWidth).toBe("10em");
  });

  it("still renders a normal formula", async () => {
    render(<MathText text={"Half is $\\frac{1}{2}$"} />);
    expect(await screen.findByText("Half is")).toBeInTheDocument();
  });
});

// Class, 14 and 17 Dec 2026: stems written "$\\cos 300^\\circ = $" showed their TeX source.
// The quizzes now end the formula without a space ("... =$"); this is the form they render in.
describe("MathText question stems", () => {
  it.each(["$\\cos 300^\\circ =$", "$\\sin^{-1}\\left(\\frac{1}{2}\\right) =$ (no calculator)", "we let $u =$…"])("renders %s as math, not TeX source", async (stem) => {
    await preloadMath();
    const { container } = render(<MathText text={stem} />);
    await vi.waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
    expect(container.querySelector(".katex-html")?.textContent).not.toContain("\\");
    expect(container.textContent).not.toContain("$");
  });
});
