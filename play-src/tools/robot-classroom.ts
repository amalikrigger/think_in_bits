import type { HostView, PlayerView } from "@bitblitz/schema";
import { devices, webkit, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { launchBrowser } from "./lib/browser";
import {
  appears,
  bodyText,
  bot,
  countAnswerFrames,
  disappears,
  EVIDENCE_DIR,
  eventually,
  game,
  HOST,
  hostView,
  joinByLink,
  joinByTyping,
  lockedIn,
  multi,
  pageOverflow,
  phone,
  PLAYER,
  playerView,
  questionOpen,
  reconnectingBadge,
  Scenario,
  seats,
  answeredCount,
  single,
  sleep,
  tapTarget,
  tile,
  tiles,
  trueFalse,
  WEB,
} from "./lib/classroom";
import { API, DEV_PASSPHRASE } from "./lib/client";

// Robot classroom scenarios: the messy conditions of a real lesson (Wi-Fi drops, locked phones,
// Back buttons, double taps, slow networks, rotation, two tabs, a closed projector tab, typos,
// late joiners, small phones) played through the real web app in a real browser against the
// running dev server, plus the main flow in WebKit (Safari, iPads) and on a Chromium iPad profile.
// Each scenario reports PASS, FAIL (with expected vs actual) or QUESTION (spec-silent).
// Needs `pnpm dev`. Usage:
//   corepack pnpm --filter @bitblitz/tools exec tsx robot-classroom.ts [scenario numbers…]
// Screenshots of failing scenarios go to BITBLITZ_EVIDENCE (default: <tmp>/bitblitz-robot-classroom).

const SCENARIO_TIMEOUT_MS = 150_000;

// ---------------------------------------------------------------- 1. Wi-Fi drops mid-question

async function wifiDropMidQuestion(s: Scenario, browser: Browser) {
  const { code, host } = await game(s, "Robot: Wi-Fi drop", [trueFalse("Q1 warm-up", 30), trueFalse("Q2 while the Wi-Fi drops", 45)]);
  const { context, page } = await phone(s, browser, "wren-phone");
  await joinByLink(page, code, "Wren");
  const other = await bot(s, code, "Bot");
  host.command({ kind: "start" });
  await tile(page, 1).click({ timeout: 10_000 });
  other.send({ type: "answer", questionIndex: 0, choice: [1] });
  await host.waitForPhase("reveal");
  const before = seats(host, "Wren")[0]!;
  host.press("next");
  await host.waitForPhase("leaderboard");
  host.press("next");
  await questionOpen(host, 1);
  await tile(page, 1).waitFor({ timeout: 10_000 });

  await context.setOffline(true);
  s.check("the phone shows 'Reconnecting' when the Wi-Fi drops", await appears(reconnectingBadge(page), 5000), (await bodyText(page)).slice(0, 100));
  // A tap while offline must not vanish silently.
  await tile(page, 1).click({ timeout: 3000 }).catch(() => undefined);
  const notice = page.getByRole("alert").filter({ hasText: "Not connected" });
  s.check("a tap while offline says 'Not connected' instead of pretending it was sent", await appears(notice, 3000), (await bodyText(page)).slice(0, 120));
  await sleep(4000); // ~5 s offline in all
  await context.setOffline(false);

  const back = await disappears(reconnectingBadge(page), 20_000);
  s.check("the 'Reconnecting' banner goes away by itself when the Wi-Fi returns", back);
  const sameSeat = await eventually(() => {
    const w = seats(host, "Wren");
    return w.length === 1 && w[0]!.connected && w[0]!.id === before.id;
  }, 10_000);
  const w = seats(host, "Wren");
  s.check("the projector still has one Wren, same seat, connected", sameSeat, JSON.stringify(w.map((p) => [p.id === before.id, p.connected])));
  s.check("Wren keeps her score", w[0]?.score === before.score, `${before.score} → ${w[0]?.score}`);
  const stillOpen = hostView(host).phase === "question" && (hostView(host).timer?.msRemaining ?? 0) > 0;
  s.check("the question is still open after the blip", stillOpen, `${hostView(host).phase}`);
  const tilesBack = await appears(tile(page, 1), 5000);
  s.check("the phone shows the answer tiles again (the failed tap did not lock them)", tilesBack, (await bodyText(page)).slice(0, 100));
  if (tilesBack) await tile(page, 1).click();
  s.check("Wren can still answer: 'Locked in!'", await appears(lockedIn(page), 5000));
  s.check("the projector counts her answer", await eventually(() => answeredCount(host) === 1, 5000), String(answeredCount(host)));
  other.send({ type: "answer", questionIndex: 1, choice: [1] });
  await host.waitForPhase("reveal");
  s.check("after the reveal her phone shows 'Correct!'", await appears(page.getByRole("heading", { name: "Correct!" }), 8000), (await bodyText(page)).slice(0, 100));
  s.check("and her score went up", (seats(host, "Wren")[0]?.score ?? 0) > before.score);
}

// ---------------------------------------------------------------- 2. phone locked / backgrounded

async function backgroundAndReturn(s: Scenario, browser: Browser) {
  const { code, host } = await game(s, "Robot: background", [trueFalse("Q1 locked phone", 60), trueFalse("Q2 after reopening", 60)]);
  const { context, page } = await phone(s, browser, "wren-phone");
  const frames = countAnswerFrames(page);
  await joinByLink(page, code, "Wren");
  const other = await bot(s, code, "Bot");
  const seat = seats(host, "Wren")[0]!;
  host.command({ kind: "start" });
  await tile(page, 1).waitFor({ timeout: 10_000 });

  // (a) Phone locked for 25 s: the page goes hidden, and its clock jumps on wake. The app is
  // meant to distrust a socket after 20 s away and reconnect. Date.now is shifted rather than
  // waiting 25 s; performance.now (the question clock) is untouched.
  const socketsBefore = frames.sockets;
  // Scripts as strings: tsx's name helper (__name) does not exist inside the page.
  await page.evaluate(`(() => {
    window.__hidden = true;
    window.__offset = 0;
    const realNow = Date.now.bind(Date);
    Date.now = function () { return realNow() + window.__offset; };
    Object.defineProperty(document, "visibilityState", { configurable: true, get: function () { return window.__hidden ? "hidden" : "visible"; } });
    Object.defineProperty(document, "hidden", { configurable: true, get: function () { return window.__hidden; } });
    document.dispatchEvent(new Event("visibilitychange"));
  })()`);
  await sleep(1000);
  await page.evaluate(`(() => {
    window.__offset = 25000;
    window.__hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
  })()`);
  const reconnected = await eventually(() => frames.sockets > socketsBefore, 5000);
  s.check("after 25 s locked, the phone opens a fresh connection on wake", reconnected, `game sockets ${socketsBefore} → ${frames.sockets}`);
  const oneSeat = await eventually(() => {
    const w = seats(host, "Wren");
    return w.length === 1 && w[0]!.id === seat.id && w[0]!.connected;
  }, 8000);
  s.check("on wake Wren is back in the same seat (one Wren, connected)", oneSeat, JSON.stringify(seats(host, "Wren")));
  s.check("the phone still shows the open question", await appears(tile(page, 1), 5000), (await bodyText(page)).slice(0, 100));
  await tile(page, 1).click();
  s.check("she can answer after waking", await appears(lockedIn(page), 5000));
  other.send({ type: "answer", questionIndex: 0, choice: [1] });
  await host.waitForPhase("reveal");
  const scoreAfterQ1 = seats(host, "Wren")[0]!.score;
  s.check("her answer scored", scoreAfterQ1 > 0, String(scoreAfterQ1));

  // (b) iOS kills a background tab: close it, reopen from the QR link (?c=) in the same browser.
  await page.close();
  await eventually(() => seats(host, "Wren")[0]?.connected === false, 8000);
  const reopened = s.track("wren-reopened-link", await context.newPage());
  await reopened.goto(`${PLAYER}?c=${code}`);
  await sleep(1500);
  const reopenText = await bodyText(reopened);
  s.check("reopening the link resumes the seat without asking for a nickname", !(await reopened.locator("#nickname").isVisible()) && /Correct|You're in/.test(reopenText), reopenText.slice(0, 120));
  s.check("reopened: still one Wren, same seat, same score", await eventually(() => {
    const w = seats(host, "Wren");
    return w.length === 1 && w[0]!.id === seat.id && w[0]!.connected && w[0]!.score === scoreAfterQ1;
  }, 8000), JSON.stringify(seats(host, "Wren")));
  await reopened.close();

  // (c) A student who typed the code: reopens the bare join page and types the code again.
  await eventually(() => seats(host, "Wren")[0]?.connected === false, 8000);
  const typed = s.track("wren-reopened-typed", await context.newPage());
  await typed.goto(PLAYER);
  await typed.locator("#code").fill(code);
  await typed.getByRole("button", { name: "Enter" }).click();
  await sleep(1500);
  s.check("typing the code again goes straight back into the game (no nickname step)", !(await typed.locator("#nickname").isVisible()), (await bodyText(typed)).slice(0, 120));
  host.press("next");
  await host.waitForPhase("leaderboard");
  host.press("next");
  await questionOpen(host, 1);
  s.check("the re-entered phone gets the next question and can answer", await tile(typed, 1).click({ timeout: 10_000 }).then(() => appears(lockedIn(typed), 5000), () => false));
  s.check("one Wren throughout", seats(host, "Wren").length === 1 && hostView(host).players.length === 2);
}

// ---------------------------------------------------------------- 3. Back and Forward

async function backAndForward(s: Scenario, browser: Browser) {
  const { code, host } = await game(s, "Robot: back button", [trueFalse("Q1 back button", 60)]);
  const { page } = await phone(s, browser, "wren-phone");
  await page.goto(`${API}/api/health`); // "the page they came from" (a class page, a search)
  await joinByTyping(page, code, "Wren");
  const other = await bot(s, code, "Bot");
  const seat = seats(host, "Wren")[0]!;
  s.check("after joining by typed code, the address keeps the code (?c=)", new URL(page.url()).searchParams.get("c") === code, page.url());
  host.command({ kind: "start" });
  await tile(page, 1).waitFor({ timeout: 10_000 });

  await page.goBack();
  const leftApp = !page.url().startsWith(PLAYER);
  s.note(`Back during a question goes to ${page.url()} (leaves the game; no "are you sure?" prompt)`);
  s.check("the projector sees Wren drop after Back", await eventually(() => seats(host, "Wren")[0]?.connected === false, 8000) || !leftApp);
  await page.goForward();
  s.check("Forward returns to the open question, not the code or nickname screen", await appears(tile(page, 1), 10_000), (await bodyText(page)).slice(0, 120));
  s.check("same seat after Forward (one Wren, connected)", await eventually(() => {
    const w = seats(host, "Wren");
    return w.length === 1 && w[0]!.id === seat.id && w[0]!.connected;
  }, 8000), JSON.stringify(seats(host, "Wren")));
  await tile(page, 1).click();
  s.check("she can answer after Back/Forward", await appears(lockedIn(page), 5000));

  // Back again, then the student re-opens the join page from scratch and types the code.
  await page.goBack();
  await page.goto(PLAYER);
  await page.locator("#code").fill(code);
  await page.getByRole("button", { name: "Enter" }).click();
  s.check("re-entering the code after Back resumes her locked-in answer", await appears(lockedIn(page), 8000), (await bodyText(page)).slice(0, 120));
  other.send({ type: "answer", questionIndex: 0, choice: [1] });
  await host.waitForPhase("reveal");
  s.check("her answer counted once", hostView(host).reveal?.counts.reduce((a, b) => a + b, 0) === 2, JSON.stringify(hostView(host).reveal?.counts));
  s.question("Should Back during a live question warn the student (beforeunload) instead of silently leaving the game? Spec is silent.");
}

// ---------------------------------------------------------------- 4. double tap and rapid tapping

async function doubleTap(s: Scenario, browser: Browser) {
  const options = ["A", "B", "C", "D"];
  const { code, host } = await game(s, "Robot: double tap", [
    single("Q1 double tap", options, 0, 30),
    single("Q2 rapid taps on two tiles", options, 1, 30),
    single("Q3 two touch taps", options, 2, 30),
    single("Q4 same-frame burst", options, 1, 30),
  ]);
  const { page } = await phone(s, browser, "wren-phone");
  const frames = countAnswerFrames(page);
  await joinByLink(page, code, "Wren");
  const other = await bot(s, code, "Bot");
  const alreadyAnswered = page.getByRole("alert").filter({ hasText: /already answered/ });
  host.command({ kind: "start" });

  /** `realistic`: taps a person can make (separate input events). The same-frame burst is synthetic. */
  const round = async (index: number, act: () => Promise<unknown>, correctIndex: number, label: string, realistic: boolean) => {
    await questionOpen(host, index);
    await tile(page, 1).waitFor({ timeout: 10_000 });
    await disappears(page.getByRole("alert"), 5000); // the previous round's notice, if any
    const sentBefore = frames.count;
    await act();
    await lockedIn(page).waitFor({ timeout: 5000 }).catch(() => undefined);
    const errorShown = await appears(alreadyAnswered, 1500);
    await eventually(() => answeredCount(host) === 1, 3000);
    other.send({ type: "answer", questionIndex: index, choice: [3] });
    const reveal = (await host.waitForPhase("reveal")) as HostView;
    const counts = reveal.reveal!.counts;
    const total = counts.reduce((a, b) => a + b, 0);
    const sent = frames.count - sentBefore;
    s.check(`${label}: exactly one answer counted for Wren`, total === 2 && counts[3]! >= 1, `counts ${JSON.stringify(counts)}`);
    s.check(`${label}: the first tile tapped is the one that counts`, (counts[correctIndex] ?? 0) === 1, `counts ${JSON.stringify(counts)}`);
    if (realistic) {
      s.check(`${label}: one answer message sent, and no red 'You already answered' error`, sent === 1 && !errorShown, `messages sent ${sent}, error shown ${errorShown}`);
    } else {
      s.note(`${label} (synthetic, 5 clicks in one JS task): ${sent} answer messages sent; red 'You already answered this question.' notice shown: ${errorShown}. The server counted one.`);
    }
    if (reveal.hasMoreQuestions) {
      host.press("next");
      await host.waitForPhase("leaderboard");
      host.press("next");
    }
  };

  await round(0, () => tile(page, 1).dblclick(), 0, "double-click", true);
  await round(1, async () => {
    const second = (await tile(page, 2).boundingBox())!;
    const third = (await tile(page, 3).boundingBox())!;
    await page.mouse.click(second.x + 20, second.y + 20);
    await page.mouse.click(third.x + 20, third.y + 20);
  }, 1, "rapid taps on two different tiles", true);
  await round(2, async () => {
    const box = (await tile(page, 3).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2).catch(() => undefined);
  }, 2, "two touch taps", true);
  // Five clicks dispatched inside one JS task, before React can re-render: the worst case for a client lock.
  await round(3, () => page.evaluate(`(() => {
    const buttons = Array.from(document.querySelectorAll("button")).filter(function (b) { return /^Answer \\d,/.test(b.textContent || ""); });
    const byName = function (n) { return buttons.find(function (b) { return (b.textContent || "").startsWith("Answer " + n + ","); }); };
    for (const n of [2, 3, 2, 4, 2]) byName(n).click();
  })()`), 1, "same-frame burst", false);
  s.check("Wren's final score reflects four correct answers", (seats(host, "Wren")[0]?.score ?? 0) > 3000, String(seats(host, "Wren")[0]?.score));
}

// ---------------------------------------------------------------- 5. slow network

type SocketLog = { routed: number; questionAt: Map<number, number>; answerAt: Map<number, number>; ackAt: Map<number, number>; speed: Map<number, number> };

/**
 * Routes a page's game socket through the robot, delaying every frame by `delayMs` each way,
 * and logs when the page was handed each question, when it sent its answer, and the speed
 * points the server gave. A delay of 0 gives the fast phone the same measuring path.
 */
async function routeGameSocket(page: Page, delayMs: number): Promise<SocketLog> {
  const log: SocketLog = { routed: 0, questionAt: new Map(), answerAt: new Map(), ackAt: new Map(), speed: new Map() };
  await page.routeWebSocket(/\/api\/games\/\d+\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      log.routed++;
      try {
        const msg = JSON.parse(String(m)) as { type: string; questionIndex?: number };
        if (msg.type === "answer" && msg.questionIndex !== undefined && !log.answerAt.has(msg.questionIndex)) log.answerAt.set(msg.questionIndex, Date.now());
      } catch {
        // not JSON: forward as is
      }
      setTimeout(() => server.send(m), delayMs);
    });
    server.onMessage((m) => {
      log.routed++;
      setTimeout(() => {
        ws.send(m);
        try {
          const msg = JSON.parse(String(m)) as { type: string; questionIndex?: number; view?: PlayerView };
          const v = msg.view;
          if (msg.type === "view" && v?.phase === "question" && v.question && v.question.answers[0]?.text !== undefined && !log.questionAt.has(v.question.index)) log.questionAt.set(v.question.index, Date.now());
          if (msg.type === "view" && v?.result && v.question) log.speed.set(v.question.index, v.result.points.speed);
          if (msg.type === "answer_ack" && msg.questionIndex !== undefined) log.ackAt.set(msg.questionIndex, Date.now());
        } catch {
          // not JSON
        }
      }, delayMs);
    });
  });
  return log;
}

async function slowNetwork(s: Scenario, browser: Browser) {
  const LIMIT = 20;
  const { code, host } = await game(s, "Robot: slow network", [trueFalse("Q1 on 3G", LIMIT), trueFalse("Q2 last-second answer", 6)]);
  const slow = await phone(s, browser, "slow-phone");
  const fast = await phone(s, browser, "fast-phone");
  // The page itself loads first: the dev server serves hundreds of unbundled modules, which on
  // 3G takes minutes and says nothing about the bundled production page. Then the network turns
  // to 3G before the student types the code: join, socket, question and answer all go over it.
  await slow.page.goto(PLAYER);
  await slow.page.locator("#code").waitFor();
  // HTTP: DevTools 3G-like profile with 400 ms latency. Socket frames: +200 ms each way through
  // a Playwright route (DevTools throttling is not guaranteed to apply to socket frames).
  const cdp = await slow.context.newCDPSession(slow.page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  const slowLog = await routeGameSocket(slow.page, 200);
  const fastLog = await routeGameSocket(fast.page, 0);

  const t0 = Date.now();
  await slow.page.locator("#code").fill(code);
  await slow.page.getByRole("button", { name: "Enter" }).click();
  await slow.page.locator("#nickname").fill("Slow");
  await slow.page.getByRole("button", { name: "Join game" }).click();
  const joined = await appears(slow.page.getByRole("heading", { name: "You're in!" }), 30_000);
  s.check("joining on a slow 3G phone works", joined, `code typed to 'You're in!' in ${Date.now() - t0} ms`);
  await joinByLink(fast.page, code, "Fast");
  host.command({ kind: "start" });
  await questionOpen(host, 0);

  // Both students answer as soon as their own tiles appear.
  const answerWhenShown = async (p: Page) => {
    await tile(p, 1).waitFor({ timeout: 15_000 });
    const label = await p.getByRole("timer").getAttribute("aria-label").catch(() => null);
    const serverLeft = hostView(host).timer?.msRemaining ?? null;
    await tile(p, 1).click();
    return { label, serverLeft };
  };
  const [slowAnswer] = await Promise.all([answerWhenShown(slow.page), answerWhenShown(fast.page)]);
  s.check("the slow phone's answer is accepted", await appears(lockedIn(slow.page), 10_000));
  await host.waitForPhase("reveal", 15_000);
  await eventually(() => slowLog.speed.has(0) && fastLog.speed.has(0), 10_000);

  const roundTrip = (slowLog.ackAt.get(0) ?? 0) - (slowLog.answerAt.get(0) ?? 0);
  s.check("the slow phone's socket really is slow (answer → acknowledgement ≥ 400 ms)", slowLog.routed > 0 && roundTrip >= 400, `${slowLog.routed} frames delayed; round trip ${roundTrip} ms`);
  // Time the server charged beyond the student's own reaction (from the moment the phone was
  // handed the question to the moment it sent the answer). Speed = 1000 × (1 − t / 2T).
  const charged = (log: SocketLog) => {
    const speed = log.speed.get(0) ?? 0;
    const reaction = (log.answerAt.get(0) ?? 0) - (log.questionAt.get(0) ?? 0);
    return { speed, reaction, extra: Math.round((1 - speed / 1000) * 2 * LIMIT * 1000 - reaction) };
  };
  const slowCharge = charged(slowLog);
  const fastCharge = charged(fastLog);
  const gap = slowCharge.extra - fastCharge.extra;
  s.check("both scored", slowCharge.speed > 0 && fastCharge.speed > 0, `speed slow ${slowCharge.speed}, fast ${fastCharge.speed}`);
  s.check("timer fairness: the slow phone is charged at most ~0.3 s more than the fast phone for the same reaction",
    gap <= 300, `extra time charged beyond reaction: slow ${slowCharge.extra} ms (reaction ${slowCharge.reaction}), fast ${fastCharge.extra} ms (reaction ${fastCharge.reaction}); gap ${gap} ms ≈ ${Math.round(gap / 40)} points`);
  s.note(`fairness detail: the allowance subtracts one-way latency only, so the question's own trip to a ${200} ms-each-way phone (~200 ms) is not refunded; measured gap ${gap} ms ≈ ${Math.round(gap / 40)} points of 1000 on a ${LIMIT} s question`);
  const shownSeconds = Number(/(\d+) seconds? left/.exec(slowAnswer.label ?? "")?.[1] ?? NaN);
  s.check("the slow phone's clock agrees with the server's within 1.5 s", Math.abs(shownSeconds * 1000 - (slowAnswer.serverLeft ?? 0)) <= 1500,
    `phone "${slowAnswer.label}", server ${slowAnswer.serverLeft} ms left`);

  host.press("next");
  await host.waitForPhase("leaderboard");
  host.press("next");
  await questionOpen(host, 1);
  // Last-second answer: tap the moment the slow phone's own ring says 1 second left.
  fast.page.getByRole("button", { name: /^Answer 2,/ }).click().catch(() => undefined);
  await tile(slow.page, 1).waitFor({ timeout: 15_000 });
  const lastSecond = await eventually(async () => /^1 seconds? left/.test((await slow.page.getByRole("timer").getAttribute("aria-label").catch(() => "")) ?? ""), 10_000);
  await tile(slow.page, 1).click({ timeout: 2000 }).catch(() => undefined);
  const accepted = await appears(lockedIn(slow.page), 3000);
  const tooLate = await appears(slow.page.getByRole("alert").filter({ hasText: "Time was up" }), 1500);
  s.check("an answer tapped when the slow phone shows '1 second left' is accepted, not 'too late'", lastSecond && accepted && !tooLate,
    `ring reached 1 s: ${lastSecond}, locked in: ${accepted}, too-late notice: ${tooLate}`);
  await cdp.detach().catch(() => undefined);
}

// ---------------------------------------------------------------- 6. rotation

async function rotation(s: Scenario, browser: Browser) {
  const texts = ["The centre is (2, −3)", "The centre is (−2, 3)", "The radius is 25", "The radius is 5"];
  const { code, host } = await game(s, "Robot: rotation", [single("Centre of (x−2)² + (y+3)² = 25?", texts, 0, 60)]);
  const { page } = await phone(s, browser, "wren-phone", { viewport: { width: 390, height: 844 } });
  const frames = countAnswerFrames(page);
  await joinByLink(page, code, "Wren");
  const other = await bot(s, code, "Bot");
  host.command({ kind: "start" });
  await tile(page, 1).waitFor({ timeout: 10_000 });
  const portrait = await Promise.all([1, 2, 3, 4].map((n) => tapTarget(tile(page, n))));
  s.check("portrait: all four tiles on screen and tappable", portrait.every((t) => t.inViewport && t.hitsItself), JSON.stringify(portrait.map((t) => [t.top, t.bottom])));

  const socketsBefore = frames.sockets; // two after joining in dev: React StrictMode mounts twice
  await page.setViewportSize({ width: 844, height: 390 });
  await sleep(800);
  const overflow = await pageOverflow(page);
  s.check("landscape: no sideways scrolling", overflow.scrollWidth <= overflow.innerWidth + 1, JSON.stringify(overflow));
  const landscape = await Promise.all([1, 2, 3, 4].map((n) => tapTarget(tile(page, n))));
  const allVisible = landscape.every((t) => t.inViewport && t.hitsItself);
  s.note(`landscape tile rows (top-bottom in a 390 px tall screen): ${landscape.map((t) => `${t.top}-${t.bottom}`).join(", ")}`);
  if (!allVisible) {
    // Acceptable if a scroll reaches them: check the last one can be scrolled to and hit.
    await tile(page, 4).scrollIntoViewIfNeeded();
    const reach = await tapTarget(tile(page, 4));
    s.check("landscape: every tile can at least be scrolled to and tapped", reach.inViewport && reach.hitsItself, JSON.stringify(reach));
    s.note("landscape: not all tiles fit without scrolling");
  } else {
    s.check("landscape: all four tiles on screen and tappable without scrolling", true);
  }
  s.check("rotation keeps the same question and clock", (await bodyText(page)).includes("Centre of") && (await page.getByRole("timer").count()) === 1);
  s.check("rotation does not reconnect the socket", frames.sockets === socketsBefore, `game sockets ${socketsBefore} → ${frames.sockets}`);
  await tile(page, 3).click();
  s.check("answering in landscape works", await appears(lockedIn(page), 5000));
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  s.check("rotating back keeps 'Locked in!'", await lockedIn(page).isVisible());
  other.send({ type: "answer", questionIndex: 0, choice: [0] });
  await host.waitForPhase("reveal");
  s.check("the result screen shows after rotation ('Not this time' for tile 3)", await appears(page.getByRole("heading", { name: "Not this time" }), 8000), (await bodyText(page)).slice(0, 100));
}

// ---------------------------------------------------------------- 7. two tabs

async function twoTabs(s: Scenario, browser: Browser) {
  const { code, host } = await game(s, "Robot: two tabs", [trueFalse("Q1 two tabs", 40)]);
  const { context, page: tab1 } = await phone(s, browser, "wren-tab1");
  await joinByLink(tab1, code, "Wren");
  const other = await bot(s, code, "Bot");
  const seat = seats(host, "Wren")[0]!;
  const tab2 = s.track("wren-tab2", await context.newPage());
  await tab2.goto(`${PLAYER}?c=${code}`);
  s.check("a second tab with the same link resumes the same seat (no nickname form)", await appears(tab2.getByRole("heading", { name: "You're in!" }), 8000), (await bodyText(tab2)).slice(0, 100));
  await sleep(500);
  s.check("the projector still shows one Wren", hostView(host).players.filter((p) => p.nickname === "Wren").length === 1 && hostView(host).players.length === 2,
    hostView(host).players.map((p) => p.nickname).join(","));
  // Since batch 1 (10 Dec 2026) the newest tab takes the seat and the older one is told so
  // (close code 4004), instead of two live tabs sharing one seat.
  s.check("the lobby count on the newest tab says 2 players, not 3", /2 players waiting/.test(await bodyText(tab2)), (await bodyText(tab2)).slice(0, 100));
  s.check("the older tab says the game is open in another tab", await appears(tab1.getByText("This game is open in another tab or on another device."), 8000), (await bodyText(tab1)).slice(0, 120));

  host.command({ kind: "start" });
  await tile(tab2, 1).waitFor({ timeout: 10_000 });
  s.check("the older tab does not come back and show answer tiles", (await tile(tab1, 1).count()) === 0, (await bodyText(tab1)).slice(0, 100));
  await tile(tab2, 1).click();
  s.check("answering in the newest tab locks it", await appears(lockedIn(tab2), 5000));
  s.check("Wren stays connected through the newest tab", seats(host, "Wren")[0]?.connected === true, JSON.stringify(seats(host, "Wren")));
  other.send({ type: "answer", questionIndex: 0, choice: [1] });
  await host.waitForPhase("reveal");
  s.check("one answer counted for Wren", hostView(host).reveal?.counts.reduce((a, b) => a + b, 0) === 2, JSON.stringify(hostView(host).reveal?.counts));
  s.check("the newest tab shows her result", await appears(tab2.getByRole("heading", { name: "Correct!" }), 8000));
  s.check("seat unchanged", seats(host, "Wren")[0]?.id === seat.id);

  // A different browser on the same phone (no shared storage): the same nickname is taken.
  const elsewhere = await phone(s, browser, "wren-other-browser");
  await elsewhere.page.goto(`${PLAYER}?c=${code}`);
  await elsewhere.page.locator("#nickname").fill("Wren");
  await elsewhere.page.getByRole("button", { name: "Join game" }).click();
  s.check("a second browser cannot take Wren's nickname", await appears(elsewhere.page.getByText("Someone already has that nickname"), 8000), (await bodyText(elsewhere.page)).slice(0, 120));
  s.question("A student who opens the game in a second browser (no shared storage) cannot get back into their own seat; only the teacher can help (rename/remove). Should there be a way back (e.g. same nickname while the original seat is offline)?");
}

// ---------------------------------------------------------------- 8. projector tab closed

async function projectorTabClosed(s: Scenario, browser: Browser) {
  const { code, hostKey, host: hostProbe } = await game(s, "Robot: projector tab", [trueFalse("Q1 projector closed", 15), trueFalse("Q2 after", 15)]);
  hostProbe.close(); // the projector page below is the host
  const context = await s.context(browser, { viewport: { width: 1366, height: 768 } });
  const projector = s.track("projector", await context.newPage());
  await projector.goto(HOST);
  await projector.evaluate((g) => sessionStorage.setItem("bitblitz:host-game", JSON.stringify(g)), { code, hostKey });
  await projector.reload();
  const { page } = await phone(s, browser, "wren-phone");
  await joinByLink(page, code, "Wren");
  const observer = await bot(s, code, "Bot");
  await projector.getByRole("button", { name: "Start ▶" }).click({ timeout: 10_000 });
  await tile(page, 1).waitFor({ timeout: 10_000 });

  await projector.reload();
  s.check("refreshing the projector tab returns to the running question", await appears(projector.getByRole("button", { name: "Reveal now →" }), 10_000), (await bodyText(projector)).slice(0, 120));

  await projector.close();
  await tile(page, 1).click();
  s.check("with the projector tab closed, phones keep playing (answer accepted)", await appears(lockedIn(page), 5000));

  const reopened = s.track("projector-reopened", await context.newPage());
  await reopened.goto(HOST);
  // A new tab has no session: the teacher logs in again, then gets an offer to resume the running game.
  await reopened.locator("#passphrase").fill(DEV_PASSPHRASE);
  await reopened.getByRole("button", { name: "Log in" }).click();
  const offer = reopened.getByRole("button", { name: new RegExp(`^Resume game ${code.slice(0, 3)} ${code.slice(3)}`) });
  s.check("after logging in again, the new tab offers to resume the running game", await appears(offer, 10_000), (await bodyText(reopened)).slice(0, 160));
  await offer.click().catch(() => undefined);
  const resumed = await appears(reopened.getByRole("button", { name: /Reveal now|Next|Podium/ }).first(), 10_000);
  s.check("resuming puts the teacher back in control of the same game", resumed, (await bodyText(reopened)).slice(0, 160));
  // Without a projector the clock still closes the question for the class.
  await observer.waitForPhase("reveal", 25_000).catch(() => null);
  s.check("with no projector, the question still closes on time and phones see their result", await appears(page.getByRole("heading", { name: "Correct!" }), 20_000), (await bodyText(page)).slice(0, 100));
  // The resumed projector can move the class on.
  await reopened.getByRole("button", { name: /^Next/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
  await observer.waitForPhase("leaderboard", 10_000).catch(() => null);
  s.check("the resumed projector moves the class on with Next", playerView(observer).phase !== "reveal", playerView(observer).phase);
}

// ---------------------------------------------------------------- 12. projector Wi-Fi drops mid-question

// The teacher's laptop loses its connection while the class is answering (seen once in a live mock
// class: the projector socket closed with 1006). The projector must say so, come back by itself, and
// stay in control of the same game, while phones carry on.
async function projectorWifiDrop(s: Scenario, browser: Browser) {
  const { code, hostKey, host: hostProbe } = await game(s, "Robot: projector Wi-Fi", [trueFalse("Q1 projector offline", 45), trueFalse("Q2 after", 15)]);
  hostProbe.close(); // the projector page below is the host
  const context = await s.context(browser, { viewport: { width: 1366, height: 768 } });
  const projector = s.track("projector", await context.newPage());
  await projector.goto(HOST);
  await projector.evaluate((g) => sessionStorage.setItem("bitblitz:host-game", JSON.stringify(g)), { code, hostKey });
  await projector.reload();
  const { page } = await phone(s, browser, "wren-phone");
  await joinByLink(page, code, "Wren");
  const observer = await bot(s, code, "Bot");
  await projector.getByRole("button", { name: "Start ▶" }).click({ timeout: 10_000 });
  await tile(page, 1).waitFor({ timeout: 10_000 });

  await context.setOffline(true);
  s.check("the projector shows 'Reconnecting' when its Wi-Fi drops", await appears(reconnectingBadge(projector), 8000), (await bodyText(projector)).slice(0, 120));
  await tile(page, 1).click();
  s.check("phones keep playing while the projector is offline (answer accepted)", await appears(lockedIn(page), 5000));
  await sleep(5000);
  await context.setOffline(false);

  s.check("the projector's 'Reconnecting' goes away by itself when the Wi-Fi returns", await disappears(reconnectingBadge(projector), 20_000), (await bodyText(projector)).slice(0, 120));
  const reveal = projector.getByRole("button", { name: "Reveal now →" });
  s.check("the projector is back on the same running question, with the teacher's controls", await appears(reveal, 10_000), (await bodyText(projector)).slice(0, 160));
  s.check("the question did not end because the projector dropped", playerView(observer).phase === "question", playerView(observer).phase);
  await reveal.click().catch(() => undefined);
  s.check("'Reveal now' after the reconnect reveals the question for the class", await eventually(() => playerView(observer).phase === "reveal", 10_000), playerView(observer).phase);
  s.check("Wren's answer from while the projector was offline counts ('Correct!')", await appears(page.getByRole("heading", { name: "Correct!" }), 8000), (await bodyText(page)).slice(0, 100));
  await projector.getByRole("button", { name: /^Next/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
  s.check("the reconnected projector moves the class on with Next", await eventually(() => playerView(observer).phase !== "reveal", 10_000), playerView(observer).phase);
}

// ---------------------------------------------------------------- 9. mistyped code, late join

async function mistypedCodeAndLateJoin(s: Scenario, browser: Browser) {
  // Autoplay off (on by default since 9 Dec 2026) so the game waits on the reveal for the late joiner.
  const { code, host } = await game(s, "Robot: typo and late join", [trueFalse("Q1 late join", 40), trueFalse("Q2 later", 40)], { autoplay: false });
  const { page } = await phone(s, browser, "wren-phone");
  let wrong = "";
  for (let i = 0; i < 20 && !wrong; i++) {
    const candidate = String(100000 + Math.floor(Math.random() * 900000));
    const info = (await (await fetch(`${API}/api/games/${candidate}`)).json()) as { exists: boolean };
    if (!info.exists) wrong = candidate;
  }
  await page.goto(PLAYER);
  await page.locator("#code").fill(code.slice(0, 5));
  s.check("a 5-digit code cannot be submitted (Enter disabled)", await page.getByRole("button", { name: "Enter" }).isDisabled());
  await page.locator("#code").fill(wrong);
  await page.getByRole("button", { name: "Enter" }).click();
  const error = page.getByRole("alert").filter({ hasText: "No game with code" });
  s.check("a mistyped code says 'No game with code …'", await appears(error, 8000), (await bodyText(page)).slice(0, 120));
  s.check("the wrong code stays in the box to correct (not cleared)", (await page.locator("#code").inputValue()) === wrong, await page.locator("#code").inputValue());
  await page.locator("#code").fill(code);
  await page.getByRole("button", { name: "Enter" }).click();
  await page.locator("#nickname").fill("Wren");
  await page.getByRole("button", { name: "Join game" }).click();
  s.check("after correcting the code the student joins", await appears(page.getByRole("heading", { name: "You're in!" }), 8000));
  const other = await bot(s, code, "Bot");

  host.command({ kind: "start" });
  await questionOpen(host, 0);
  const late = await phone(s, browser, "late-phone");
  await late.page.goto(PLAYER);
  await late.page.locator("#code").fill(code);
  await late.page.getByRole("button", { name: "Enter" }).click();
  s.check("late join (on by default): the nickname step opens mid-question", await appears(late.page.locator("#nickname"), 8000), (await bodyText(late.page)).slice(0, 120));
  await late.page.locator("#nickname").fill("Late");
  await late.page.getByRole("button", { name: "Join game" }).click();
  s.check("the late joiner lands on the open question", await appears(tile(late.page, 1), 8000), (await bodyText(late.page)).slice(0, 120));
  await tile(late.page, 1).click();
  s.check("and can answer it", await appears(lockedIn(late.page), 5000));
  await tile(page, 1).click();
  other.send({ type: "answer", questionIndex: 0, choice: [1] });
  await host.waitForPhase("reveal");
  s.check("the late joiner is scored for it", (seats(host, "Late")[0]?.score ?? 0) > 0, String(seats(host, "Late")[0]?.score));

  const later = await phone(s, browser, "later-phone");
  await joinByLink(later.page, code, "Later").catch(() => undefined);
  const laterText = await bodyText(later.page);
  s.check("joining during the reveal says 'Watch the screen'", /Watch the screen/.test(laterText), laterText.slice(0, 120));
  host.press("next");
  await host.waitForPhase("leaderboard");
  host.press("next");
  await questionOpen(host, 1);
  s.check("the reveal-time joiner can answer the next question", await tile(later.page, 1).click({ timeout: 10_000 }).then(() => appears(lockedIn(later.page), 5000), () => false));

  // Late join turned off.
  const strict = await game(s, "Robot: no late join", [trueFalse("Q1", 40)], { lateJoin: false });
  await bot(s, strict.code, "Early");
  strict.host.command({ kind: "start" });
  await questionOpen(strict.host, 0);
  const shut = await phone(s, browser, "shut-out-phone");
  await shut.page.goto(PLAYER);
  await shut.page.locator("#code").fill(strict.code);
  await shut.page.getByRole("button", { name: "Enter" }).click();
  s.check("with late join off, the code screen says the game has started", await appears(shut.page.getByText("This game has already started and late joining is off."), 8000), (await bodyText(shut.page)).slice(0, 120));
}

// ---------------------------------------------------------------- 10. six answers on a small phone

async function sixAnswersSmallPhone(s: Scenario, browser: Browser) {
  const six = ["(2, −3)", "(−2, 3)", "(2, 3)", "(−2, −3)", "(3, −2)", "(0, 0)"];
  const longer = ["Two tangents from one point", "A chord through the centre", "The perpendicular bisector", "A radius at right angles", "An arc of the circle", "None of these lines"];
  const { code, host } = await game(s, "Robot: six answers", [
    single("Centre of (x−2)² + (y+3)² = 25?", six, 5, 60),
    single("A line from the centre that meets the midpoint of a chord at right angles is called what, in the circle theorems we used today?", longer, 2, 60),
    multi("Which points are NOT the centre? Pick all that apply.", six, [4, 5], 60),
  ]);
  const { page } = await phone(s, browser, "small-phone", { viewport: { width: 320, height: 568 } });
  await joinByLink(page, code, "Wren");
  const other = await bot(s, code, "Bot");
  host.command({ kind: "start" });

  const inspect = async (label: string) => {
    await tile(page, 1).waitFor({ timeout: 10_000 });
    await sleep(400);
    const count = await tiles(page).count();
    const targets = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => tapTarget(tile(page, n))));
    const overflow = await pageOverflow(page);
    s.check(`${label}: six tiles`, count === 6, String(count));
    s.check(`${label}: no sideways scrolling at 320 px`, overflow.scrollWidth <= overflow.innerWidth + 1, JSON.stringify(overflow));
    s.check(`${label}: tiles at least 44 px tall (touch target)`, targets.every((t) => t.height >= 44), targets.map((t) => t.height).join(","));
    const onScreen = targets.filter((t) => t.inViewport && t.hitsItself).length;
    s.note(`${label}: ${onScreen}/6 tiles fully on screen without scrolling; rows ${targets.map((t) => `${t.top}-${t.bottom}`).join(" ")}; scrollable: ${targets.some((t) => t.scrollable)}`);
    return { targets, onScreen };
  };

  const q1 = await inspect("Q1 short answers");
  const sixth1 = q1.targets[5]!;
  s.check("Q1 short answers (short prompt): all six tiles fully on screen without scrolling", q1.onScreen === 6,
    `expected 6/6; actual ${q1.onScreen}/6, tile 6 at ${sixth1.top}-${sixth1.bottom} in a 568 px screen (${sixth1.visiblePx}/${sixth1.height} px visible), tap at its centre lands: ${sixth1.hitsItself}, a scroll reaches it: ${sixth1.scrollable}`, page);
  await tile(page, 6).click();
  s.check("Q1: tapping the sixth tile answers", await appears(lockedIn(page), 5000));
  other.send({ type: "answer", questionIndex: 0, choice: [0] });
  await host.waitForPhase("reveal");
  s.check("Q1: the sixth tile was the right one", await appears(page.getByRole("heading", { name: "Correct!" }), 8000));
  host.press("next");
  await host.waitForPhase("leaderboard");
  host.press("next");
  await questionOpen(host, 1);

  const q2 = await inspect("Q2 long prompt + longer answers");
  if (q2.onScreen < 6) {
    await tile(page, 6).scrollIntoViewIfNeeded();
    const reach = await tapTarget(tile(page, 6));
    s.check("Q2: tiles below the fold can be scrolled to and tapped", reach.inViewport && reach.hitsItself, JSON.stringify(reach));
  }
  await tile(page, 3).click();
  s.check("Q2: answer locks in", await appears(lockedIn(page), 5000));
  other.send({ type: "answer", questionIndex: 1, choice: [0] });
  await host.waitForPhase("reveal");
  host.press("next");
  await host.waitForPhase("leaderboard");
  host.press("next");
  await questionOpen(host, 2);

  await inspect("Q3 multi");
  await tile(page, 5).click();
  await tile(page, 6).click();
  const submit = page.getByRole("button", { name: /^Submit/ });
  const submitTarget = await tapTarget(submit);
  const sixth = await tapTarget(tile(page, 6));
  s.check("Q3 multi: the Submit bar is on screen", submitTarget.inViewport && submitTarget.hitsItself, JSON.stringify(submitTarget));
  s.check("Q3 multi: the Submit bar does not cover the sixth tile", sixth.hitsItself, JSON.stringify(sixth));
  await submit.click();
  s.check("Q3 multi: submit locks in", await appears(lockedIn(page), 5000));
  other.send({ type: "answer", questionIndex: 2, choice: [0] });
  await host.waitForPhase("reveal");
  s.check("Q3 multi: both picks counted ('Correct!')", await appears(page.getByRole("heading", { name: "Correct!" }), 8000), (await bodyText(page)).slice(0, 100));
}

// ---------------------------------------------------------------- 11. main flow in WebKit and on an iPad profile

const deviceOptions = (name: string): BrowserContextOptions => {
  const { defaultBrowserType: _ignored, ...options } = devices[name]!;
  return options;
};

async function mainFlow(s: Scenario, hostBrowser: Browser, hostOptions: BrowserContextOptions, playerBrowser: Browser, playerDevices: [string, string]) {
  const errors: string[] = [];
  const hostContext = await s.context(hostBrowser, hostOptions);
  const projector = s.track("projector", await hostContext.newPage());
  projector.on("pageerror", (e) => errors.push(`projector: ${e.message}`));
  await projector.goto(HOST);
  await projector.locator("#passphrase").fill(DEV_PASSPHRASE);
  await projector.getByRole("button", { name: "Log in" }).click();
  await projector.getByRole("button", { name: "Paste JSON" }).click({ timeout: 10_000 });
  const quizJson = {
    schemaVersion: 1,
    title: "Robot: main flow",
    questions: [
      { type: "single", prompt: "Centre of $(x-2)^2+(y+3)^2=25$?", timeLimitSec: 30, answers: [{ text: "(2, −3)", correct: true }, { text: "(−2, 3)" }, { text: "(2, 3)" }, { text: "(−2, −3)" }] },
      { type: "true_false", prompt: "A tangent meets a circle at exactly one point.", correct: true, timeLimitSec: 30 },
    ],
  };
  await projector.locator("#paste").fill(JSON.stringify(quizJson));
  await projector.getByRole("button", { name: "Check it" }).click();
  await projector.getByRole("button", { name: "Create game" }).click();
  const codeLabel = await projector.locator('[aria-label^="Game code"]').getAttribute("aria-label", { timeout: 15_000 });
  const code = (codeLabel ?? "").replace(/\D/g, "");
  s.check("teacher logs in, pastes a quiz and gets a 6-digit code", /^\d{6}$/.test(code), codeLabel ?? "");

  const students: { name: string; page: Page }[] = [];
  for (const [i, device] of playerDevices.entries()) {
    const name = ["Ada", "Bo"][i]!;
    const context = await s.context(playerBrowser, deviceOptions(device));
    const page = s.track(`${name}-${device}`, await context.newPage());
    page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
    await joinByTyping(page, code, name);
    students.push({ name, page });
  }
  const [ada, bo] = students as [{ name: string; page: Page }, { name: string; page: Page }];
  const lobby = projector.getByRole("list", { name: "Players" });
  s.check("both students appear in the projector lobby", await eventually(async () => (await lobby.innerText().catch(() => "")).includes("Ada") && (await lobby.innerText().catch(() => "")).includes("Bo"), 8000));

  await projector.getByRole("button", { name: "Start ▶" }).click();
  s.check("phones show 'Get ready!' or the question", await appears(ada.page.getByRole("heading", { name: "Get ready!" }).or(tile(ada.page, 1)), 8000));
  await tile(ada.page, 1).click({ timeout: 15_000 });
  await tile(bo.page, 2).click({ timeout: 15_000 });
  s.check("Q1: Ada sees 'Correct!'", await appears(ada.page.getByRole("heading", { name: "Correct!" }), 10_000), (await bodyText(ada.page)).slice(0, 100));
  s.check("Q1: Bo sees 'Not this time'", await appears(bo.page.getByRole("heading", { name: "Not this time" }), 10_000), (await bodyText(bo.page)).slice(0, 100));
  s.check("Q1: the math prompt rendered on the projector (KaTeX, no raw $)", !/\$\(x-2\)/.test(await bodyText(projector)));
  await projector.getByRole("button", { name: "Next →" }).click();
  s.check("projector leaderboard", await appears(projector.getByRole("heading", { name: "Leaderboard" }), 8000));
  await projector.getByRole("button", { name: "Next question →" }).click();
  await tile(ada.page, 1).click({ timeout: 15_000 });
  await tile(bo.page, 1).click({ timeout: 15_000 });
  s.check("Q2: both see 'Correct!'", (await appears(ada.page.getByRole("heading", { name: "Correct!" }), 10_000)) && (await appears(bo.page.getByRole("heading", { name: "Correct!" }), 10_000)));
  await projector.getByRole("button", { name: "Podium →" }).click({ timeout: 10_000 });
  s.check("projector podium", await appears(projector.getByRole("heading", { name: "And the winners are…" }), 8000));
  s.check("phones say 'Look up at the podium!' first", await appears(ada.page.getByRole("heading", { name: "Look up at the podium!" }), 5000));
  s.check("then Ada finished 1st", await appears(ada.page.getByRole("heading", { name: "You finished 1st" }), 8000), (await bodyText(ada.page)).slice(0, 100));
  s.check("and Bo finished 2nd", await appears(bo.page.getByRole("heading", { name: "You finished 2nd" }), 8000), (await bodyText(bo.page)).slice(0, 100));
  await projector.getByRole("button", { name: "Finish →" }).click();
  s.check("projector final results", await appears(projector.getByRole("heading", { name: "Final results" }), 8000));
  for (const p of [projector, ada.page, bo.page]) {
    const overflow = await pageOverflow(p);
    if (overflow.scrollWidth > overflow.innerWidth + 1) errors.push(`sideways scroll on ${p === projector ? "projector" : "phone"}: ${JSON.stringify(overflow)}`);
  }
  s.check("no page errors or sideways scrolling", errors.length === 0, errors.join(" | "));
}

async function webkitMainFlow(s: Scenario) {
  const browser = await webkit.launch();
  try {
    s.note(`WebKit ${browser.version()}`);
    await mainFlow(s, browser, deviceOptions("Desktop Safari"), browser, ["iPad (gen 7)", "iPhone 13"]);
  } finally {
    await s.finish();
    await browser.close();
  }
}

async function ipadChromiumMainFlow(s: Scenario, chrome: Browser) {
  s.note(`Chromium ${chrome.version()} with iPad (gen 7) and iPad Mini landscape profiles`);
  await mainFlow(s, chrome, { viewport: { width: 1366, height: 768 } }, chrome, ["iPad (gen 7)", "iPad Mini landscape"]);
}

// ---------------------------------------------------------------- runner

const SCENARIOS: { id: string; title: string; run: (s: Scenario, browser: Browser) => Promise<void>; ownsCleanup?: boolean }[] = [
  { id: "1", title: "Phone Wi-Fi drops mid-question", run: wifiDropMidQuestion },
  { id: "2", title: "Phone locked / tab closed and reopened", run: backgroundAndReturn },
  { id: "3", title: "Browser Back, then Forward / rejoin", run: backAndForward },
  { id: "4", title: "Double tap and rapid tapping", run: doubleTap },
  { id: "5", title: "Slow 3G network for a whole question", run: slowNetwork },
  { id: "6", title: "Phone rotation mid-question", run: rotation },
  { id: "7", title: "Same student in two tabs", run: twoTabs },
  { id: "8", title: "Projector tab closed and reopened", run: projectorTabClosed },
  { id: "9", title: "Mistyped code, then late join", run: mistypedCodeAndLateJoin },
  { id: "10", title: "Six answers on a 320x568 phone", run: sixAnswersSmallPhone },
  { id: "11a", title: "Main flow in WebKit (Safari, iPad + iPhone)", run: (s) => webkitMainFlow(s), ownsCleanup: true },
  { id: "11b", title: "Main flow in Chromium with iPad profiles", run: ipadChromiumMainFlow },
  { id: "12", title: "Projector Wi-Fi drops mid-question", run: projectorWifiDrop },
];

async function main() {
  const only = process.argv.slice(2);
  console.log(`robot classroom scenarios against ${WEB} and ${API}; failure screenshots → ${EVIDENCE_DIR}`);
  const browser = await launchBrowser();
  const results: Scenario[] = [];
  try {
    for (const def of SCENARIOS) {
      if (only.length && !only.some((o) => def.id === o || def.id.replace(/[ab]$/, "") === o)) continue;
      const s = new Scenario(def.id, def.title);
      console.log(`\n[${def.id}] ${def.title}`);
      const started = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          def.run(s, browser),
          new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${SCENARIO_TIMEOUT_MS / 1000} s`)), SCENARIO_TIMEOUT_MS))),
        ]);
      } catch (error) {
        s.error = error instanceof Error ? error.message.split("\n")[0]! : String(error);
        console.log(`  ✗ scenario stopped: ${s.error}`);
      } finally {
        clearTimeout(timer);
        if (!def.ownsCleanup) await s.finish();
      }
      console.log(`  → ${s.status} in ${Math.round((Date.now() - started) / 1000)} s${s.screenshots.length ? `; screenshots: ${s.screenshots.join(", ")}` : ""}`);
      results.push(s);
    }
  } finally {
    await browser.close();
  }

  console.log("\n================ summary");
  for (const s of results) {
    console.log(`${s.status.padEnd(8)} [${s.id}] ${s.title}`);
    for (const c of s.checks.filter((c) => !c.ok)) console.log(`         ✗ ${c.label}${c.detail ? ` (actual: ${c.detail})` : ""}`);
    if (s.error) console.log(`         ✗ stopped: ${s.error}`);
    for (const q of s.questions) console.log(`         ? ${q}`);
  }
  const failed = results.filter((s) => s.status === "FAIL").length;
  console.log(failed === 0 ? "\nno classroom scenario failed" : `\n${failed} classroom scenario(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
