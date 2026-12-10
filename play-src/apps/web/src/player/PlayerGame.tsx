import type { ClientMessage, JoinRejection, PlayerView, ServerMessage } from "@bitblitz/schema";
import { REJECTION_TEXT } from "../lib/rejection-text";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnswerTile } from "../components/AnswerTile";
import { BrandBar, ConnectionBadge } from "../components/BrandBar";
import { MathText, preloadMath } from "../components/MathText";
import { QuestionMedia } from "../components/QuestionMedia";
import { Screen } from "../components/Screen";
import { TileShape } from "../components/TileShape";
import { TimerRing } from "../components/TimerRing";
import { countOf, formatPoints, ordinal } from "../lib/format";
import { liveText } from "../lib/live-text";
import { answerColumns, isShortAnswer, PODIUM_BUILD_MS } from "../lib/stage";
import { ANSWER_ACK_TIMEOUT_MS, answerAfterResume, type InFlightAnswer } from "../lib/socket-logic";
import { playerSeat } from "../lib/storage";
import { tile } from "../lib/tiles";
import { useGameSocket } from "../lib/useGameSocket";
import { useViewport } from "../lib/useViewport";
import { useWakeLock } from "../lib/wakeLock";

// One-thumb phone screen. Tiles fill the lower part of the screen; single and
// true/false submit on tap, multi-select toggles and then submits from the footer.
// The chosen answer and the in-flight submission live here (not in the answer screen),
// so they survive re-renders, a reconnect, and the paused overlay coming and going.

type Pending = { index: number; choice: number[] };
type Progress = { count: number; total: number };

/** Shown when an answer still had not reached the server after a reconnect and one resend. */
export const ANSWER_LOST_TEXT = "Your answer didn't reach the game. Tap it again.";

// The screen stays on from the first countdown until the podium; the lobby can sleep.
const AWAKE_PHASES = new Set<PlayerView["phase"]>(["countdown", "question", "reveal", "leaderboard"]);

export function PlayerGame({
  code,
  nickname,
  onRejected,
  onLeave,
}: {
  code: string;
  nickname: string;
  onRejected: (reason: JoinRejection) => void;
  onLeave: () => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  // Tiles lock the moment one is tapped, so a double tap can't submit twice; the lock
  // lifts if the server rejects the answer (too late, not accepting).
  // `inflight` is the same answer until the server confirms it. The ref is what the socket
  // callbacks read; the state copy re-renders "Sending…" into "Answer sent".
  const [pending, setPendingState] = useState<InFlightAnswer | null>(null);
  const inflightRef = useRef<InFlightAnswer | null>(null);
  const [picked, setPicked] = useState<Pending>({ index: -1, choice: [] });
  const [progress, setProgress] = useState<Progress | null>(null);
  const ackTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Set when the connection was replaced while an answer was unconfirmed: the next view
  // (from the new connection) decides whether to resend it.
  const awaitingResumeRef = useRef(false);
  const sendRef = useRef<(message: ClientMessage) => boolean>(() => false);
  const reconnectRef = useRef<() => void>(() => undefined);

  const setInflight = useCallback((next: InFlightAnswer | null) => {
    inflightRef.current = next;
    setPendingState(next);
    if (!next || next.acked) clearTimeout(ackTimerRef.current);
    if (!next) awaitingResumeRef.current = false;
  }, []);

  /** Sends the answer and gives the server ANSWER_ACK_TIMEOUT_MS to confirm it. */
  const sendAnswer = useCallback(
    (answer: InFlightAnswer): boolean => {
      if (!sendRef.current({ type: "answer", questionIndex: answer.index, choice: answer.choice })) return false;
      setInflight(answer);
      clearTimeout(ackTimerRef.current);
      ackTimerRef.current = setTimeout(() => {
        const current = inflightRef.current;
        if (!current || current.acked || current.index !== answer.index) return;
        // A socket that swallowed the answer without an error is dead: replace it, and let
        // the resumed view say whether the answer got through.
        awaitingResumeRef.current = true;
        reconnectRef.current();
      }, ANSWER_ACK_TIMEOUT_MS);
      return true;
    },
    [setInflight],
  );

  const onMessage = useCallback(
    (message: ServerMessage) => {
      if (message.type === "welcome") playerSeat.set(code, { token: message.token, nickname: message.nickname });
      if (message.type === "join_rejected") {
        playerSeat.set(code, null);
        onRejected(message.reason);
      }
      if (message.type === "kicked") playerSeat.set(code, null);
      if (message.type === "answer_progress") setProgress({ count: message.count, total: message.total });
      if (message.type === "view" && message.view.role === "player") {
        const view = message.view;
        setProgress(view.phase === "question" ? view.answered : null);
        const inflight = inflightRef.current;
        if (inflight && awaitingResumeRef.current) {
          awaitingResumeRef.current = false;
          const decision = answerAfterResume(inflight, view);
          if (decision === "received") setInflight({ ...inflight, acked: true });
          else if (decision === "resend") {
            if (!sendAnswer({ ...inflight, acked: false, resent: true })) setInflight(null);
          } else {
            setInflight(null);
            if (decision === "give_up") setNotice(ANSWER_LOST_TEXT);
          }
        } else if (inflight && (view.phase !== "question" || view.question?.index !== inflight.index)) {
          setInflight(null);
        }
      }
      if (message.type === "answer_ack") {
        const inflight = inflightRef.current;
        if (inflight?.index !== message.questionIndex) return;
        // After a resend, "already answered" means the first copy arrived after all: that is a success.
        if (message.accepted || message.reason === "already_answered") setInflight({ ...inflight, acked: true });
        else {
          setInflight(null);
          setNotice(REJECTION_TEXT[message.reason]);
        }
      }
    },
    [code, onRejected, sendAnswer, setInflight],
  );

  const { status, view, send, stop, reconnect, stopReason } = useGameSocket<PlayerView>({
    code,
    role: "player",
    hello: () => {
      const seat = playerSeat.get(code);
      return seat ? { type: "resume", token: seat.token } : { type: "join", nickname };
    },
    onMessage,
  });
  useEffect(() => {
    sendRef.current = send;
    reconnectRef.current = reconnect;
  }, [send, reconnect]);

  useWakeLock(status !== "stopped" && view !== null && AWAKE_PHASES.has(view.phase));

  useEffect(() => () => clearTimeout(ackTimerRef.current), []);

  useEffect(() => {
    if (view?.phase !== "ended") return;
    // A finished game is not resumed: a refresh, or opening the page next lesson, starts fresh.
    playerSeat.set(code, null);
    stop("The game has ended. Thanks for playing!");
  }, [view?.phase, stop, code]);

  // Download KaTeX while the lobby waits, so the first math prompt renders at once.
  useEffect(() => {
    void preloadMath();
  }, []);

  // An answer sent into a socket that then died may never have reached the server. Keep the
  // tiles locked (showing "Sending…", never "Answer sent") and let the resumed view decide
  // whether to resend it, exactly as after an ack timeout.
  useEffect(() => {
    if (status !== "reconnecting") return;
    const inflight = inflightRef.current;
    if (!inflight || inflight.acked) return;
    clearTimeout(ackTimerRef.current);
    awaitingResumeRef.current = true;
  }, [status]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const question = view?.phase === "question" ? view.question : null;
  const choice = question && picked.index === question.index ? picked.choice : [];
  const received = question !== null && view!.answer !== null;
  const locked = question !== null && (received || pending?.index === question.index);
  const confirmed = received || (pending !== null && pending.acked);

  function submit(answer: number[]) {
    if (!question || locked) return;
    if (!sendAnswer({ index: question.index, choice: answer, acked: false, resent: false })) {
      setNotice("Not connected. Hold on, reconnecting…");
    }
  }

  function pick(i: number) {
    if (!question) return;
    if (question.type !== "multi") return submit([i]);
    setPicked({ index: question.index, choice: choice.includes(i) ? choice.filter((x) => x !== i) : [...choice, i] });
  }

  const multiFooter =
    question && question.type === "multi" && !locked ? (
      <div className="bb-footer mx-auto w-full max-w-xl px-4 pt-2">
        <button type="button" className="bb-btn bb-btn-primary min-h-14 w-full text-lg" disabled={choice.length === 0 || view!.paused} onClick={() => submit(choice)}>
          Submit{choice.length > 0 ? ` (${choice.length})` : ""}
        </button>
      </div>
    ) : undefined;

  const gameOver = view !== null && (view.phase === "podium" || view.phase === "ended");
  const stoppedEarly = status === "stopped" && !gameOver;

  return (
    <Screen
      header={
        <BrandBar
          compact
          right={
            <>
              {/* Closing the socket after the final screen is the normal ending, not a lost connection. */}
              {!(gameOver && status === "stopped") && <ConnectionBadge status={status} />}
              {view && (
                <span className="max-w-28 truncate rounded-full bg-white/10 px-3 py-1 text-sm font-bold sm:max-w-40">
                  <span className="sr-only">You are </span>
                  {view.nickname}
                </span>
              )}
            </>
          }
        />
      }
      footer={multiFooter}
      mainClassName="mx-auto w-full max-w-xl px-4"
    >
      {stoppedEarly ? (
        <Message title={stopReason ?? "Disconnected"}>
          <button type="button" className="bb-btn bb-btn-primary mt-4" onClick={onLeave}>
            Join another game
          </button>
        </Message>
      ) : !view ? (
        <Message
          title={status === "reconnecting" ? "Reconnecting…" : "Joining…"}
          detail={status === "reconnecting" ? "Check your Wi-Fi. We'll keep trying." : undefined}
        >
          {status === "reconnecting" && (
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <button type="button" className="bb-btn bb-btn-ghost" onClick={reconnect}>
                Try again now
              </button>
              <button type="button" className="bb-btn bb-btn-quiet" onClick={onLeave}>
                Different code
              </button>
            </div>
          )}
        </Message>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${view.phase}-${view.question?.index ?? ""}`}
            className="flex flex-1 flex-col"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <PhaseView view={view} code={code} locked={locked} confirmed={confirmed} progress={progress} choice={choice} onPick={pick} onLeave={onLeave} />
          </motion.div>
        </AnimatePresence>
      )}

      <p className="sr-only-live" aria-live="polite" aria-atomic="true">
        {liveText(view, status)}
      </p>

      {view?.paused && view.phase !== "lobby" && (
        <div role="status" className="fixed inset-x-4 top-14 z-20 mx-auto max-w-xl rounded-2xl bg-surface-raised p-4 text-center text-lg font-bold shadow-xl">
          ❚❚ Paused by the teacher
        </div>
      )}
      <AnimatePresence>
        {notice && (
          // Shown under the header, over the prompt rather than over the tiles a thumb is aiming at.
          <motion.p
            role="alert"
            className={`fixed inset-x-4 z-20 mx-auto max-w-xl rounded-2xl bg-coral p-4 text-center font-bold text-[#0a0a0a] shadow-xl ${view?.paused ? "top-36" : "top-14"}`}
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {notice}
          </motion.p>
        )}
      </AnimatePresence>
    </Screen>
  );
}

type PhaseProps = {
  view: PlayerView;
  code: string;
  locked: boolean;
  /** The server has the answer (ack or resumed view), so "Answer sent" is true. */
  confirmed: boolean;
  progress: Progress | null;
  choice: number[];
  onPick: (index: number) => void;
  onLeave: () => void;
};

function PhaseView(props: PhaseProps) {
  const { view } = props;
  switch (view.phase) {
    case "lobby":
      return (
        <Message title="You're in!" detail={`Look for ${view.nickname} on the big screen.`}>
          <p className="text-muted">
            {view.playerCount} player{view.playerCount === 1 ? "" : "s"} waiting
          </p>
          {view.team && <p className="mt-2 font-bold text-primary">Team {view.team}</p>}
          <p className="mt-6 text-sm text-muted">Keep this page open. If you lose Wi-Fi, you'll come straight back in.</p>
        </Message>
      );
    case "countdown":
      return (
        <Message title="Get ready!" detail={view.question ? `Question ${view.question.index + 1} of ${view.question.total}` : undefined}>
          {view.question && view.showAnswersOnDevice && (
            <p className="text-xl font-semibold [overflow-wrap:anywhere]">
              <MathText text={view.question.prompt} />
            </p>
          )}
        </Message>
      );
    case "question":
      return <AnswerScreen {...props} />;
    case "reveal":
    case "leaderboard":
      return <ResultScreen view={view} />;
    case "podium":
    case "ended":
      return <FinalScreen view={view} onLeave={props.onLeave} />;
  }
}

function AnswerScreen({ view, code, locked, confirmed, progress, choice, onPick }: PhaseProps) {
  const question = view.question!;
  const { width } = useViewport();

  if (locked) {
    // Class feedback (9 Dec 2026): the pick stays off the screen until the reveal, so a
    // neighbour glancing at this phone learns nothing they could copy. The clock and the
    // class count keep an early finisher watching instead of drifting into other apps.
    return (
      <Message title="Locked in!" detail="Waiting for everyone else…">
        <TimerRing timer={view.timer} paused={view.paused} className="w-24 text-2xl" />
        {progress && (
          <p className="text-lg font-semibold">
            {progress.count} of {progress.total} answered
          </p>
        )}
        {confirmed ? <p className="font-bold text-good">Answer sent ✓</p> : <p className="font-bold text-muted">Sending your answer…</p>}
        <p className="text-sm text-muted">Your answer stays hidden until the reveal.</p>
      </Message>
    );
  }

  const multi = question.type === "multi";
  const shapesOnly = !view.showAnswersOnDevice;
  const allShort = question.answers.every((a) => isShortAnswer(a.text));
  const columns = answerColumns(question.answers.length, width, shapesOnly, allShort);
  // Five or six stacked tiles, or a grid on a narrow phone, use the compact tile.
  const dense = (question.answers.length >= 5 && columns === 1) || (columns === 2 && width < 640 && !shapesOnly);
  return (
    <section className="bb-answer-screen flex flex-1 flex-col gap-3 pt-2">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-muted">
          {question.index + 1} / {question.total}
          {multi && " · select all that apply"}
        </span>
        <TimerRing timer={view.timer} paused={view.paused} className="w-14" />
      </div>
      {!shapesOnly && (
        // Long prompts step down a size so the tiles stay within a thumb's reach.
        <h1 className={`font-bold leading-snug [overflow-wrap:anywhere] ${question.prompt.length > 160 ? "text-base" : question.prompt.length > 90 ? "text-lg" : "text-xl"}`}>
          <MathText text={question.prompt} />
        </h1>
      )}
      {!shapesOnly && question.media && <QuestionMedia media={question.media} code={code} />}
      <div className={`bb-answer-grid mt-auto grid gap-3 ${columns === 2 ? "grid-cols-2" : ""}`} role="group" aria-label="Answers">
        {question.answers.map((answer, i) => (
          <AnswerTile
            key={i}
            index={i}
            text={answer.text}
            multi={multi}
            size={dense ? "device-dense" : "device"}
            selected={choice.includes(i)}
            disabled={view.paused}
            onPress={() => onPick(i)}
          />
        ))}
      </div>
    </section>
  );
}

const OUTCOME = {
  correct: { title: "Correct!", color: "var(--bb-good)", mark: "✓" },
  partial: { title: "Partly right", color: "var(--bb-tile-5)", mark: "½" },
  wrong: { title: "Not this time", color: "var(--bb-bad)", mark: "✕" },
  no_answer: { title: "Time's up", color: "var(--bb-text-muted)", mark: "✕" },
  skipped: { title: "Skipped", color: "var(--bb-text-muted)", mark: "–" },
} as const;

/**
 * After the reveal, a student who missed it sees the right answer on their own phone, with
 * the explanation folded so it doesn't push their result off a small screen. `view.reveal` is
 * only ever sent in the reveal phase, so this can never leak an answer early.
 */
function CorrectAnswer({ view }: { view: PlayerView }) {
  const reveal = view.reveal;
  const question = view.question;
  if (!reveal || !question || reveal.correct.length === 0) return null;
  return (
    <div className="bb-card w-full p-4 text-left">
      <p className="mb-2 font-semibold text-muted">{reveal.correct.length > 1 ? "The right answers" : "The right answer"}</p>
      <div className="grid gap-2" role="list" aria-label={reveal.correct.length > 1 ? "The right answers" : "The right answer"}>
        {reveal.correct.map((i) => (
          <AnswerTile key={i} index={i} text={question.answers[i]?.text ?? null} correct size="device-dense" />
        ))}
      </div>
      {reveal.explanation && (
        <details className="mt-3">
          <summary className="cursor-pointer font-semibold">Why?</summary>
          <p className="mt-2 [overflow-wrap:anywhere]">
            <MathText text={reveal.explanation} />
          </p>
        </details>
      )}
    </div>
  );
}

function ResultScreen({ view }: { view: PlayerView }) {
  const result = view.result;
  if (!result)
    return (
      <Message title="Watch the screen" detail="You joined after this question opened.">
        <CorrectAnswer view={view} />
      </Message>
    );
  const outcome = OUTCOME[result.outcome];
  const parts = [`Speed ${formatPoints(result.points.speed)}`];
  if (result.points.first) parts.push(`First ${result.points.first}`);
  if (result.points.streak) parts.push(`Streak +${result.points.streak}`);

  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 py-4 text-center">
      <motion.div
        className="flex h-28 w-28 items-center justify-center rounded-full text-6xl font-extrabold text-[#0a0a0a]"
        style={{ background: outcome.color, boxShadow: `0 0 40px ${outcome.color}` }}
        initial={{ scale: 0.4 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 14 }}
        aria-hidden="true"
      >
        {outcome.mark}
      </motion.div>
      <h1 className="text-4xl font-extrabold">{outcome.title}</h1>
      {result.points.total > 0 ? (
        <>
          <p className="text-5xl font-extrabold text-primary">+{formatPoints(result.points.total)}</p>
          <p className="text-lg text-muted">{parts.join(" · ")}</p>
        </>
      ) : (
        result.outcome === "correct" && <p className="text-lg text-muted">Practice question: no points</p>
      )}
      {result.streak >= 2 && <p className="font-bold text-amber">🔥 {result.streak} in a row</p>}
      {result.outcome !== "correct" && <CorrectAnswer view={view} />}
      <div className="bb-card mt-2 w-full p-5">
        <p className="text-2xl font-bold">You're in {ordinal(result.rank)}</p>
        <p className="text-muted">{formatPoints(result.score)} points</p>
        {result.behind && (
          <p className="mt-2 text-muted">
            {formatPoints(result.behind.points)} behind {result.behind.nickname}
          </p>
        )}
      </div>
    </section>
  );
}

function FinalScreen({ view, onLeave }: { view: PlayerView; onLeave: () => void }) {
  const reduced = useReducedMotion();
  // While the projector builds the podium, the phone points at it instead of spoiling it.
  const [revealed, setRevealed] = useState(view.phase === "ended" || Boolean(reduced));
  useEffect(() => {
    if (revealed) return;
    const timer = setTimeout(() => setRevealed(true), PODIUM_BUILD_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  const leave = (
    <button type="button" className="bb-btn bb-btn-ghost mt-4" onClick={onLeave}>
      Join another game
    </button>
  );
  if (!revealed) {
    return (
      <Message title="Look up at the podium!" detail="The winners are about to appear.">
        {leave}
      </Message>
    );
  }
  const top3 = view.rank !== null && view.rank <= 3;
  return (
    <Message title={view.rank ? `You finished ${ordinal(view.rank)}` : "Game over"} detail={`${formatPoints(view.score)} points`}>
      {top3 && (
        <p className="text-5xl" aria-hidden="true">
          {["🥇", "🥈", "🥉"][view.rank! - 1]}
        </p>
      )}
      <p className="text-muted">of {countOf(view.playerCount, "player")}.</p>
      {leave}
    </Message>
  );
}

function Message({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center">
      <h1 className="text-3xl font-extrabold [overflow-wrap:anywhere] sm:text-4xl">{title}</h1>
      {detail && <p className="text-xl text-muted">{detail}</p>}
      {children}
    </section>
  );
}
