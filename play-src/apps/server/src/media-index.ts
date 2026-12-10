// Uploaded media names, kept under one key apart from the bytes. Listing the `media:` keys
// instead would load every image (up to 40 MB) into memory each time the teacher reconnects.

export const MEDIA_INDEX_KEY = "media-index";
export const MEDIA_PREFIX = "media:";

/** The slice of Durable Object storage this needs, so it can be tested without a runtime. */
export type MediaStorage = {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  put<T>(key: string, value: T): Promise<void>;
};

/**
 * The uploaded media names, from the index. A game saved before the index existed is listed
 * the slow way once, and its index is written then.
 */
export async function mediaNames(storage: MediaStorage): Promise<string[]> {
  const index = await storage.get<string[]>(MEDIA_INDEX_KEY);
  if (index) return index;
  const names = [...(await storage.list({ prefix: MEDIA_PREFIX })).keys()].map((k) => k.slice(MEDIA_PREFIX.length));
  await storage.put(MEDIA_INDEX_KEY, names);
  return names;
}

/** The index after storing `name`, or null when that would go over `maxFiles`. Replacing a file is always allowed. */
export function indexWith(names: string[], name: string, maxFiles: number): string[] | null {
  if (names.includes(name)) return names;
  return names.length >= maxFiles ? null : [...names, name];
}
