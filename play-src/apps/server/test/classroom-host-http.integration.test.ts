import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOGIN_OVERFLOW_MAX } from "../src/rate-limit";
import { answer, hostViewWhere, quiz, single } from "./classroom-helpers";
import { hostGame, joinAs, startServer, TEST_PASSPHRASE, type TestServer } from "./harness";

// The teacher's HTTP side under classroom conditions: the results file students' nicknames end
// up in, image uploads, and logging in from a school network that every student shares.

let server: TestServer;
beforeAll(async () => {
  server = await startServer();
}, 60_000);
afterAll(async () => {
  await server?.close();
});

/** Splits RFC 4180 CSV (quoted fields, doubled quotes, CRLF rows) into cells. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\r" && text[i + 1] === "\n") row.push(cell), rows.push(row), (row = []), (cell = ""), i++;
    else cell += ch;
  }
  return rows;
}

describe("results CSV", () => {
  it("neutralises nicknames a spreadsheet would run as formulas and keeps commas and quotes intact", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const typed = ['=HYPERLINK("x")', "+1+1", "-2+3", "@SUM(A1)", " =1+1", "＝2+2", "Comma, Ann", 'Say "hi"', "Renamed"];
    const players = [];
    for (const nickname of typed) players.push(await joinAs(server, code, nickname));
    // The teacher can rename freely (no profanity filter), so the same rule must cover renames.
    const renamed = players.at(-1)!.welcome.playerId;
    host.command({ kind: "rename", playerId: renamed, nickname: "=cmd|'/C calc'!A0" });
    await hostViewWhere(host, (v) => v.players.some((p) => p.id === renamed && p.nickname.startsWith("=cmd")));

    host.command({ kind: "start" });
    await players[0]!.player.waitForPhase("question", 8000);
    for (const { player } of players) await answer(player, 0, [0]);
    await host.waitForPhase("reveal");
    host.press("next");
    await host.waitForPhase("podium");

    const response = await fetch(`${server.api}/api/games/${code}/results.csv`, { headers: { "X-Host-Key": hostKey } });
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe(`attachment; filename="bitblitz-${code}-results.csv"`);
    const [header, ...rows] = parseCsv(await response.text());
    expect(header).toEqual(["rank", "nickname", "team", "score", "correct", "Q1"]);
    expect(rows.map((r) => r[1]).sort()).toEqual(
      ["'=HYPERLINK(\"x\")", "'+1+1", "'-2+3", "'@SUM(A1)", "'=1+1", "'=2+2", "Comma, Ann", 'Say "hi"', "'=cmd|'/C calc'!A0"].sort(),
    );
    // Nothing anywhere in the file starts like a formula.
    for (const cell of rows.flat()) expect(cell).not.toMatch(/^[=+\-@\t\r]/);
    expect(rows.every((r) => r.length === header!.length)).toBe(true);
    for (const c of [host, ...players.map((p) => p.player)]) c.close();
  }, 60_000);
});

describe("image uploads", () => {
  const put = (code: string, hostKey: string, name: string, body: Uint8Array<ArrayBuffer>, type = "image/png") =>
    fetch(`${server.api}/api/games/${code}/media/${name}`, { method: "PUT", headers: { "X-Host-Key": hostKey, "Content-Type": type }, body });
  const MiB = 1024 * 1024;

  it("accepts an image of exactly 1 MB and refuses one byte more", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    expect((await put(code, hostKey, "exact.png", new Uint8Array(MiB))).status).toBe(200);
    const served = await fetch(`${server.api}/api/games/${code}/media/exact.png`);
    expect(served.headers.get("Content-Type")).toBe("image/png");
    expect((await served.arrayBuffer()).byteLength).toBe(MiB);

    const tooBig = await put(code, hostKey, "big.png", new Uint8Array(MiB + 1));
    expect(tooBig.status).toBe(413);
    expect((await fetch(`${server.api}/api/games/${code}/media/big.png`)).status).toBe(404);
    host.close();
  }, 30_000);

  it("holds 40 images per game, refuses a 41st, but still lets the teacher replace one", async () => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const statuses = [];
    for (let i = 1; i <= 40; i++) statuses.push((await put(code, hostKey, `img${i}.png`, new Uint8Array([i]))).status);
    expect(statuses.every((s) => s === 200)).toBe(true);

    const extra = await put(code, hostKey, "img41.png", new Uint8Array([41]));
    expect(extra.status).toBe(400);
    expect(await extra.json()).toEqual({ error: "too_many" });

    expect((await put(code, hostKey, "img40.png", new Uint8Array([99]))).status).toBe(200);
    expect(new Uint8Array(await (await fetch(`${server.api}/api/games/${code}/media/img40.png`)).arrayBuffer())).toEqual(new Uint8Array([99]));
    host.close();
  }, 60_000);

  it.each([
    ["a space", "circle 1.png"],
    ["accented letters", "círculo.png"],
  ])("accepts a file name with %s, as teachers name files", async (_label, name) => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    expect((await put(code, hostKey, encodeURIComponent(name), new Uint8Array([1]))).status).toBe(200);
    expect((await fetch(`${server.api}/api/games/${code}/media/${encodeURIComponent(name)}`)).status).toBe(200);
    host.close();
  }, 20_000);

  it.each([
    ["a path", encodeURIComponent("../secret.png")],
    ["a leading dot", ".hidden.png"],
    ["a plus sign", encodeURIComponent("circle+1.png")],
    ["81 characters", `${"a".repeat(77)}.png`],
    ["broken percent-encoding", "bad%E0%A4%A.png"],
  ])("refuses a file name with %s and stores nothing", async (_label, segment) => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const response = await put(code, hostKey, segment, new Uint8Array([1]));
    expect(response.ok).toBe(false);
    expect((await fetch(`${server.api}/api/games/${code}/media/${segment}`)).ok).toBe(false);
    host.close();
  }, 20_000);

  it.each(["text/html", "application/javascript", ""])("refuses a file sent as %j", async (type) => {
    const { host, code, hostKey } = await hostGame(server, quiz([single("Q1")]));
    const response = await put(code, hostKey, "page.png", new TextEncoder().encode("<script>alert(1)</script>"), type);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "bad_type" });
    host.close();
  }, 20_000);
});

// Login limits are per client IP, plus one shared budget for over-limit checks, so each
// scenario gets its own server and the IPs are spelled out.
const loginFrom = (target: TestServer, ip: string, passphrase: string) =>
  target.client.login(passphrase, { "CF-Connecting-IP": ip });

describe("teacher login from a school network every student shares", () => {
  let school: TestServer;
  beforeAll(async () => {
    school = await startServer();
  }, 60_000);
  afterAll(async () => {
    await school?.close();
  });

  it("a burst of parallel wrong guesses gets exactly 5 checked tries, the rest are refused as too many", async () => {
    const statuses = await Promise.all(Array.from({ length: 10 }, (_, i) => loginFrom(school, "10.1.1.1", `guess ${i}`).then((r) => r.status)));
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  }, 60_000);
});

describe("the shared budget for over-limit login checks", () => {
  let school: TestServer;
  beforeAll(async () => {
    school = await startServer();
  }, 60_000);
  afterAll(async () => {
    await school?.close();
  });

  it("lets the teacher in past the limit until the shared budget is spent, then only an address under its own limit gets in", async () => {
    const SCHOOL = "203.0.113.10";
    const ELSEWHERE = "198.51.100.20";
    const HOTSPOT = "192.0.2.30";

    // Students at school spend the school's own 5 tries; the teacher, same IP, still gets in (1 shared check).
    for (let i = 0; i < 5; i++) expect((await loginFrom(school, SCHOOL, `student guess ${i}`)).status).toBe(401);
    const firstLogin = await loginFrom(school, SCHOOL, TEST_PASSPHRASE);
    expect(firstLogin.status).toBe(200);
    const { device } = (await firstLogin.json()) as { device: string };

    // Someone elsewhere spends their own 5 tries and then the rest of the shared budget.
    for (let i = 0; i < 5; i++) expect((await loginFrom(school, ELSEWHERE, `guess ${i}`)).status).toBe(401);
    for (let i = 0; i < LOGIN_OVERFLOW_MAX - 1; i++) expect((await loginFrom(school, ELSEWHERE, `more ${i}`)).status).toBe(429);

    // Students spend the school's tries again: now even the right passphrase from school waits.
    for (let i = 0; i < 5; i++) expect((await loginFrom(school, SCHOOL, `again ${i}`)).status).toBe(401);
    const teacher = await loginFrom(school, SCHOOL, TEST_PASSPHRASE);
    expect(teacher.status).toBe(429);
    expect(Number(teacher.headers.get("Retry-After"))).toBeGreaterThan(0);

    // An address that is under its own limit is not affected by the shared budget.
    expect((await loginFrom(school, HOTSPOT, TEST_PASSPHRASE)).status).toBe(200);

    // The teacher's own laptop, trusted since its first login, is never locked out by others.
    const laptop = await school.client.login(TEST_PASSPHRASE, { "CF-Connecting-IP": SCHOOL, "X-Host-Device": device });
    expect(laptop.status).toBe(200);
  }, 120_000);

  it("a trusted-device token still needs the passphrase, has its own limit, and can't be forged", async () => {
    const IP = "203.0.113.77";
    const first = await loginFrom(school, IP, TEST_PASSPHRASE);
    const { device } = (await first.json()) as { device: string };
    const asDevice = (passphrase: string, token = device) => school.client.login(passphrase, { "CF-Connecting-IP": IP, "X-Host-Device": token });
    for (let i = 0; i < 5; i++) expect((await asDevice(`wrong ${i}`)).status).toBe(401);
    expect((await asDevice(TEST_PASSPHRASE)).status).toBe(429);
    // A tampered token is just ignored: the request falls back to the IP's own limit.
    // Change a character in the middle of the signature: the last base64url character can
    // carry only padding bits, so changing it may decode to the same signature.
    const at = device.lastIndexOf(".") + 10;
    const forged = device.slice(0, at) + (device[at] === "A" ? "B" : "A") + device.slice(at + 1);
    expect((await school.client.login(TEST_PASSPHRASE, { "CF-Connecting-IP": "203.0.113.78", "X-Host-Device": forged })).status).toBe(200);
  }, 60_000);
});
