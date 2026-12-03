// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubFetch, skipAnimations } from "../test/fake-server";
import { aHostView, anEntry, CODE } from "../test/views";
import { Results } from "./Results";

// The podium for the class, then the teacher's review and CSV export. The results download
// is stubbed at fetch; the browser's save is stubbed at the link click.

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

const game = { code: CODE, hostKey: "host-key" };
const top = [anEntry(1, "Ada", 5400), anEntry(2, "Grace 🦊", 4800), anEntry(3, "Supercalifragilistic", 4100), anEntry(4, "Max", 900)];
const review = [
  { index: 0, prompt: "What is $2+2$?", type: "single" as const, correctRate: 0.9, answeredRate: 1, skipped: false },
  { index: 1, prompt: "Centre of the circle?", type: "single" as const, correctRate: 0.25, answeredRate: 0.8, skipped: false },
  { index: 2, prompt: "Skipped one", type: "multi" as const, correctRate: 0, answeredRate: 0, skipped: true },
];

beforeEach(() => skipAnimations());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("podium", () => {
  it("names the top three with their points", () => {
    render(<Results view={aHostView({ phase: "podium", podium: top.slice(0, 3), leaderboard: top })} game={game} />);
    expect(screen.getByRole("heading", { name: "And the winners are…" })).toBeInTheDocument();
    const podium = within(screen.getByRole("list", { name: "Podium" }));
    expect(podium.getByRole("listitem", { name: "First: Ada, 5400 points" })).toBeInTheDocument();
    expect(podium.getByRole("listitem", { name: "Second: Grace 🦊, 4800 points" })).toBeInTheDocument();
    expect(podium.getByRole("listitem", { name: "Third: Supercalifragilistic, 4100 points" })).toBeInTheDocument();
  });

  it("copes with a game of one player", () => {
    render(<Results view={aHostView({ phase: "ended", podium: top.slice(0, 1), leaderboard: top.slice(0, 1) })} game={game} />);
    expect(screen.getAllByRole("listitem", { name: /^(First|Second|Third)/ })).toHaveLength(1);
  });

  it("says so when nobody scored", () => {
    render(<Results view={aHostView({ phase: "ended", podium: [], leaderboard: [] })} game={game} />);
    expect(screen.getByText("No scores to show.")).toBeInTheDocument();
  });
});

describe("answer review", () => {
  it("is hidden on the podium and shown once the game has ended", async () => {
    render(<Results view={aHostView({ phase: "podium", podium: top.slice(0, 3), leaderboard: top, review })} game={game} />);
    expect(screen.queryByRole("region", { name: "Answer review, most missed first" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Answer review" }));
    expect(screen.getByRole("button", { name: "Hide answer review" })).toHaveAttribute("aria-expanded", "true");
  });

  it("lists played questions most missed first, leaving out skipped ones, beside the full standings", () => {
    render(<Results view={aHostView({ phase: "ended", podium: top.slice(0, 3), leaderboard: top, review })} game={game} />);
    expect(screen.getByRole("heading", { name: "Final results" })).toBeInTheDocument();

    const missed = within(screen.getByRole("region", { name: "Answer review, most missed first" })).getAllByRole("listitem");
    expect(missed.map((li) => li.textContent)).toEqual([
      expect.stringContaining("25% correct · 80% answered"),
      expect.stringContaining("90% correct · 100% answered"),
    ]);
    expect(screen.queryByText("Skipped one")).not.toBeInTheDocument();

    const standings = within(screen.getByRole("region", { name: "Full standings" })).getAllByRole("listitem");
    expect(standings).toHaveLength(4);
    expect(standings[3]).toHaveTextContent("4Max900");
  });
});

describe("CSV download", () => {
  it("fetches the results with the host key and saves them under the game's name", async () => {
    const fetch = stubFetch(() => new Response("rank,nickname,score\n1,Ada,5400\n", { status: 200 }));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:results"), revokeObjectURL: vi.fn() }));
    const saved: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this);
    });
    render(<Results view={aHostView({ phase: "ended", podium: top.slice(0, 3), leaderboard: top })} game={game} />);

    await userEvent.click(screen.getByRole("button", { name: "Download results (CSV)" }));

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toContain(`/api/games/${CODE}/results.csv`);
    expect(init?.headers).toEqual({ "X-Host-Key": "host-key" });
    expect(saved.map((a) => a.download)).toEqual([`bitblitz-${CODE}-results.csv`]);
    expect(screen.getByRole("button", { name: "Download results (CSV)" })).toBeEnabled();
  });

  it("says so when the download fails, and lets the teacher try again", async () => {
    stubFetch(() => new Response(null, { status: 403 }));
    render(<Results view={aHostView({ phase: "ended", podium: top.slice(0, 3), leaderboard: top })} game={game} />);
    await userEvent.click(screen.getByRole("button", { name: "Download results (CSV)" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't download the results.");
    expect(screen.getByRole("button", { name: "Download results (CSV)" })).toBeEnabled();
  });
});
