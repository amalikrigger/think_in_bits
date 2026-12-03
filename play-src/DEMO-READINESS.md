# BitBlitz: demo readiness report

3 Dec 2026. Plan: `TEST-PLAN.md`. Final commit: `ad96649` on `feat/bitblitz`.
Evidence (logs, JSON results, screenshots) was kept in the session scratchpad; the numbers
below are copied from it.

## The call

**Go, after one deploy and one live check.**

The code on `feat/bitblitz` passed everything on one commit. But the live site still runs the
older version (`d47feca`), which has none of today's fixes. Before the class:

1. You approve: push `feat/bitblitz`, deploy the game server, and publish the screens.
2. I run 5 live mock classes and the live rehearsal against the new version.
3. You try it once on the school Wi-Fi with a real phone.

If you would rather not deploy before the demo, the live version still works (its rehearsal
passed today). Use the workarounds in "If you demo the current live version" below.

## What was tested

| Layer | Start of day | Now (`ad96649`) |
|---|---|---|
| Unit and integration tests | 304 | **917 pass, 0 skipped** (schema 159, engine 377, web 261, server 120) |
| Mutation check (planted bugs the tests must catch) | 25/25 | **29/29** |
| Robot edge cases (14 classroom scenarios) | pass | pass |
| New robot classroom (Wi-Fi drop, phone sleep, Back, double tap, slow 3G, rotation, two tabs, projector tab closed, typo and late join, tiny phone, Safari engine, iPad) | none | **10 pass, 2 spec questions, 0 fail** |
| Screenshot sweep with accessibility scan | 399 screens, 6 layout findings | **387 screens, 0 layout findings, 0 WCAG A/AA violations, 0 console errors** |
| Mock classes (bots play whole games; every result checked against the quiz file and the projector) | 1 game | **62 games completed** |

### Mock classes in numbers

- 62 games completed across all 5 quizzes, 30 to 100 bots, half with shuffled answers.
- 4,130 bot players, 29,210 results checked one by one.
- 0 players dropped, 0 score mismatches, 0 problems.
- Every late answer refused (1,084 of 1,084 in the main batch).
- Answer acknowledgement p95: median 8 ms, worst 192 ms (target under 300 ms).
- One game in 50 crashed when 3 games (about 260 bots) connected to the local dev server at
  the same moment: a bot's first connection failed and bots don't retry. Rerun alone 3 times:
  passed every time. Real phones reconnect on their own. Not reproduced since.
- A sabotaged run (wrong answer key given to the checker) failed every time, which proves the
  checks can fail.

## Reviews (adversarial, scored 1 to 5)

Three independent reviewers, one from a different model family:

| Reviewer | Scope | Scores before fixes |
|---|---|---|
| GPT (Codex CLI), pass 1 and a deeper pass 2 | Code and tests | Correctness 4, robustness 3, security 3 to 4, test quality 3 to 4, readiness 3 |
| Claude, fresh | UI and UX, played a full game with 3 phones and 22 bots | Student 4, teacher 3, readability 3, accessibility 3, polish 4, recovery 4, demo readiness 3 |
| Claude, fresh | Security, cheating and outages | Security 4, abuse resistance 2, privacy 4, resilience 2 |
| GPT, pass 3 | Today's fixes only | No High findings. 2 real Mediums, both fixed with tests. Correctness 4, test quality 4 |

I checked every finding before acting. Reviewers were wrong twice (GPT said there were no
server integration tests; GPT overstated how early a game could expire), and right about the
rest.

## What was fixed (each with a test that failed first)

**Would have hurt the demo**
- One student could use up the free plan's daily storage writes and freeze every game until
  midnight UTC. Now a message that changes nothing writes nothing, and each game caps its
  connections.
- Students' wrong passphrase guesses could lock the teacher out of logging in. Now a laptop
  that logged in before gets its own limit.
- A server restart or a class-wide Wi-Fi blip ended the question at once for everyone still
  thinking. Now dropped students get 5 seconds to come back.
- Closing the projector tab lost the game. Now "Resume game" appears after logging in again.
- Rude nicknames got through (🍆💦 topped a leaderboard) and real names like Nazir, Dickson and
  Arsenal were blocked. New filter: all 25 rude test names blocked, all 22 real names allowed.
- Skip worked on one click with no undo. Now it asks first.
- On small phones a picture question pushed answers off screen. Now 2 by 2 tiles fit.

**Fairness and correctness**
- A held-back network reply could buy extra answering time. The allowance is now fixed when
  the question opens.
- Upload errors called wrong values "missing" and named the wrong field. Now plain and right.
- Twin answers, invisible text and a NaN score are refused or guarded.

**Readability and accessibility**
- Reveal: wrong answers stay readable. Tile 3 is green instead of a teal that looked like
  cyan. Shapes are equal-size icons.
- Bigger leaderboard and explanation text for a 720p projector.
- Podium buttons no longer covered by the podium. Answer review starts closed.
- "Locked in" shows which answer was sent. Focus handling in the Players panel. Sample
  quizzes include their images. No all-zero leaderboard after the warm-up.

## Still open (decided, not blocking)

| Item | Decision |
|---|---|
| A removed student can rejoin with a new name | Demo: press **Lock room** once everyone is in |
| Browser Back leaves the game without a warning; re-entering the code returns to the same seat | Fine for the demo |
| A second browser on the same phone can't reclaim the student's seat | Teacher renames or removes; fine |
| A phone on a slow network loses about 5 points per question (spec rule 3 refunds one-way delay only) | Spec question for later |
| Answer tapped while offline is not queued (the phone says "Not connected", tap again) | Later |
| The free plan's request limit could be spent by someone looping the health check | Needs a Cloudflare rate-limit rule: a config change for your yes, later |
| Saved expiry can trail by up to 5 min after a restart (an idle game ends at 5 h 55 min) | Fine |
| A game mid-question during a deploy keeps the old latency rule for that question | Never deploy during a class |
| Game expiry after 6 h is not testable without a test clock | Later |

## What I could not verify

- **School Wi-Fi.** The biggest remaining risk. Some school networks block WebSockets.
- **Real devices.** I tested Chrome and Safari's engine on this Mac, not a real iPad or phone.
- **Real students.** Bots behave. Teenagers don't.

## Demo script (about 10 minutes)

1. **Before class:** on your laptop, log in at `/play/#host` before plugging into the
   projector. Upload the quiz. Keep the tab open.
2. **Projector on:** the lobby shows the code and QR. Students scan and pick nicknames.
3. When everyone is in, press **Lock room**, then **Start**.
4. Play 3 to 5 questions. Use **Pause** if you want to talk. Use the reveal's "Why:" line to
   teach.
5. **Podium**, then **Answer review** to discuss the most-missed question.

## Fallback plan

- **Projector tab closed:** open `/play/#host`, log in, press **Resume game**.
- **A student drops:** they reopen the link or type the code; they keep their seat and score.
- **School Wi-Fi blocks the game:** students use phone data; you use a phone hotspot.
- **Login refused:** your laptop's own limit is 5 tries per 10 minutes; wait, or use a hotspot.
- **Rude nickname:** Players, then Rename or Remove. For zero risk, turn on "Generated
  nicknames only" in Settings before students join.
- **Total failure:** have the questions on a slide and run it as hands-up.

## If you demo the current live version (no deploy)

It works, but without today's fixes. Then: log in before projecting and don't close the tab;
turn on "Generated nicknames only"; don't press Skip; avoid the picture question on small
phones.
