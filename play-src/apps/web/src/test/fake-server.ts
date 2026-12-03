// The network boundary for screen tests: a fake WebSocket the test drives as if it were the
// game server, and a fetch stub for the HTTP routes. Everything above the boundary (the
// socket hook, the screens, the components) is the real code.
import type { ClientMessage, HostView, PlayerView, ServerMessage } from "@bitblitz/schema";
import { act } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { vi } from "vitest";

type Listener = (event: unknown) => void;

export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  readyState = 0;
  /** What the app sent, parsed. */
  readonly sent: ClientMessage[] = [];
  private listeners = new Map<string, Set<Listener>>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string) {
    if (this.readyState !== 1) throw new Error("send on a socket that is not open");
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(code = 1000) {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.emit("close", { code });
  }

  // ---- the server's side ----

  serverOpens() {
    this.readyState = 1;
    this.emit("open", {});
  }

  serverSends(message: ServerMessage) {
    this.emit("message", { data: JSON.stringify(message) });
  }

  /** The connection dies (Wi-Fi drop): 1006 is "abnormal closure". */
  serverDrops(code = 1006) {
    this.readyState = 3;
    this.emit("close", { code });
  }

  private emit(type: string, event: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

/**
 * Replaces WebSocket with the fake. The returned controller talks to the most recent
 * socket, which is the live one after a reconnect.
 */
export function installFakeServer() {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  const current = () => {
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("the app has not opened a socket");
    return socket;
  };
  return {
    get socket() {
      return current();
    },
    get socketCount() {
      return FakeWebSocket.instances.length;
    },
    accept() {
      act(() => current().serverOpens());
    },
    send(message: ServerMessage) {
      act(() => current().serverSends(message));
    },
    view(view: HostView | PlayerView) {
      act(() => current().serverSends({ type: "view", view }));
    },
    drop(code?: number) {
      act(() => current().serverDrops(code));
    },
    /** Every message the app sent, across reconnects. */
    sent(): ClientMessage[] {
      return FakeWebSocket.instances.flatMap((s) => s.sent);
    },
    commands() {
      return this.sent().flatMap((m) => (m.type === "command" ? [m.command] : []));
    },
  };
}

export type FakeServer = ReturnType<typeof installFakeServer>;

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** Stubs fetch with one handler; tests answer the routes they care about. */
export function stubFetch(route: Route) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => route(String(input), init));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

export const offline = (): never => {
  throw new TypeError("Failed to fetch");
};

/** Motion animations finish at once, so AnimatePresence swaps screens without waiting for exits. */
export function skipAnimations() {
  MotionGlobalConfig.skipAnimations = true;
}

/** Puts a phone-sized viewport in place (useViewport reads it on mount). */
export function setViewport(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
}
