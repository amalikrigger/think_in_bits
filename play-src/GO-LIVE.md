# BitBlitz: going live

Prepared 2 Dec 2026. Everything here is ready except the steps marked **needs Amali's yes**.
Nothing below has changed `main`, the live site, DNS or Cloudflare settings.

## 1. Security check (done, fixes waiting to be committed)

Checked the running server at `https://bitblitz.gcoat.workers.dev` from outside, and read the
code for the OWASP Top 10. No serious problems. What it found, and what was fixed (with tests):

| Finding | Fix |
|---|---|
| A student on the school's shared internet address could lock you out of host login with 5 wrong guesses | Your correct passphrase now always gets in. Guessing past the limit shares one small budget (30 checks per 10 minutes for everyone), so it stays slow |
| Login could be made to read a huge upload into memory before refusing it | Request bodies are read with a hard cap (4 KB login, 1 MB images) |
| Old failed-login records were never cleaned up | They delete themselves after 10 minutes |
| Plain `http://` was answered instead of redirected | Production now redirects to `https://` |
| Extra "Preview URLs" were on | Turned off for production |
| Quiz image links could be `http://` | Only `https://` links are accepted, as the message already said |

Still clean: logins and tokens, host keys, players can't see answers early or act as host,
nicknames can't run code, results files can't inject spreadsheet formulas, error messages
leak nothing, logs carry no passphrases or nicknames.

Two things to look at, no change needed now:
- After publishing, check the live page once more (step 3 below does it).
- In Cloudflare, Workers Logs: check that request headers aren't stored. They shouldn't be.

## 2. Wi-Fi test at school (5 minutes)

**Part A, works today (1 minute).** On a school Chromebook and a phone, both on school Wi-Fi,
open: `https://bitblitz.gcoat.workers.dev/api/health`

- Shows `{"ok":true,...}` on both: the school lets it through. Go to part B once published.
- Blocked page, or it spins: the school filters `workers.dev`. Ask IT to allow
  `bitblitz.gcoat.workers.dev` and `www.thinkinbits.site`. Until then, use the fallback.

**Part B, after the screens are published (4 minutes).**
1. Projector: open `https://www.thinkinbits.site/play/#host`, log in, pick a practice quiz, Create game.
2. Join from one Chromebook and one phone, on school Wi-Fi.
3. Play 2 questions. Watch for "Reconnecting" on the devices.
4. On one phone, turn Wi-Fi off for 5 seconds and back on. It should rejoin in the same seat.
5. Note what happened: joined fine / slow / stuck. Tell Claude.

If joining works but answers stall or keep reconnecting, the school is blocking live
connections (WebSockets). Claude then builds the backup way of connecting (in PLAN.md).

**Fallback in class:** run BitBlitz from the Mac as in the walkthrough, or read the questions aloud.

## 3. Publishing the screens (needs Amali's yes)

Order matters. Each step checks the one before.

1. **Commit** the fixes on `feat/bitblitz` and **push** it. Wait for CI to go green.
2. **Deploy the server** with the fixes:
   `corepack pnpm --filter @bitblitz/server deploy:production`
   This now refuses to deploy unless CI passed for that exact commit. Then check
   `https://bitblitz.gcoat.workers.dev/api/health` shows the new commit, and that
   `http://bitblitz.gcoat.workers.dev/api/health` redirects to https.
3. **Publish branch:** a new branch from `main` with `feat/bitblitz` merged in (checked: no
   conflicts, it only adds files), then:
   `VITE_API_BASE=https://bitblitz.gcoat.workers.dev corepack pnpm --filter @bitblitz/web build:publish`
   and commit the `play/` folder. Push the branch and open a pull request into `main`.
   The same build was rehearsed locally today: a full game, QR code shown, no browser errors,
   no security-policy violations.
4. **Merge the pull request.** GitHub Pages puts it live at `https://www.thinkinbits.site/play/`
   in a minute or two. The rest of the site is unchanged.
5. **Check it live.** Amali runs this in a Terminal tab (it asks for the passphrase, hidden):
   `read -rs BITBLITZ_PASSPHRASE && export BITBLITZ_PASSPHRASE && BITBLITZ_PUBLISHED_URL=https://www.thinkinbits.site/play/ corepack pnpm --filter @bitblitz/tools rehearse; unset BITBLITZ_PASSPHRASE`
   It must end with `no browser errors and no CSP violations`.

**Rollback, exactly:**
- Screens: on GitHub, open the merged pull request and press **Revert**, then merge that. Or:
  `git revert --no-edit -m 1 <merge commit> && git push origin main`
- Server: `corepack pnpm --filter @bitblitz/server rollback:production`

## 4. Uptime monitor (needs Amali's yes: it creates an account)

**Service:** UptimeRobot, free plan. Checks every 5 minutes, emails you when something is down.
About 300 checks a day each, well inside the Workers Free limit.

**Steps (about 5 minutes):**
1. Sign up at uptimerobot.com with your email. Choose the Free plan.
2. **Add New Monitor**, type **Keyword**. URL `https://bitblitz.gcoat.workers.dev/api/health`,
   keyword `"ok":true`, alert when the keyword is **not** found. Name: BitBlitz server.
3. **Add New Monitor**, type **HTTP(s)**. URL `https://www.thinkinbits.site/play/`. Name: BitBlitz screens.
4. Interval 5 minutes, alert contact: your email.
5. **Prove the alert works:** edit monitor 1, change the URL to `https://bitblitz.gcoat.workers.dev/api/nope`,
   wait for the "down" email, then change it back and wait for "up".

## 5. Recommendations on the open items

| Item | Recommendation |
|---|---|
| Preview URLs | **Turn off.** Done in `wrangler.toml`; takes effect at the next deploy (step 2 above) |
| Deploys must pass CI first (was due 1 Dec) | **Enforce it.** Done: `deploy:production` now checks GitHub first. Closes the exception once committed |
| Log retention (was due 1 Dec) | **Keep the default.** Games last one lesson and logs hold no student data. Next review 1 Jun 2027 |
| Error-rate alarms (was due 1 Dec) | **Uptime monitor is enough for now,** because you are always in the room when it runs. Add real alarms before anyone uses BitBlitz without you. Next review 1 Mar 2027 |
