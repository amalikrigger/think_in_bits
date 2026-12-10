# BitBlitz batch 1: report (10 Dec 2026)

**Status:** all checks pass. Built and verified on branch `fix/class-feedback`, on top of `c13c35d`.

**Not done yet:**
- Nothing is committed, pushed or deployed.
- The live game is unchanged (server `144260d`).

## What you get in class

**Phones**
- If a phone loses its connection after answering, the answer is sent again automatically, once. A phone only says "Answer sent ✓" after the server confirms it.
- Phones stay awake during a game. iPhones were locking after 30 seconds, mid-calculation.
- After the reveal, a student who got it wrong sees the right answer and a folded "Why?".
- After locking in, students see the timer and "18 of 25 answered". Their pick still stays hidden.
- If the same student opens the game in a second tab, the older tab says "This game is open in another tab". It no longer quietly holds their seat.

**Projector**
- On the reveal and leaderboard, a "Moving on in 12s" bar appears. Click it or press Space to hold. The reveal now lasts 12 s instead of 6 s.
- A big game code shows on the reveal and leaderboard, so late arrivals can join. The lobby QR is about twice as big.
- New Fullscreen button, plus keys: F fullscreen, M sound, P players, ? key list. Skip stays a button only.
- The answer review shows the most-missed questions and the top 5 only. Full standings are behind a "Teacher view" toggle.
- A "Download results (CSV)" button at the podium, with a reminder that the game is deleted after 6 hours.
- A crash shows "Something went wrong. Reconnecting…" instead of a blank screen, and the error is reported to the server log.

**Under the hood**
- **Waiting for students (replaces yesterday's rule):** a student counts as gone only when their phone stops answering the server's check at the start of each question. Running out of time no longer counts against them, so slow students are always waited for. Phones asleep in pockets still stop holding up the room.
- **Old connections:** when a phone comes back, the server closes the dead connection that seat had. This was the likely real cause of "it didn't move on when everyone answered".
- **Projector drops:** autoplay now holds if the projector laptop sleeps or drops, and carries on when it is back.
- **Server restarts:** a server restart during the 3-second countdown can no longer make the whole class look absent. The fresh review found this one.
- **Class log:** an anonymous log line per class event (start, each question closing and why, drops, reconnects, errors), so problems can be traced afterwards.
- **Teacher reconnect:** reconnecting no longer loads every image into memory.
- **Broken formulas:** `pnpm validate` and the upload screen now catch a typo in a `$…$` formula before class, naming the question and answer.
- **Join rule:** the "can this student join" rule is shared, so the game lookup and the join itself always agree.

## How it was built and checked

**Build**
- Four lanes ran in parallel, each on its own files: engine, server, phone screens, and projector plus checks. Each lane had its own worker, and none of those workers had worked on BitBlitz before.
- The shared contracts are in `plans/batch-1-contracts.md`.

**Fresh review (different model, Sonnet)**
- One should-fix, fixed: a server restart mid-countdown could close a question after the first answer.
- Three nits, all fixed:
  - The liveness grace is now 5 s, giving slack past the 3 s countdown.
  - A resent answer no longer shows a false "already answered".
  - Keys don't work behind the key list.
- Each fix has a test that fails without it.

**Problems found while checking, and fixed**
- **Two "Next" buttons:** the robot classroom found that the new bar was labelled "Next in…", so a click could hit it instead of the real Next button. It is renamed to "Moving on in…", with a test that the reveal has only one button named Next.
- **A seen answer the count dropped:** one deliberate bug got past the tests: a student who answered and then dropped out would be miscounted. A new test covers it.
- **Grace timing in one test:** another deliberate bug got past because one test checked too early in the new 5 s grace. The test is fixed.
- **Projector overflow:** the screenshot sweep found the reveal and leaderboard were 1 to 3 px too tall on a 1920 projector. The big code's lettering spilled out of its strip. Fixed by clipping it inside the strip.
- **Left-over test bug:** the computer ran out of open files twice and the session ended. One interruption left a deliberate test bug in `scoring.ts` (the network allowance doubled). I found it, restored the file, and checked that none of the 50 test bugs is left in the code.

### Results (final code)

| Check | Before (c13c35d) | After |
|---|---|---|
| Unit tests | 937 | **1,053 pass** (schema 165, engine 405, web 328, server 155) |
| Typecheck | clean | clean |
| Mutation check (deliberate bugs caught) | 33 / 33 | **50 / 50** |
| End-to-end smoke | pass | pass (now also checks phones get the answer at the reveal, and never before) |
| Robot edge cases | pass | pass |
| Robot classroom (13 scenarios) | 11 pass, 2 questions | **11 pass, 2 questions, 0 fail** (scenarios 7 and 9 updated for the new behaviour) |
| 40-bot class, refresher quiz | pass | pass: 440 results checked, 0 problems, 20/20 late answers refused, p95 8.7 ms |
| Screenshot sweep (387 shots) | 0 findings | 0 accessibility violations, 0 console errors, 1 timing artifact (below) |

**The one finding left:** one iPad shot of the countdown sometimes measures 1 to 12 px too tall, and the number changes each run (12, 6, 0, 1, 4). It is taken while the countdown hands over to the question, when the screen is still sliding up into place. The iPad question screen itself fits in every run.

## Calls for you

None of these block anything. Each is one line to change.

1. **Crash screen reloads by itself** after 5 s, at most once a minute, so an untouched phone recovers. Keep it?
2. **A broken formula** fails `pnpm validate`, which stops Claude handing over a broken quiz. On the upload screen it is only a warning, and you can still create the game.
3. **The CSV button stays visible** at the podium, outside Teacher view. It only saves a file and shows nothing on screen.
4. **Phones stay awake through the leaderboard too**, so a held leaderboard doesn't let them sleep.
5. **Error reports are limited** to 20 a minute per network address. A whole class on one school network shares that limit, so a widespread bug shows only the first few reports.
6. **Expiry test setting:** the server reads an optional `IDLE_EXPIRY_MS` setting so the expiry test runs in seconds. It can only shorten the 6-hour expiry, and production doesn't set it.

## Not verified

- Not on real phones or the school network: emulators and Playwright browsers only.
- Not deployed: the live game is still `144260d`. A deploy needs your yes, and the server and screens should ship together, because phones now get new message fields.
- Music and the visual look are untouched; they wait for your picks.

## Review it yourself

```bash
cd /Users/amalikrigger/Developer/WebstormProjects/think_in_bits.worktrees/bitblitz
git status --short
git diff --stat c13c35d -- play-src
git diff c13c35d -- play-src/packages/engine/src/views.ts play-src/packages/engine/src/engine.ts
```

44 files changed (1,959 lines added, 242 removed), plus 15 new files.
`plans/improvements-2026-12-10.md` and `plans/batch-1-contracts.md` are new as well.
`.agents/` and `.codex/` are not BitBlitz files and stay out of any commit.

## Next

- **Commit** batch 1 locally on `fix/class-feedback`. I'll ask first.
- **Deploy:** your call, after you've looked.
- **Batch 2** from the plan:
  - accuracy mode
  - misconception report
  - think first, then answer
  - typed numeric answers
  - CI build checks
  - stronger random-game tests
