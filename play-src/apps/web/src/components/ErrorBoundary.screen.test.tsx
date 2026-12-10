// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetClientErrorBudget } from "../lib/api";
import { stubFetch } from "../test/fake-server";
import { ErrorBoundary } from "./ErrorBoundary";

// A render error mid-class shows a calm screen instead of a blank one, and the error reaches
// the server's class log exactly once.

function Broken(): never {
  throw new Error("tile index out of range");
}

let fetch: ReturnType<typeof stubFetch>;
beforeEach(() => {
  resetClientErrorBudget();
  fetch = stubFetch(() => new Response(null, { status: 204 }));
  // React logs caught render errors; the test only cares what the page shows and reports.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.location.hash = "";
});

describe("error boundary", () => {
  it("shows the fallback with a Reload button, and reports the error once", async () => {
    const reload = vi.fn();
    window.location.hash = "#host";
    render(
      <ErrorBoundary reload={reload}>
        <Broken />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Reconnecting…");
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).toHaveBeenCalledTimes(1);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toMatch(/\/api\/client-log$/);
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ role: "host", message: "Error: tile index out of range" });
    expect(body.stack).toContain("tile index out of range");
  });

  it("renders its children when nothing breaks, and reports nothing", () => {
    render(
      <ErrorBoundary>
        <p>Question 1</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText("Question 1")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reloads by itself once, but not again within a minute (no reload loop)", () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    const first = render(
      <ErrorBoundary reload={reload}>
        <Broken />
      </ErrorBoundary>,
    );
    act(() => vi.advanceTimersByTime(5000));
    expect(reload).toHaveBeenCalledTimes(1);
    first.unmount();

    render(
      <ErrorBoundary reload={reload}>
        <Broken />
      </ErrorBoundary>,
    );
    act(() => vi.advanceTimersByTime(30_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
