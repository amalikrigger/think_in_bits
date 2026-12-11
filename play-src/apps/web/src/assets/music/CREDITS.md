# BitBlitz built-in music: credits

The game plays these tracks on the projector whenever a quiz names no music of its own. See `apps/web/src/lib/sound.ts`.

The file names must stay `lobby.mp3`, `question.mp3` and `podium.mp3`, because the game finds each track by its slot name.

| File | Plays during | Title | Artist | Source |
|---|---|---|---|---|
| `lobby.mp3` | lobby (loops) | Game show | Kulakovka | https://pixabay.com/music/old-school-hip-hop-game-show-618590/ |
| `question.mp3` | countdown and question (loops) | Quiz thinking timer | SolarFLEX | https://pixabay.com/music/ambient-quiz-thinking-timer-569520/ |
| `podium.mp3` | podium (plays once) | Victory (short) | Brutaldesign | https://pixabay.com/music/orchestral-victory-short-587230/ |

**Licence.** All three are under the Pixabay Content License (https://pixabay.com/service/license-summary/): free to use in this app, and no attribution is required. We credit the artists anyway.

- Don't distribute these files on their own, as standalone music. They ship only inside the game.
- "Game show" and "Quiz thinking timer" are registered with YouTube Content ID. A video of a class using them may be flagged on YouTube; that doesn't affect use in class.

**Chosen by Amali, 11 Dec 2026.** Nothing has vocals, and none is a game or TV theme.

**Changes from the originals** (made with ffmpeg):
- Converted to mono MP3s at 44.1 kHz, so each is under 1 MB.
  - lobby: 56 kbps, 2:01
  - question: 56 kbps, 1:20
  - podium: 80 kbps, 0:13
- Loudness evened out:
  - lobby: about −17 LUFS
  - question: about −20 LUFS, quieter so the teacher can talk over it
  - podium: about −17 LUFS
- Short fades at the ends of the lobby and podium tracks, so the lobby loops without a click. The question track is made to loop, so it has no fade.
