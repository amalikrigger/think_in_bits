# BitBlitz: full test and review plan before the class demo

Drafted 3 Dec 2026. Authoritative plan for this pass (DELEGATION_PRINCIPLES §2, §6).
Status: **waiting for Amali's go-ahead** on the decisions at the bottom.

## Outcome and why

Amali demos BitBlitz to a live class. Success means every claim of "it works" rests on a
recorded run, not on reasoning: each test, robot run, mock class and review result is kept
with the commit it ran against (ENGINEERING_PRINCIPLES §19, §22). Defects found are fixed
with a test that failed before the fix. The pass ends with a scored readiness report and a
plain go / no-go for the demo.

"No mistakes" is the aim, but no amount of testing proves zero defects. What this plan can
promise: every important behaviour is exercised, the evidence is recorded, and anything
not verified is named as not verified.

## Starting point (measured, commit `bf23f91`)

| Layer | What exists |
|---|---|
| Unit | schema 22, engine 136 (+ mutation check, 25/25 mutants), web 91 (pure `lib/` logic only) |
| Server integration | 55, real Worker and Durable Object in-process |
| Browser | `e2e-smoke`, `robot-edge-cases` (14 classroom scenarios), `screenshots` (layout + axe a11y sweep, 399 screens), `botload` (bots play a full game), `rehearse` (published build, passed live 3 Dec) |
| Reviews | Two adversarial reviews (29 Oct, 5 Nov), both by Claude; security pass 2 Dec |

**Gaps found:** no tests render the React screens themselves (only `lib/` helpers); browser
suites run by hand, not in CI; mock classes have only been run once at 60 bots; no review
from a different model family; no Safari/WebKit runs (iPads).

## Work items

Workers share this worktree (no extra worktrees). Each owns separate files, so editing can
run in parallel. Builds, broad test runs and dev servers are run by the coordinator only,
after editing stops (DELEGATION_PRINCIPLES §9). Reviewers report; they never edit.

| ID | Outcome | Owner | Owns |
|---|---|---|---|
| T1 | Baseline: every existing suite run and recorded on one commit | Coordinator | evidence only |
| T2 | Engine and schema edge cases: ties, zero/one player, every question type, timer edges, scoring bounds, unicode and max-length nicknames, malformed quizzes; property-based tests where rules are general | Worker A | `packages/engine`, `packages/schema` tests |
| T3 | Server edge cases: reconnect to same seat, host refresh mid-question, late join, duplicate nickname, kick, full lobby, answer at the deadline, double answer, expired game, malformed and oversized messages, concurrent games | Worker B | `apps/server/test` |
| T4 | Screen tests: render the join, answer, waiting, results, lobby and host screens with React Testing Library; keyboard and screen-reader labels | Worker C | `apps/web` tests (coordinator adds the test libraries first) |
| T5 | New robot scenarios: Wi-Fi drop and return, phone sleep, back button, double tap, slow 3G, rotate, two tabs, host closes the projector tab; WebKit (iPad) run of the main flow | Worker D | `tools/` |
| T6 | Mock classes: 50 local games (30, 60 and 100 bots, every sample quiz), then 5 live games against production at 30 bots; drops, p95 latency, final scores checked against the engine | Coordinator | evidence only |
| T7 | Hands-on click-through: I play full games in the browser as teacher and 2 students, every screen and button, phone and projector sizes, with screenshots | Coordinator | evidence only |
| T8 | Adversarial reviews, scored (see below) | Reviewers R1 to R3 | report only |
| T9 | Fix batch: triage findings, fix each with a test, rerun everything | Coordinator (+ workers per area) | as assigned |
| T10 | Readiness report, demo script, fallback plan, STATUS.md | Coordinator | docs |

Order: T1 → (T2, T3, T4, T5 in parallel) → combined run → (T6, T7, T8 in parallel) → T9 →
full rerun on the final commit → T10.

## Adversarial review (T8)

Three independent reviewers, each given the code and screenshots, never my conclusions:

- **R1, code and tests: GPT (OpenAI) via the Codex CLI**, already installed and signed in on
  this Mac. Different model family, so it doesn't share my blind spots.
- **R2, UI and UX: fresh Claude reviewer** with no context from this session, judging the
  screenshots and a click-through as a 16-year-old on a phone and as a teacher at a projector.
- **R3, security and failure modes: fresh Claude reviewer**, focused on cheating, griefing
  and outages in a live class.

Each scores 1 to 5 on: correctness, robustness, security, test quality, usability,
accessibility, classroom fit. Every finding needs evidence (file and line, or a screenshot
and steps). I check each finding before acting on it, because reviewers can be wrong too.

## Acceptance (go / no-go for the demo)

- All suites green on one commit, including the new ones; mutation check still 100%.
- 50 local and 5 live mock classes: zero dropped players, zero score mismatches, p95 answer
  acknowledgement under 300 ms locally and under 500 ms live.
- Axe: zero WCAG A/AA violations on every screen.
- No open high or medium finding from any reviewer; lows listed with a decision.
- Live site rehearsal passes again on the final deploy.

## What I can't verify myself

- **School Wi-Fi.** Only you, on site. The single biggest remaining risk.
- **Real devices.** I test Chrome and WebKit (Safari's engine) on this Mac, not a real iPad
  or Chromebook.
- **Real students.** Bots behave; teenagers don't. The demo is the real test.

## Permissions this needs

Running tests, dev servers and browsers locally; commits on `feat/bitblitz` as I go. Each
deploy to production and each merge into `main` still needs your yes. Live mock games use
the production server and count toward the free daily limits (5 games at 30 bots is well
inside them). They log in as the host, so you type the passphrase once in a Terminal tab,
the same way as the live check.
