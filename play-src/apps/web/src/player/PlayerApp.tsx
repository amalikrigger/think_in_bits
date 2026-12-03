import { NICKNAME_MAX_CHARS, REJECTION_TEXT } from "../lib/rejection-text";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BrandBar } from "../components/BrandBar";
import { CenteredCard, Screen } from "../components/Screen";
import { fetchGameInfo, type GameInfo } from "../lib/api";
import { addressForStep, codeFromSearch } from "../lib/code-in-url";
import { charCount, clampChars, spacedCode } from "../lib/format";
import { lastNickname, playerSeat } from "../lib/storage";
import { PlayerGame } from "./PlayerGame";

// Student flow: code → nickname → game. A saved seat skips straight back into the game,
// so a refresh, a lock screen or a Wi-Fi blip resumes with the same score.

type Step =
  | { kind: "code"; error?: string }
  | { kind: "nickname"; code: string; info: Extract<GameInfo, { exists: true }>; error?: string }
  | { kind: "playing"; code: string; nickname: string };

const OFFLINE_TEXT = "Can't reach the game. Check your Wi-Fi and try again.";

function initialStep(): Step {
  const code = codeFromSearch(window.location.search);
  if (code && /^\d{6}$/.test(code)) {
    const seat = playerSeat.get(code);
    if (seat) return { kind: "playing", code, nickname: seat.nickname };
  }
  return { kind: "code" };
}

export function PlayerApp() {
  const [step, setStep] = useState<Step>(initialStep);
  const [urlCode] = useState(() => codeFromSearch(window.location.search));
  const previousKind = useRef(step.kind);

  // Keep the open game's code in the address bar so a refresh resumes the seat.
  useEffect(() => {
    const leftGame = step.kind === "code" && previousKind.current !== "code";
    previousKind.current = step.kind;
    const address = addressForStep(window.location.href, step.kind === "code" ? null : step.code, leftGame);
    if (address) window.history.replaceState(window.history.state, "", address);
  }, [step]);

  async function openGame(code: string) {
    let info: GameInfo;
    try {
      info = await fetchGameInfo(code);
    } catch {
      return setStep({ kind: "code", error: OFFLINE_TEXT });
    }
    if (!info.exists) return setStep({ kind: "code", error: `No game with code ${spacedCode(code)}. Check the screen.` });
    const seat = playerSeat.get(code);
    if (seat) return setStep({ kind: "playing", code, nickname: seat.nickname });
    if (!info.joinable) {
      const reason = info.locked
        ? REJECTION_TEXT.room_locked
        : info.phase === "podium" || info.phase === "ended"
          ? REJECTION_TEXT.game_over
          : REJECTION_TEXT.game_started;
      return setStep({ kind: "code", error: reason });
    }
    setStep({ kind: "nickname", code, info });
  }

  // A QR or link with ?c= (or ?code=) skips typing the code.
  useEffect(() => {
    if (step.kind === "code" && !step.error && urlCode && /^\d{6}$/.test(urlCode)) void openGame(urlCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (step.kind === "playing") {
    return (
      <PlayerGame
        code={step.code}
        nickname={step.nickname}
        onRejected={async (reason) => {
          const info = await fetchGameInfo(step.code).catch(() => ({ exists: false }) as const);
          if (info.exists && info.joinable && reason !== "kicked") setStep({ kind: "nickname", code: step.code, info, error: REJECTION_TEXT[reason] });
          else setStep({ kind: "code", error: REJECTION_TEXT[reason] });
        }}
        onLeave={() => setStep({ kind: "code" })}
      />
    );
  }

  return (
    <Screen header={<BrandBar />}>
      <CenteredCard>
        {step.kind === "code" ? (
          <CodeForm error={step.error} initial={urlCode ?? ""} onSubmit={openGame} />
        ) : (
          <NicknameForm
            title={step.info.title}
            generated={step.info.generatedNicknames}
            error={step.error}
            onSubmit={(nickname) => {
              lastNickname.set(nickname);
              setStep({ kind: "playing", code: step.code, nickname });
            }}
            onBack={() => setStep({ kind: "code" })}
          />
        )}
      </CenteredCard>
    </Screen>
  );
}

function CodeForm({ error, initial, onSubmit }: { error?: string; initial: string; onSubmit: (code: string) => Promise<void> }) {
  const [code, setCode] = useState(initial.replace(/\D/g, "").slice(0, 6));
  const [busy, setBusy] = useState(false);
  const valid = /^\d{6}$/.test(code);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onSubmit(code);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="bb-card w-full p-6 text-center sm:p-8">
      <h1 className="mb-1 text-3xl font-extrabold">
        Bit<span className="text-primary">Blitz</span>
      </h1>
      <p className="mb-6 text-muted">Enter the game code on the screen</p>
      <label htmlFor="code" className="sr-only">
        Game code
      </label>
      <input
        id="code"
        className="bb-input mb-4 text-center font-mono text-4xl tracking-[0.3em]"
        inputMode="numeric"
        enterKeyHint="go"
        autoComplete="off"
        pattern="\d{6}"
        maxLength={6}
        placeholder="000000"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        autoFocus
        aria-describedby={error ? "code-error" : undefined}
        aria-invalid={error ? true : undefined}
      />
      {error && (
        <p id="code-error" role="alert" className="mb-4 font-semibold text-coral">
          {error}
        </p>
      )}
      <button type="submit" className="bb-btn bb-btn-primary w-full text-lg" disabled={!valid || busy}>
        {busy ? "Finding game…" : "Enter"}
      </button>
    </form>
  );
}

function NicknameForm({
  title,
  generated,
  error,
  onSubmit,
  onBack,
}: {
  title: string;
  generated: boolean;
  error?: string;
  onSubmit: (nickname: string) => void;
  onBack: () => void;
}) {
  const [nickname, setNickname] = useState(() => lastNickname.get() ?? "");
  const trimmed = nickname.trim();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (generated || trimmed) onSubmit(generated ? "player" : trimmed);
      }}
      className="bb-card w-full p-6 text-center sm:p-8"
    >
      <p className="mb-1 text-sm font-semibold uppercase tracking-widest text-muted">Joining</p>
      <h1 className="mb-5 text-2xl font-extrabold [overflow-wrap:anywhere]">{title}</h1>
      {generated ? (
        <p className="mb-6 text-muted">Your teacher has turned on generated nicknames. You'll get a fun one when you join.</p>
      ) : (
        <>
          <label htmlFor="nickname" className="mb-1 block text-left font-semibold">
            Nickname
          </label>
          <p className="mb-3 text-left text-sm text-muted">Not your real name. Keep it friendly.</p>
          {/* No maxLength: browsers count UTF-16 units there, the server counts characters. */}
          <input
            id="nickname"
            className="bb-input"
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="go"
            value={nickname}
            onChange={(e) => setNickname(clampChars(e.target.value, NICKNAME_MAX_CHARS))}
            autoFocus
            aria-describedby={error ? "nickname-error" : undefined}
            aria-invalid={error ? true : undefined}
          />
          <p className="mb-4 mt-1 text-right text-sm text-muted" aria-hidden="true">
            {charCount(nickname)}/{NICKNAME_MAX_CHARS}
          </p>
        </>
      )}
      {error && (
        <p id="nickname-error" role="alert" className="mb-4 font-semibold text-coral">
          {error}
        </p>
      )}
      <button type="submit" className="bb-btn bb-btn-primary mb-3 w-full text-lg" disabled={!generated && !trimmed}>
        Join game
      </button>
      <button type="button" className="bb-btn bb-btn-sm text-muted underline" onClick={onBack}>
        Different code
      </button>
    </form>
  );
}
