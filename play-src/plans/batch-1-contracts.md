# BitBlitz batch 1: shared brief and contracts (10 Dec 2026)

This is the authoritative brief for the 4 parallel lanes. Item numbers refer to `plans/improvements-2026-12-10.md`.

## Outcome

The next live class is harder to break, and students and the teacher notice the polish. This covers:

- items 1 to 10
- items 11 (reveal timing), 12 (right answer on phones), 20 (don't project the bottom of the class), 23 (waiting screen) and 25 (joining and room controls)
- items 18 (expiry test) and 19 (one join rule)

Baseline: commit `c13c35d` on branch `fix/class-feedback`. At that commit 937 unit tests pass and the typecheck is clean.

## Rules for every lane

- Work in this worktree: `/Users/amalikrigger/Developer/WebstormProjects/think_in_bits.worktrees/bitblitz/play-src`. Edit **only the files your lane owns** (listed below). If you need a change in another lane's file, stop and say so in your report.
- **No git commands that change anything.** No commit, stash, checkout, reset or add. No deploy, no push, and no requests to the live server.
- Do not open `quizzes-private/`.
- **Local checks allowed:**
  - typecheck and `vitest run` for your own package
  - `corepack pnpm -s --filter @bitblitz/<pkg> exec tsc --noEmit -p .` and `... exec vitest run`
- **Do not run** dev servers, browser suites (`tools/`), `pnpm build` or the mutation check. The coordinator runs those on the combined result.
- Another lane's contract change may make your package's typecheck fail until both land. Note it, and don't work around it.
- Every behaviour change gets a test that fails without it. Comments explain why, not what.
- Plain words in any text a student or teacher sees. No em-dashes in UI text.
- Finish with an edits-ready report:
  - the files changed
  - each item done, and how it was tested
  - the local checks you ran, with counts
  - anything you could not do or that needs coordination

## Contracts (settled; code against these exactly)

**C1. Teacher screen away.**
- *Engine lane* adds the event `{ type: "host_disconnected" }` to `EngineEvent` in `packages/engine/src/state.ts`.
- *Server lane* applies it when the **last** host socket closes, and keeps applying the existing `host_connected` on host auth.
- *Engine:* while no host is connected, any autoplay timer in `reveal` or `leaderboard` is held with its remaining time saved. It resumes with that remaining time on `host_connected`. Question and countdown clocks are **not** held, because students are mid-answer.
- The engine has no way to know whether a host is connected after a restart. Default to "connected": only an explicit `host_disconnected` holds the timer.

**C2. Liveness instead of missed answers (replaces the `missedInARow` rule).**
- *Engine lane:* each player gets `lastSeenAt?: number | null`. It is updated on every event from that player: join, resume, answer, latency (a pong).
- When a question opens, players who are connected but have not been seen since that game's most recent countdown started stop being waited for. This applies once `LIVENESS_GRACE_MS` (5000; 3000 at first, raised after review for slack past the 3 s countdown) has passed since the countdown started.
- The server already pings every player when the countdown starts (`game-room.ts`: `pingPlayers()` on the change to `countdown`). *Server lane* must keep that.
- Anyone who answers, or who is seen again, is counted back in at once.
- Remove `missedInARow` and `IDLE_AFTER_MISSES`. A slow student who runs out of time is **not** penalised.
- `nextDeadline` must wake the room when a grace period ends.
- Saved games lacking the field still load, with `lastSeenAt` treated as "seen".

**C3. Phones learn the answer after the reveal.**
- *Engine lane* adds to `PlayerView` in `packages/schema/src/protocol.ts`:
  `reveal: { correct: number[]; explanation: string | null } | null`.
  It is non-null only in the `reveal` phase, and never in `question` or `countdown`.
- `explanation` follows the `explanationSlide` setting.

**C4. Answer count on phones.**
- *Engine lane* adds `answered: { count: number; total: number } | null` to `PlayerView`. It is non-null in the `question` phase, with the same numbers as the host's count.
- The engine also sends the existing `{ type: "answer_progress", count, total }` message to every connected player, not just the host, whenever it sends it to the host.

**C5. One "can a new player join" rule.**
- *Engine lane* exports from `packages/engine/src/engine.ts` (and `index.ts`):
  `export function newPlayerJoinRejection(state: GameState): JoinRejection | null`
- It covers game over, locked, game started with late join off, and room full. The engine's own join check uses it.
- *Server lane* uses it in `GameRoom.info()` for `joinable` (`joinable = newPlayerJoinRejection(state) === null`).

**C6. Replaced connections.**
- *Server lane:* when a player socket is welcomed (on join or resume), close every **other** socket bound to the same player with code `4004`, reason `"replaced"`.
- *Phone lane:* `useGameSocket` treats close code 4004 as final, with no reconnect. The phone shows: "This game is open in another tab or on another device. Close this one."

**C7. Client error log.**
- *Server lane* adds `POST /api/client-log`. The JSON body is:
  `{ role: "host" | "player", code?: string (6 digits), message: string (≤500), stack?: string (≤2000), path?: string (≤200) }`.
- It returns 204. Invalid bodies get 400. It has a per-IP limit of about 20 per minute (429 above that), and the same CORS rules as the other `/api` routes.
- It logs one line: `console.log(JSON.stringify({ event: "client_error", ... }))`. Never log nicknames.
- *Projector lane* builds the error boundary and global handlers that post to it.
- Add the helper `reportClientError(...)` to `apps/web/src/lib/api.ts` (*projector lane owns api.ts*). The phone lane may import it but must not edit it.

**C8. Close code meanings for the phone.** The existing final codes 4000 to 4003 are unchanged. 4004 is new (C6).

## Lanes and file ownership

**Engine lane (items 1, 2, 11 timing, 19 engine side, plus the C3/C4 views)**
- Owns:
  - `packages/engine/**`, including `scripts/mutation-check.py` (update the mutants for C2; remove the `missedInARow` ones)
  - `packages/schema/src/**`
  - `packages/schema/quiz.schema.json` (regenerate with `corepack pnpm -s --filter @bitblitz/schema emit-json-schema`)
  - `PLAN.md`
- Item 11: default `revealSec` becomes 12 (from 6). The leaderboard stays at 6.

**Server lane (items 3, 8, 9, 18, 19 server side, C1/C6/C7 server side)**
- Owns `apps/server/**`.
- Item 8, the class log: one JSON `console.log` line per event, with no nicknames. Events:
  - game created and started
  - each question close, with its reason: `timer` (tick), `all_answered` (answer, disconnect or grace), or `teacher` (host_command), plus the answered, expected and socket counts
  - player drops and resumes (counts)
  - room full, floods (4008), auth failures, expiry
- Item 9: keep a `media-index` key (list of names), so `host_auth` and upload don't `storage.list` the image bytes. Old games without the index must still work: fall back once, then write the index.
- Item 18: an integration test that the 6-hour expiry deletes all storage, closes sockets with 4000, and makes `/info` report `exists:false`.

**Phone lane (items 4, 5, 12, 23 and C6 client side)**
- Owns:
  - `apps/web/src/player/**`
  - `apps/web/src/lib/useGameSocket.ts`, `apps/web/src/lib/socket-logic*`
  - new `apps/web/src/lib/wakeLock.ts`
  - `apps/web/src/test/**` (the shared view fixtures; add the new PlayerView fields there)
- Item 4: if no `answer_ack` for the sent answer arrives within 2500 ms, force a reconnect. When the resumed view shows the answer was received (`view.answer` set), stay locked; otherwise resend it once. Never lose or duplicate an answer, and the student never sees a false "Answer sent".
- Item 5: Screen Wake Lock while the phase is countdown, question or reveal. Re-request it on `visibilitychange`, and release it in lobby, podium and ended. Feature-detect; do nothing where it's unsupported.
- Item 12: on reveal, a wrong or missed answer shows the correct tile (shape and text) and the explanation folded under "Why?". Use `view.reveal` (C3).
- Item 23: the locked-in screen shows the timer ring and "18 of 25 answered" (C4), and still never shows the pick.

**Projector and checks lane (items 6, 7, 10, 11 UI, 20, 25 and C7 client)**
- Owns:
  - `apps/web/src/host/**`, `apps/web/src/components/**`
  - `apps/web/src/main.tsx`, `apps/web/src/App.tsx` (if present)
  - `apps/web/src/lib/api.ts`, `apps/web/src/lib/sound.ts`, `apps/web/src/lib/sfx.ts`
  - `apps/web/src/styles/**`
  - `packages/schema/scripts/validate.ts`, `packages/schema/package.json` (to add `katex`, matching the web app's version)
  - new files under `apps/web/src/lib/` other than the phone lane's
- Item 6: an error boundary around the app shows "Something went wrong. Reconnecting…" with a Reload button, and reports errors via C7. Add `window` error and `unhandledrejection` handlers. Throttle reporting (at most 5 per page load).
- Item 7: one shared function finds every `$…$` segment and parses it with KaTeX (`throwOnError: true`). Report e.g. "Question 4, answer 2: the formula `\frac{1}{` has a typo". It runs in `pnpm validate` (via `scripts/validate.ts`) and on the upload screen, shown like the other problems but as a warning that doesn't block creating a game. Also set `maxSize` and a safe `trust: false` in `MathText`.
- Item 10: at the podium and on the Results screen, an obvious "Download results (CSV)" button, plus a reminder that the game is deleted after 6 hours.
- Item 11 UI: on `reveal` and `leaderboard`, when `view.timer` is non-null, show a draining "Next in Ns" bar. Any click on it, or Space, pauses (existing pause).
- Item 20: answer review shows the most-missed questions and the top 5 standings only. The full standings and the CSV sit behind a "Teacher view" toggle that is off by default.
- Item 25:
  - make the lobby QR about twice as large
  - show a large game code on reveal and leaderboard so late arrivals can join
  - add a Fullscreen button and keys: F fullscreen, M mute, P players, ? key help. Skip stays a button (it needs confirmation).
  - keep the existing → / PageDown / Space keys
