# BitBlitz: ship status

## First real class (9 Dec 2026): it worked; fixes from Amali's feedback (branch fix/class-feedback)

Amali ran "Refresher: everything so far" (11 questions, 8 diagrams, quiz file kept private in
`quizzes-private/refresher/`) in his math class on the live game. It worked. His feedback, and
what the branch does about each (not deployed; needs his yes):

1. Phones showed the picked answer, so neighbours could copy: the locked-in screen now shows only
   "Answer sent ✓" until the reveal.
2. Two answers said the same thing differently (the one-one question): question rewritten; the
   quiz prompt and skill now require every answer to be clearly different.
3. Some questions needed more time: calculation and graph questions now get 45 to 60 seconds.
4. No music or game sounds: synthesised game sounds on the projector (join, countdown ticks, go,
   reveal, podium fanfare, last-5-seconds ticks), and built-in music slots in
   `apps/web/src/assets/music/` used when a quiz names none. Tracks to come from Pixabay after
   Amali approves the downloads.
5. It waited for Next after the reveal: autoplay is on by default.
6. Questions did not end when everyone had answered: a phone asleep in a pocket kept its socket
   and was waited for. Two unanswered questions in a row now stop a player holding the room up.

## Classroom test pass (3 Dec 2026): server deployed, screens published

Full report: `DEMO-READINESS.md`. Plan: `TEST-PLAN.md`.

| What | Result |
|---|---|
| Final commit | `5b998f4` on `feat/bitblitz` (`ad96649` plus the report and longer CI time limits for two generated-case tests). Pushed; CI green: [run](https://github.com/amalikrigger/think_in_bits/actions/runs/47160499553) |
| Tests | 917 pass, 0 skipped; mutation check 29/29; robots pass; 387 screens with 0 layout and 0 accessibility findings |
| Mock classes | 62 local games, 4,130 bot players, 0 drops, 0 score mismatches, p95 at most 192 ms |
| Reviews | GPT (3 passes) and 2 fresh Claude reviewers; all High and Medium findings fixed with tests or decided (see report) |
| Local rehearsal | Published build against the local server: **no browser errors and no CSP violations** |
| Multi-select penalty | On by default from `144260d` (Amali's yes, 3 Dec): each wrong pick cancels a right one, floor 0. CI green: [run](https://github.com/amalikrigger/think_in_bits/actions/runs/47165292919) |
| Server deployed | Version `ce05e7f9-1545-4ff3-b66e-d745987470f9` (Amali's yes). `/api/health` → `{"ok":true,"version":"144260d"}`. Earlier today: `c02ee8e0` (`5b998f4`). The old screens still work with it (login's new `device` field is ignored). Rollback: `rollback:production` to `88cf4a97` (`d47feca`) |
| Screens | [PR #2](https://github.com/amalikrigger/think_in_bits/pull/2) built from `144260d`, merged into `main` 3 Dec (merge `ac8b7a2`, Amali's yes). `https://www.thinkinbits.site/play/` serves it. Rollback: `git revert --no-edit -m 1 ac8b7a2 && git push origin main` |
| Live rehearsal | Against the live page after the merge, Amali typing the passphrase: game created, QR shown, phone joined and answered, formulas and font loaded, **no browser errors and no CSP violations** |
| Live mock classes | 5 classes of 30 bots against the live server from Amali's home network (Cloudflare Atlanta). **Scores: 5 games finished (with the class 2 rerun), 1,200 results checked, 0 mismatches, 0 bots dropped, every late answer refused (48 of 48).** Answer acks p50 95 to 251 ms, p95 166 to 351 ms: classes 3 and 5 missed the tool's 300 ms p95 limit, which was set for the local server. Plain TCP connect from this network alone took 50 to 270 ms; the server spent 2 to 5 ms of CPU per message. Class 2 stopped after 1 min 45 s: the tool's projector socket closed with 1006 and the tool does not reconnect. Cloudflare's logs show no server error and no close from the server's side before the tool exited, so it was a network drop between this Mac and Cloudflare. The real projector screen reconnects on its own. Rerun of class 2: **pass**, 30 of 30 at the podium, 270 results checked, p95 165 ms |
| Next | A school Wi-Fi try with a real phone |


## Live (3 Dec 2026): server deployed, screens published, live check passed

Approved by Amali in this session.

| What | Result |
|---|---|
| Fixes committed | `d47feca` on `feat/bitblitz`, CI green: [run](https://github.com/amalikrigger/think_in_bits/actions/runs/46950588391) |
| Server deployed | Version `88cf4a97-cffb-4f55-ad53-1b860bbf0824`. The CI gate passed. `/api/health` → `{"ok":true,"version":"d47feca"}` |
| Live checks | `http://` → 308 to `https://`. A wrong host login → 401 |
| Screens | Built from `70511bc` (main + `feat/bitblitz`) with `VITE_API_BASE=https://bitblitz.gcoat.workers.dev`. [PR #1](https://github.com/amalikrigger/think_in_bits/pull/1) merged into `main` 3 Dec (merge `e7a94cc`, Amali's yes). `https://www.thinkinbits.site/play/` serves build `70511bc` |
| Live check | `rehearse` against the live page, Amali typing the passphrase: game created, QR shown, phone joined and answered, formulas and font loaded, **no browser errors and no CSP violations** |
| Live page security look | CSP and `no-referrer` meta present; `connect-src` limited to the game server; no source maps served; no secrets in the bundle; server CORS refuses other origins (403) and allows the site (204). **Finding:** GitHub Pages has "Enforce HTTPS" off, so `http://www.thinkinbits.site/play/` loads without redirecting (the certificate is approved). Fix: tick Enforce HTTPS in the repo's Pages settings (Amali's call: it changes the whole site) |
| Uptime monitors | UptimeRobot (GCOAT LLC account): "BitBlitz server" (keyword `"ok":true` on `/api/health`) and "BitBlitz screens" (`/play/`), every 5 min, email to the account address. Both Up. Alert not yet proven |
| Screens rollback | Revert PR #1 on GitHub, or `git revert --no-edit -m 1 e7a94cc && git push origin main` |
| Server rollback target | `bf9db4f3-…` (`52067d5`), via `rollback:production` |

Still open: prove an UptimeRobot alert arrives (Test Notification), and the school Wi-Fi
test (`GO-LIVE.md` section 2). Enforce HTTPS on GitHub Pages: done 3 Dec (http now 301s to https).

## Security pass and go-live prep (2 Dec 2026)

`GO-LIVE.md` has the details, the Wi-Fi test, the uptime monitor steps and the publish steps.
OWASP pass against the running server (live probes) plus a code review: no high findings.
Fixed with tests: teacher lockout on a shared school IP, uncapped body reads, login-limiter
records never expiring, http not redirected, Preview URLs on, `http://` quiz images.
`deploy:production` now refuses a commit whose BitBlitz CI run didn't pass.
Checks: typecheck, 304 tests, mutation check, samples, and the published-build rehearsal
(full game, QR shown, no browser errors, no CSP violations). Merging into `main` is clean.
Committed and deployed 2 Dec (see above).

## Rehearsal deploy: game server only (30 Nov 2026, evening; Cloudflare times 1 Dec UTC)

The game server is on Cloudflare. The screens are **not** published: `play/` was not built,
`main`, the live site, Hostinger and DNS were not touched. No students have used it.

| What | Result |
|---|---|
| Commit deployed | `52067d5` (CI green: [run](https://github.com/amalikrigger/think_in_bits/actions/runs/46404445733); 288 local tests pass) |
| Address | `https://bitblitz.gcoat.workers.dev` |
| Plan | Cloudflare Free, checked on the dashboard's Workers plans page |
| Secrets | `wrangler secret list --env production` shows exactly `HOST_PASSPHRASE_HASH` and `SESSION_SECRET`. New passphrase chosen by Amali, typed only in his own Terminal |
| Deploy 1 | Version `bf9db4f3-6239-4faa-8ccb-cca03f623d82`; `/api/health` → `{"ok":true,"version":"52067d5"}` |
| Deploy 2 | Version `a2266bf3-0912-4e2e-8e67-7e42aadc371d`; `/api/health` → `52067d5` |
| Rollback | `rollback:production` put `bf9db4f3-…` back on 100% of traffic (`wrangler deployments status` confirms); `/api/health` → `52067d5` |

This clears two blockers below: the one-command deploy and the executed rollback. Both
versions came from the same commit, so the version id, not `/api/health`, shows which one is live.

Noticed during the deploy: Wrangler warns that **Preview URLs** are on by default because
`preview_urls` isn't set in `wrangler.toml`. Consider `preview_urls = false` under
`[env.production]` in a later commit.

## Next session: start here (handoff, 6 Nov 2026)

**Where things are:** `feat/bitblitz` on GitHub holds everything, up to the commit that added
this handoff. Amali's Mac worktree (`think_in_bits.worktrees/bitblitz`) matches it once pulled.
Nothing is deployed, and
`main` and the live site are untouched (`main` has moved on with lesson work; merging
BitBlitz in later adds files under `play-src/`, `.claude/skills/bitblitz-quiz/` and
`.github/workflows/`).

**How to start:**
- Run Claude in the worktree on the Mac. Cloud sessions can't see the Mac, so push any local
  work first; the Claude GitHub App is now installed on `think_in_bits`, so a cloud session
  can push back.
- Read, in this order: this file → `QA-REPORT.md` (reviews, decisions, test evidence) →
  `DEPLOY.md` → `PLAN.md` (the spec).
- Checks before changing code: `corepack pnpm install && corepack pnpm test` (286 tests);
  CI runs the same on every push.

**Next, in order:**
1. **First deploy, as a rehearsal with no students** (`DEPLOY.md`). Only Amali can start it,
   because it needs `wrangler login` on the Mac. Clear the five blockers below and record the
   results here.
2. **School Wi-Fi test:** a Chromebook and a phone against the deployed server. This decides
   whether the long-polling fallback is needed. Then lower the latency cap to 0.5 s if real
   pings allow (`PLAN.md` rule 6).
3. **Monday 9 Nov:** the warm-up quiz `quizzes-private/1.4-s2-warm-up.json`, 8 questions,
   validated and math checked. It was sent to Amali as a file because it's gitignored. Save
   it into `play-src/quizzes-private/` on the Mac.

**Loose ends, all optional:**
- **Video:** re-record the narrated walkthrough (`tools/demo-video.ts`, recorded 5 Nov at
  `85cc819`) to show the Players panel and the spoken answer tiles.
- **Safari:** test on a real iPad. The tooling only covers Chromium.
- **Exceptions:** the five below come due on 2026-12-01.


**Not live.** Readiness record for the first deploy, checked against `gcoat-ai/SHIP_READINESS.md`
on 6 Nov 2026 (code at the commit holding this file). The steps are in `DEPLOY.md`.

## Exposure tier: S2

BitBlitz owns a backend with an authenticated host, which makes it at least S1. Its users are
16- and 17-year-olds in a live lesson, and despite the "not your real name" hint, some will type
their real names as nicknames. That is personal data about minors, so the higher tier applies
(override rule: when in doubt, tier up).

## Gates

### Passed (with evidence)

| Gate | Evidence |
|---|---|
| A · artifact traceable to a commit | `/api/health` returns `version` = the deployed short SHA (`production.integration.test.ts`); the published page carries `<meta name="bitblitz-build">`; `deploy:production` refuses uncommitted changes |
| A · quality gates in CI | `.github/workflows/bitblitz.yml`: typecheck, 286 unit and integration tests, 25/25 mutants, samples. [Run #2](https://github.com/amalikrigger/think_in_bits/actions/runs/42184410360) green |
| B · secrets audit (repo and config) | No `.dev.vars` or secret value anywhere in git history; `wrangler.toml` holds no secrets; production secrets go in through `wrangler secret put` from stdin (DEPLOY.md); `secret list` check at deploy |
| B · server-side validation | Zod on every WebSocket message and every quiz upload; 8 KB frame cap; image names validated by a rule shared with the upload route |
| B · negative-path authorization | No token, forged token, expired token, and another game's host key, each shown to fail (`production.integration.test.ts`); a player socket can't run host commands (`game-flow.integration.test.ts`); wrong host key closes the socket, and the CSV is refused without the key (e2e) |
| B · tenant scoping at the data layer | One Durable Object per game, so storage is isolated per game by the platform; a cross-game host key is refused (test above) |
| B · authorization at the API boundary | Every host route checks the session or host key on the server (`index.ts`, `game-room.ts`); the UI hides nothing that the server allows |
| B · dependency audit | `pnpm audit --prod`: no known vulnerabilities (6 Nov 2026) |
| B · security headers (API) | `nosniff`, `Referrer-Policy`, HSTS and a `default-src 'none'` CSP on every Worker response (tested); uploaded media has its own inert CSP |
| B · security headers (screens) | Content-Security-Policy and referrer policy as `<meta>` tags in the published build; a full game played through the published build had no CSP violations (`tools/rehearse-published.ts`, 6 Nov) |
| C · rate limiting on auth | Login: 5 tries then 429, and parallel bursts counted before the hash (e2e); every socket has a message budget and closes with 4008 on floods (e2e) |
| C · payload caps | Quiz 512 KB, WebSocket frame 8 KB, image 1 MB, 40 images per game; Workers platform limits on CPU and time |
| C · spend ceiling | Free plan: usage stops at the daily limits, it is never billed. Checked on the account at deploy (DEPLOY.md, first-time step 1) |
| D · logs: structured, with a correlation ID, and no secrets or PII | Unhandled errors log one JSON line with `event`, Cloudflare's `ray` ID, method, path and stack, and never headers or bodies (`index.ts`); Workers Logs enabled in `[env.production]` |
| D · unhandled exception surfaces with a stack | Stack plus method and path. The request body is deliberately not logged, because it carries passphrases and nicknames |
| E · named first responder and first move | Amali, in the room. The first moves are in DEPLOY.md, "In class" |
| F · backups and restore | Nothing needs a backup: a game lives for one lesson and is deleted 6 h after its last activity (`game-room.ts`). The lasting record is the results CSV the teacher downloads |
| F · migrations | One migration (`v1`, new SQLite classes). Undoing it deletes only per-lesson game state, which is accepted |
| F · expected load, first bottleneck, 10× cost | Estimate: a class of 30 over 10 questions writes about 1,000 state rows (join, 2 latency pongs and 1 answer per player per question, plus timers) and sends about 1,000 WebSocket messages. Measured locally: 60 bots, p95 7.6 ms. **First bottleneck:** rows written per day, because every event, including every pong, rewrites the whole game state. At 10× (ten classes a day, ~10k rows) it should stay within Free-plan limits, at $0. If the limit is ever hit, the service stops for the day rather than billing |
| Accessibility (not a SHIP_READINESS gate) | axe, WCAG 2.1 A/AA: 0 violations across 399 screens |

### Exceptions (risk accepted, owner, revisit)

| Gate | Risk | Owner | Revisit |
|---|---|---|---|
| A · prod deploy requires a passing CI run, enforced (S2) | Deploys are run by hand. Step 1 of the runbook says "CI green", but nothing enforces it | Amali | **Closed once the 2 Dec work is committed:** `deploy:production` checks GitHub for a green run of the exact commit (`scripts/require-green-ci.ts`) |
| B · HSTS and `nosniff` on the screens | GitHub Pages can't send response headers. The CSP is in the page, but HSTS and `nosniff` aren't. Pages forces HTTPS | Amali | If `/play` moves to Cloudflare (Workers static assets would allow every header) |
| C · rate limiting on public writes | Joining is public: anyone with a 6-digit code can fill a lobby up to its capacity. There are per-connection limits, but no per-IP limit | Amali | Before any use beyond one class with a code shown on a projector |
| D · log retention | The plan's default Workers Logs retention (days). A deliberate choice: games last one lesson | Amali | Reviewed 2 Dec: keep the default (no student data in logs). Next 2027-06-01 |
| E · error-rate and p95 alarms, a read channel, fired once | No automated alarms. The first responder is in the room, watching the game live | Amali | Reviewed 2 Dec: the uptime monitor covers outages while Amali is in the room. Before anyone uses it without Amali present, or 2027-03-01 |

### Blockers before students use it

| Gate | What clears it |
|---|---|
| ~~A · deploy is one reproducible command, proven~~ | **Cleared 30 Nov 2026**: deployed `52067d5`, `/api/health` showed it (see top) |
| ~~A · rollback written **and executed once**~~ | **Cleared 30 Nov 2026**: deployed twice, rolled back to `bf9db4f3`, health check answered (see top) |
| B · OWASP Top 10 pass against the **running** system (S2) | Two adversarial reviews covered the local stack (29 Oct, 5 Nov). **Server: done 2 Dec 2026** (findings and fixes in `GO-LIVE.md`; fixes go live with the next deploy). **Live `/play` page: done 3 Dec 2026** (see top). One finding left: Enforce HTTPS on Pages |
| E · uptime check | **Monitors set up 3 Dec 2026** on `/api/health` and `/play/`. Still to do: prove one alert arrives |
| PLAN.md · school Wi-Fi test | A Chromebook and a phone on school Wi-Fi play a game against the deployed server. This decides whether the long-polling fallback is needed |

## The call: don't ship yet

The code side is ready. What's left can only happen against a real deploy, and only Amali
can start that. Do the first deploy as a rehearsal, with no students: clear the five
blockers, then record the results here.

Rollback, written out exactly, for once it's live:

`corepack pnpm --filter @bitblitz/server rollback:production && git revert --no-edit <publish commit> && git push origin main`
