# BitBlitz: demo day runbook (Tuesday 8 Dec 2026, math class)

Checked Sunday 6 Dec: the game server is healthy (`/api/health` shows version `144260d`), and
`https://www.thinkinbits.site/play/` serves the current build. Plain `http://` redirects to `https://`.

Links:
- Projector (you): `https://www.thinkinbits.site/play/#host`
- Students: scan the QR on the projector, or open `www.thinkinbits.site/play` and type the 6-digit code.

## Monday 7 Dec: what only you can do (fastest first)

1. **Quiz: chosen.** "1.3 Circles: practice warm-up" (the **circles-warm-up** button on the upload screen). 9 questions:
   - Q1 is a no-points warm-up (true/false), so no leaderboard after it.
   - Q6 (completing the square) is worth double and has 45 seconds.
   - Q8 is the "select all that apply" question, where the wrong-tick penalty applies.
   - One question has a picture (the circle on axes).
   - It plays no music, so no volume to worry about.

   Claude checked every answer and explanation on 6 Dec.
2. **UptimeRobot (1 min).** Open the dashboard and check "BitBlitz server" and "BitBlitz screens" both
   show Up.
3. **Live check from home (3 min).** Claude puts the command in a Terminal tab. You type the
   passphrase there, never in chat. It creates a throwaway game, joins it from a phone and
   reports any browser errors.
4. **School Wi-Fi test (5 min, at school, the most important step).**
   1. On your school laptop and on a phone, both on school Wi-Fi, open
      `https://bitblitz.gcoat.workers.dev/api/health`. It should show `{"ok":true,...}`.
      A block page or a spinner means the school filters it: see "If something goes wrong" below.
   2. On the laptop, open `https://www.thinkinbits.site/play/#host`, log in, and create a game with
      the **smoke-test** sample.
   3. Join from the phone on school Wi-Fi. Play the 3 questions.
   4. On the phone, turn Wi-Fi off for 5 seconds, then on. It should come back in the same seat.
   5. Tell Claude what happened: worked, slow, or stuck.

   Also check whether students may use phones in class, and whether they get school Wi-Fi.
5. **Projector (1 min, if you can).** Plug in once, and check the code and QR are readable from the
   back row.

## Tuesday before class (10 min)

1. Charge the laptop. Have a phone hotspot ready.
2. **Before plugging into the projector:** open `https://www.thinkinbits.site/play/#host` and log in.
   The passphrase never shows on the projector this way.
3. Next to "Or try a practice sample", click **circles-warm-up**, then press **Create game**. Do this no more than an hour before class.
4. In **Settings**, decide:
   - **Generated nicknames only**: on for zero risk of rude names. Off lets students pick names
     (a filter blocks rude ones, and you can rename or remove).
5. Keep this tab open. Plug into the projector. The lobby shows the code and the QR.

## In class (about 15 minutes)

| Time | You | Students |
|---|---|---|
| 0:00 | Projector on the lobby. Say: "Phones out, scan the QR, pick a nickname." | Scan the QR, or open `www.thinkinbits.site/play` and type the code. Choose a nickname. |
| 0:03 | Watch names appear. When everyone is in, press **Lock room**, then **Start**. | Wait on "You're in". |
| 0:04 | Explain the rules once: faster right answers score more; question 1 is practice for no points; on the "select all that apply" question, each wrong tick cancels a right one, so ticking everything scores nothing. | Listen. |
| 0:05 | Questions run. After each reveal, read the "Why:" line and talk it through. Press **Next** when ready. **Pause** stops the clock if you need to talk. | Tap the coloured tile that matches the answer on the projector. See right or wrong, points and rank. |
| ~0:13 | **Podium**. Then **Answer review**: open the most-missed question and discuss it. | See their final rank. |
| ~0:15 | Done. The game ends by itself; nothing is kept with real names. | Close the page. |

The Circles quiz has 3 min 25 s of question time. With reveals and discussion it takes about 10 to 12 minutes.

## If something goes wrong

| Problem | Do this |
|---|---|
| **The school blocks it** (block page, or it spins) | Students switch to mobile data. You use your phone's hotspot on the laptop. Ask IT to allow `bitblitz.gcoat.workers.dev` and `www.thinkinbits.site` for next time. |
| Joining works but answers stall or "Reconnecting" keeps showing | The school blocks live connections. Same fix: mobile data and hotspot. |
| A student drops or their phone sleeps | They reopen the link or type the code again. They keep their seat and score. |
| The projector shows "Reconnecting" | Wait. It comes back by itself within a few seconds, on the same question. Phones keep playing meanwhile (tested 6 Dec). |
| You close the projector tab | Open `https://www.thinkinbits.site/play/#host`, log in, press **Resume game**. |
| Login refused | Wait for the time it shows (5 tries per 10 minutes on your laptop), or log in on the hotspot. |
| A rude nickname | **Players**, then **Rename** or **Remove**. |
| A student without a phone | Pair them with a neighbour. |
| Nothing works | Show the questions on a slide and do hands-up. |

## Risks for a real class

1. **School network filters (biggest).** Free hosting addresses like `*.workers.dev` are often on
   school block lists. Monday's test answers this. The lasting fix is the game server on your own
   domain (needs a DNS change, your call, not before Tuesday).
2. **Phones in class.** School rules, students without data, students without phones.
3. **Real devices.** Tested on Chrome and on Safari's engine on a Mac; not yet on a range of real
   student phones. Monday's phone test covers one.
4. **Penalty rule.** New since last week. Say it out loud before the first question, or a student
   who ticks everything will feel cheated.
5. **Tuesday morning deploys.** None planned. Nothing changes on the server between Monday's test
   and the class unless you say yes.
