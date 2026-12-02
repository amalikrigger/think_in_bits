// Small HTTP helpers with no Workers runtime imports, so they are unit-testable in Node.

/** The https address for a plain http URL, or null when it is already https. */
export function httpsRedirect(href: string): string | null {
  const url = new URL(href);
  return url.protocol === "http:" ? `https://${url.host}${url.pathname}${url.search}` : null;
}

/**
 * Reads a request body, stopping as soon as it passes `maxBytes`. Content-Length alone is not
 * enough: a chunked request has none, and `request.text()` would buffer all of it (up to the
 * platform's 100 MB) before any size check. Returns null when the body is too large.
 */
export async function readBodyLimited(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
