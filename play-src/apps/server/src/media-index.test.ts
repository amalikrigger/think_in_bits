import { describe, expect, it } from "vitest";
import { indexWith, MEDIA_INDEX_KEY, mediaNames, type MediaStorage } from "./media-index";

/** A Map-backed stand-in for Durable Object storage that counts full listings. */
function fakeStorage(entries: Record<string, unknown>) {
  const data = new Map(Object.entries(entries));
  let lists = 0;
  const storage: MediaStorage = {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    list: async <T>({ prefix }: { prefix: string }) => {
      lists++;
      return new Map([...data].filter(([k]) => k.startsWith(prefix))) as Map<string, T>;
    },
    put: async <T>(key: string, value: T) => void data.set(key, value),
  };
  return { storage, data, lists: () => lists };
}

const image = { contentType: "image/png", bytes: new ArrayBuffer(4) };

describe("the media index", () => {
  it("lists names from the index without reading the images", async () => {
    // The index is the source: a name in it is listed even if its bytes were never read.
    const fake = fakeStorage({ [MEDIA_INDEX_KEY]: ["a.png", "b.png"], "media:a.png": image });
    expect(await mediaNames(fake.storage)).toEqual(["a.png", "b.png"]);
    expect(fake.lists()).toBe(0);
  });

  it("lists a game saved before the index existed the slow way once, then writes the index", async () => {
    const fake = fakeStorage({ "media:a.png": image, "media:b.png": image, game: {} });
    expect((await mediaNames(fake.storage)).sort()).toEqual(["a.png", "b.png"]);
    expect((fake.data.get(MEDIA_INDEX_KEY) as string[]).sort()).toEqual(["a.png", "b.png"]);
    expect(await mediaNames(fake.storage)).toHaveLength(2);
    expect(fake.lists()).toBe(1);
  });

  it("writes an empty index for a game with no media, so the next reconnect does not list again", async () => {
    const fake = fakeStorage({ game: {} });
    expect(await mediaNames(fake.storage)).toEqual([]);
    expect(await mediaNames(fake.storage)).toEqual([]);
    expect(fake.lists()).toBe(1);
  });
});

describe("adding a name to the index", () => {
  it("appends a new name and keeps a replaced one once", () => {
    expect(indexWith(["a.png"], "b.png", 40)).toEqual(["a.png", "b.png"]);
    expect(indexWith(["a.png", "b.png"], "a.png", 40)).toEqual(["a.png", "b.png"]);
  });

  it("refuses a new name at the cap but still allows replacing one", () => {
    const full = Array.from({ length: 40 }, (_, i) => `f${i}.png`);
    expect(indexWith(full, "new.png", 40)).toBeNull();
    expect(indexWith(full, "f3.png", 40)).toBe(full);
    expect(indexWith(full.slice(1), "new.png", 40)).toHaveLength(40);
  });
});
