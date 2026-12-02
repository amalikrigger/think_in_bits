import { describe, expect, it } from "vitest";
import { httpsRedirect, readBodyLimited } from "./http";

describe("httpsRedirect", () => {
  it("builds the https address with host, port, path and query", () => {
    expect(httpsRedirect("http://bitblitz.gcoat.workers.dev/api/games/123456?a=1")).toBe("https://bitblitz.gcoat.workers.dev/api/games/123456?a=1");
    expect(httpsRedirect("http://127.0.0.1:8787/api/health")).toBe("https://127.0.0.1:8787/api/health");
  });
  it("leaves https alone", () => {
    expect(httpsRedirect("https://bitblitz.gcoat.workers.dev/api/health")).toBeNull();
  });
});

/** A stream of `count` chunks of `size` bytes that records how many chunks were pulled. */
function countingStream(count: number, size: number): { stream: ReadableStream<Uint8Array>; pulled: () => number } {
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= count) return controller.close();
      pulled++;
      controller.enqueue(new Uint8Array(size).fill(97));
    },
  });
  return { stream, pulled: () => pulled };
}

describe("readBodyLimited", () => {
  it("returns the whole body when it fits", async () => {
    const { stream } = countingStream(4, 1000);
    expect((await readBodyLimited(stream, 4096))?.byteLength).toBe(4000);
  });

  it("stops reading a huge body just past the limit (no Content-Length needed)", async () => {
    const { stream, pulled } = countingStream(5000, 1024); // 5 MB on offer
    expect(await readBodyLimited(stream, 4096)).toBeNull();
    expect(pulled()).toBeLessThanOrEqual(6);
  });

  it("treats a missing body as empty", async () => {
    expect((await readBodyLimited(null, 10))?.byteLength).toBe(0);
  });
});
