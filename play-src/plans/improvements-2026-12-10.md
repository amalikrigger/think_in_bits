# BitBlitz: improvement list (10 Dec 2026)

Prepared for Amali's approval. Nothing on this list is built yet.

## How this was made

- **Four fresh, read-only reviews.** None of the reviewers built BitBlitz, and each had one lens: UX/UI, classroom features, engine and reliability, and testing and adversarial cases.
- **Coordinator's own work.** I checked the top claims against the code, then merged, removed duplicates and ranked.
- **Baseline.** Branch `fix/class-feedback`, holding the 6 fixes from the 9 Dec class (uncommitted, waiting for Amali's yes). 937 unit tests pass and the typecheck is clean.
- **Sizes.** S is under 2 hours, M is 2 to 6 hours, L is over 6 hours. Hours are agent working time, before review.
- **Rank.** 1 is the most valuable. Ranks run across all groups.

## First: two problems in the uncommitted fixes

The engine review found two faults in the class-feedback branch. I confirmed both in the code. Fix both before deploying that branch.

- **The idle rule cuts off slow students** (rank 1). A student who runs out of time twice stops being waited for, even though they are still working. The rule should be based on whether the phone is still responding, not on missed answers.
- **Autoplay keeps going when the projector drops** (rank 2). If the laptop lid closes, questions keep running with nobody watching.

## Reliability and testing

| Rank | Item | What | Why it matters in class | Size | Risk |
|---|---|---|---|---|---|
| 1 | Idle by liveness, not misses | A student counts as idle only when their phone has stopped answering the server's ping at the start of the question. Running out of time no longer counts against them. | Slow, careful students stop getting cut off. Asleep phones still stop holding up the room. | M, 3 h | Medium: changes when a question closes. The random-game and mutation tests cover it. |
| 2 | Pause when the projector drops | When the last teacher screen disconnects, the reveal and leaderboard timers hold until it is back. | A closed laptop lid can't run the game to the podium unseen. | S, 2 h | Low |
| 3 | Close old connections on reconnect | When a phone comes back, the server closes the dead connection that seat had. A second tab gets a clear "Opened somewhere else" message. | Likely root cause of "it didn't move on when everyone answered": a dead connection kept a student "present". | S, 1.5 h | Low to medium (two tabs must not fight) |
| 4 | Retry an answer that never arrived | If the server doesn't confirm an answer within about 2.5 s, the phone reconnects and resends it. | Today a phone on a dead connection shows "Answer sent ✓" and scores 0, silently. | S, 2 h | Low |
| 5 | Keep phones awake | Phones ask the browser to stay awake while a game is running. | iPhones lock after 30 s. On a 60 s calculation question a student who is working loses their connection. | S, 1.5 h | Low (older Safari lacks it; it is a no-op there) |
| 6 | Crash screen instead of a blank screen | A safety net around the app shows "Something went wrong, reconnecting" and reports the error to the server log. | One unexpected error today blanks the projector or a phone mid-class, and nobody ever hears about it. | S, 2 h | Low |
| 7 | Catch broken math before class | The quiz checker and the upload screen check every `$…$` formula and name the question that has a typo. | A typo shows red error text on the projector in front of the class. | S, 2 h | Low |
| 8 | Class log | One anonymous log line per event: game start, each question closing and why (timer, all answered, teacher), drops, reconnects, errors. | Next time something odd happens we can see why, instead of guessing. | M, 3 h | Low (no nicknames logged) |
| 9 | Teacher reconnect is slow with images | The server stores a list of image names, so reconnecting doesn't load every image (up to 40 MB) into memory. | A laptop waking from sleep gets back to the game faster, with no risk of resetting the room. | S, 1 h | Low |
| 10 | Results file saved at the podium | At the podium, offer the results CSV (or download it automatically). | The game and its results are deleted 6 hours after class. | S, 1 h | Low |
| 13 | Limit game lookups and joins | A per-address limit sized for 30 students on one school network. A kicked student can't rejoin under a new name. | Stops a script finding live games and flooding them with fake players. | S-M, 2.5 h | Low |
| 14 | Build checks in CI | CI also builds the app and the published version, checks the phone bundle size, and runs the end-to-end smoke test. | A broken build or security setting can't pass green CI. | M, 4 h | Low |
| 15 | Deploy-safety tests | Saved games from the last deploy are replayed through the new engine, and old and new screens are tried against new and old views. | Server and screens deploy separately while games are live. | M, 4 h | Low |
| 16 | Stronger random-game tests | More invariants checked after every step, settings changed mid-game, and a nightly run with new random seeds. | The cheapest broad safety net for every engine change. | M, 3 h | Low |
| 17 | Reconnect tests | Timed tests of the phone's reconnect logic, plus a 40-bot "server restart mid-question" test in CI. | Reconnecting is what school Wi-Fi exercises most. | M, 5 h | Low |
| 18 | 6-hour expiry test | Prove that an expired game deletes everything, closes every connection and stops phones retrying. | The game holds nicknames, which count as personal data. | S, 2 h | Low |
| 19 | One "can join" rule | The game-lookup page and the join check share one rule. Today they are copies that already differ. | Same kind of drift as the answer-count bug fixed on 9 Dec. | S, 1 h | Low |
| 22 | Linter | Type-aware ESLint in CI, including the rule that catches a forgotten `await` on a storage write. | A missed `await` in the server can lose a save. | M, 3 h | Low |
| 24 | Faster, steadier server tests | Replace about 70 s of real-time waits with controlled clocks. | Timing-based tests will flake on CI, and slow suites get skipped. | M, 3 h | Medium |
| 26 | Mutation tests for server and screens | Deliberate bugs in host-key checks, size limits, CORS and the hidden-pick rule must be caught. Also run the mutants in a copy, not the real files. | Proves the security tests actually bite. | M, 3 h | Low |
| 28 | Screenshot comparison | Compare about 8 key screens against approved images. | Projector layout breaks are the most visible failure. | M, 4 h | Low |
| 30 | Dependency upkeep | Automatic dependency update PRs, pinned CI actions, and an audit step. | Basic supply-chain hygiene. | S, 1 h | Low |
| 31 | Fairer latency allowance | Cap each phone's network allowance near the class average. | A tampered phone could win up to about 1 s per question. | S, 1 h | Low |
| 37 | Real-device check before each release | A 15-minute list: the school's Chromebook, an iPad, a cheap Android, school Wi-Fi, the projector. | Everything so far was tested in emulators plus one phone. | S, 1 h per release | None |

## UI/UX

| Rank | Item | What | Why it matters in class | Size | Risk |
|---|---|---|---|---|---|
| 11 | Time to talk at the reveal | A "Next in 12 s" bar on reveal and leaderboard. Any key or click holds it. Default reveal 12 to 15 s when there is an explanation (6 s today). | With autoplay on, the "Why" vanishes after 6 s while you are mid-sentence. | S-M, 3 h | Low to medium (autoplay timing tests) |
| 12 | Phones show the right answer after the reveal | A wrong answer on the phone shows the correct tile and the "Why" (folded). | Students far from the projector never see what was right. | S, 2 h | Low (only after the reveal, so no cheating) |
| 20 | Don't project the bottom of the class | Answer review shows the most-missed questions and the top 5 only. Full standings and the CSV move to a teacher-only view. | Showing the last-place names to 16-17 year olds makes them stop trying. | S, 1.5 h | Low |
| 21 | Progress, not gap, for low scorers | Instead of "2,125 behind Bo": "Up 2 places", "3 of 5 right", "Best streak 2". The final screen adds questions right and best streak. | Keeps the bottom half of the room playing. | M, 4 h | Low to medium |
| 23 | Waiting screen with timer and count | After locking in, the phone shows the timer ring and "18 of 25 answered". | Early finishers drift into other apps and miss the reveal. | S, 1 h | Low |
| 25 | Joining and room controls | Double the lobby QR. Show a big code on reveal and leaderboard. Add a Fullscreen button, keys (F, M for mute, S for skip, P for players) and a "?" key list. | Back rows can scan; late arrivals can join; less fumbling on the laptop. | S, 4.5 h | Low |
| 27 | Diagrams readable on phones | Tap a diagram to open it full screen, and use a bigger picture when answers are short. | At 320 px the circle diagram's labels can't be read. | S-M, 3 h | Low |
| 32 | Round points and streaks on the leaderboard | "+850 this round" and a streak mark next to each name. | Makes the leaderboard moment exciting. | M, 3 h | Low |
| 33 | Awards beyond the top 3 | Podium cards for "Longest streak", "Biggest climb", "Fastest correct answer". | More students get a moment of recognition. | M, 4 h | Low |
| 35 | Small-phone overflow hint | When a question has an image and 5 or more answers, hide the image on phones or show "more answers ↓". | The fifth tile can sit off screen on a 320 px phone. | S, 2 h | Low |
| 40 | Teacher remote on your phone | A phone page with Next, Pause, Skip and kick, so admin stays off the projector. | You can walk the room. | L, 10 h | Medium (second host connection and its login) |
| 41 | High-contrast projector theme | A light or high-contrast option for washed-out projectors in bright rooms. | Depends on your room. | M, 5 h | Low |

## Major features

| Rank | Item | What | Why it matters in class | Size | Risk |
|---|---|---|---|---|---|
| 29 | Accuracy mode | A setting (per quiz or per question): no speed points, and every correct answer gets full marks. | Speed points reward fast guessing. Careful students drop out of speed games. | S, 1.5 h | Low |
| 34 | Misconception report | After class: how many picked each wrong answer, grouped by an optional label per wrong answer (e.g. "forgot ±", "degrees not radians"). The CSV gets each student's choice. | Tells you what to reteach, not just which question was hard. | M, 4 h | Low (after the game only) |
| 36 | Think first, then answer | An optional "work it out" phase: the question shows with the tiles locked, then answer options open with a short timer. Speed is timed from when they open. | Stops the race to tap before doing the working. | M, 3 h | Low |
| 38 | Typed numeric answers | A number-entry question with tolerance, fractions and π accepted. The reveal shows the spread of answers. | 9709 is mostly calculation, and a typed answer can't be worked backwards from options. | L, 8 h | Medium (new message type; server and screens deploy together) |
| 39 | Results history | Save each game's summary (nicknames only, 90 days) and add a "Past games" page. | Results survive past 6 hours, and enables items 42 and 44. | M, 5 h | Data: needs your call on what is kept and for how long |
| 42 | Review game from missed questions | One click builds a warm-up from questions under 60% correct, with spaced revisits over later lessons. | Spaced retrieval is one of the strongest findings in learning research. | M, 4 h (after 39) | Low |
| 43 | Confidence tap | After answering: Sure, Unsure or Guess. The report flags "sure but wrong". | Separates guessing from real misconceptions. | M, 3 h | Low (off by default) |
| 44 | Quiz library by lesson | Saved quizzes, private to you, picked by course, topic and session. | No hunting for JSON files before class. | M, 5 h | Data: holds answers, so host-only |
| 45 | Discuss, then ask again | Reveal the spread of picks only, give 60 s of talk, reopen the same question, and compare before and after. | Peer instruction, one of the best-supported uses of class voting. | M, 5 h | Medium (engine rules) |
| 46 | Printable exit ticket | Any quiz as an A4 page with numbered questions and a separate answer key. | Paper fallback when Wi-Fi fails, and a 5-minute exit ticket. | S-M, 2 h | Low |
| 47 | Teams that lift weaker students | The team scores only when, say, 75% of members are right, or its lowest score counts double. | Strong students pull others along instead of carrying them. | S-M, 2.5 h | Low |
| 48 | Ordering questions | Drag 3 to 6 steps into order (e.g. completing the square), with partial credit. | Tests method, not just the final answer. | M, 5 h | Low to medium (touch and accessibility) |
| 49 | Quiz editor in the browser | Edit questions with a live math preview and the same checks as the validator. | Fix a typo 5 minutes before class without Claude. | L, 10 h | Scope |
| 50 | Plot-a-point questions | Tap a point on a grid. The projector shows every tap as a scatter. | Makes sign errors and swapped coordinates visible to the whole room. | L, 8 h | Medium |
| 51 | Self-paced homework mode | The same quiz with no host, a deadline, and accuracy scoring. | Practice between lessons. | L, 12 h | Scope; without a class list, students are known only by nickname |

## Engineering best practice

| Rank | Item | What | Why | Size | Risk |
|---|---|---|---|---|---|
| — | Own domain for the game server | Move the server from `*.workers.dev` to your own domain. The screens accept both server addresses and fall back between them. | School filters often block `*.workers.dev`, which is the biggest "nobody can join" risk. | M, 4 h after the DNS decision | Medium (CORS and CSP change together). Needs your DNS decision. |
| — | Split the biggest files | `engine.ts` (693 lines) and `engine.test.ts` (1,147) split by topic. | Safer reviews and parallel edits. | L, 6+ h | Medium: do it after item 16 |
| — | LAN fallback | Run the same engine on a laptop or Raspberry Pi in the classroom. | The only fallback if the school blocks the internet route. | L, 10-15 h | Low to the live game |

## Recommended first batch: today and tonight in the background

This batch is aimed at making the next class unbreakable, and at the cheap wins students will notice. It needs no protocol break, so the server and screens can ship together after your yes, with no data decisions.

1. **Fix the fixes:** items 1, 2 and 3 (idle by liveness, pause when the projector drops, close old connections).
2. **Delivery safety:** items 4 (retry an answer), 5 (keep phones awake), 6 (crash screen) and 9 (images and teacher reconnect).
3. **Before-class safety:** items 7 (catch broken math) and 10 (results file at the podium).
4. **Seeing what happened:** item 8 (class log).
5. **Visible wins:**
   - item 11, time to talk at the reveal
   - item 12, the right answer on phones
   - item 20, don't project the bottom of the class
   - item 23, waiting screen with timer and count
   - item 25, bigger QR, code and keys
6. **Cheap engineering:** items 18 (expiry test) and 19 (one join rule).

**Cost:** about 32 agent hours, run as 4 parallel lanes that don't touch the same files.
- **Server:** items 3, 8, 9, 18 and 19.
- **Engine:** items 1, 2 and 11 (the timer part).
- **Phone screens:** items 4, 5, 12 and 23.
- **Projector and checks:** items 6, 7, 10, 11 (UI), 20 and 25.

**Then:**
- Full checks on the combined result: unit tests, mutation, end-to-end, robot classroom, a 40-bot class, and the screenshot and accessibility sweep.
- A report like the overnight one.
- One local commit per lane, nothing pushed or deployed until you say yes.

**Batch 2 (next):** items 29 (accuracy mode), 34 (misconception report), 36 (think first), 38 (typed numeric answers), 14 (build checks in CI) and 16 (stronger random-game tests).

## Needs your eyes or your call

1. **Commit the 6 class-feedback fixes.** Waiting for your yes in the BitBlitz session. Items 1 and 2 above then fix two faults in them.
2. **Music.** Pick or replace the three Pixabay tracks: lobby "Lo-fi quiz", questions "Flash Quiz Loop", podium "Victory Fanfare". Also decide whether the files can sit in the public repository; Pixabay's licence is a grey area on that.
3. **Visual direction.**
   - The QR size and lobby layout.
   - Whether awards and per-round points fit the Think in Bits look.
   - Whether you want a light or high-contrast projector theme for your room.
4. **Data.** Whether results may be kept for 90 days (nicknames only) for history and review games (items 39, 42 and 44).
5. **DNS.** Whether to move the game server to your own domain (DNS change, your call).
6. **Defaults.**
   - Reveal length: 12 s, or 15 s?
   - Should accuracy mode be the default for calculation-heavy quizzes?
