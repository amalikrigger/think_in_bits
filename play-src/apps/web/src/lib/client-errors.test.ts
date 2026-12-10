// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubFetch } from "../test/fake-server";
import { CLIENT_ERROR_BUDGET, reportClientError, resetClientErrorBudget } from "./api";
import { installGlobalErrorHandlers } from "./client-errors";

// Errors outside React (handlers, timers, promises) reach the class log too, but a page can
// send at most 5, so an error in a loop can't flood the server.

let fetch: ReturnType<typeof stubFetch>;
let uninstall: () => void;
beforeEach(() => {
  resetClientErrorBudget();
  fetch = stubFetch(() => new Response(null, { status: 204 }));
  uninstall = installGlobalErrorHandlers();
});
afterEach(() => {
  uninstall();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, string>);

function rejection(reason: unknown): Event {
  // jsdom has no PromiseRejectionEvent; the handler only reads `reason`.
  return Object.assign(new Event("unhandledrejection"), { reason });
}

describe("global error handlers", () => {
  it("report an uncaught error and an unhandled rejection with the student's game code", () => {
    window.history.replaceState(null, "", "/play/?c=482913");
    window.dispatchEvent(new ErrorEvent("error", { message: "boom", error: new TypeError("x is undefined") }));
    window.dispatchEvent(rejection(new Error("socket closed")));

    expect(bodies()).toEqual([
      expect.objectContaining({ role: "player", code: "482913", message: "TypeError: x is undefined", path: "/play/" }),
      expect.objectContaining({ role: "player", code: "482913", message: "Error: socket closed" }),
    ]);
  });

  it(`stop after ${CLIENT_ERROR_BUDGET} reports in a page load`, () => {
    expect(CLIENT_ERROR_BUDGET).toBe(5);
    for (let i = 0; i < 12; i++) window.dispatchEvent(new ErrorEvent("error", { message: `boom ${i}`, error: new Error(`boom ${i}`) }));
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(bodies().at(-1)?.message).toBe("Error: boom 4");
  });

  it("ignore browser noise, so it can't spend the budget", () => {
    window.dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed with undelivered notifications." }));
    window.dispatchEvent(new ErrorEvent("error", { message: "Script error." }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it("name a non-Error rejection by its type only, since an object could hold a nickname", () => {
    window.dispatchEvent(rejection({ nickname: "Ada" }));
    expect(bodies()[0]?.message).toBe("Non-Error thrown (object)");
    expect(JSON.stringify(bodies())).not.toContain("Ada");
  });
});

describe("reportClientError", () => {
  it("trims fields to the server's limits and drops a code that isn't 6 digits", () => {
    reportClientError({ role: "host", code: "12ab", message: "m".repeat(900), stack: "s".repeat(5000), path: "/p".repeat(300) });
    const [body] = bodies();
    expect(body?.message).toHaveLength(500);
    expect(body?.stack).toHaveLength(2000);
    expect(body?.path).toHaveLength(200);
    expect(body).not.toHaveProperty("code");
  });

  it("never throws, even when the network is down", () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(reportClientError({ role: "player", message: "x" })).toBe(true);
  });
});
