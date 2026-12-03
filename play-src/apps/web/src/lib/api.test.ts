// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, stubFetch } from "../test/fake-server";
import { hostLogin } from "./api";
import { hostDevice } from "./storage";

// The server gives a laptop that logged in once a trusted-device token, so that laptop has
// its own login limit and students guessing from the same school IP can't lock it out.

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("hostLogin and the trusted-device token", () => {
  it("saves the device token from a successful login, in localStorage only", async () => {
    stubFetch(() => json({ token: "t", expiresAt: 1, device: "device-1" }));
    expect(await hostLogin("pass")).toEqual({ ok: true, token: "t", expiresAt: 1 });
    expect(hostDevice.get()).toBe("device-1");
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain("device-1");
  });

  it("sends the saved device token with every login, and replaces it with the new one", async () => {
    hostDevice.set("device-1");
    const fetch = stubFetch(() => json({ token: "t", expiresAt: 1, device: "device-2" }));
    await hostLogin("pass");
    expect(fetch.mock.calls[0]![1]?.headers).toMatchObject({ "X-Host-Device": "device-1" });
    expect(hostDevice.get()).toBe("device-2");
  });

  it("sends no device header on a first login, and keeps the token after a wrong passphrase", async () => {
    const fetch = stubFetch(() => json({ error: "That passphrase isn't right." }, 401));
    await hostLogin("wrong");
    expect(fetch.mock.calls[0]![1]?.headers).not.toHaveProperty("X-Host-Device");

    hostDevice.set("device-1");
    await hostLogin("wrong");
    expect(hostDevice.get()).toBe("device-1");
  });
});
