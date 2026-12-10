// The class log: one JSON line per notable game event, so a strange moment in a lesson can be
// explained afterwards from Workers Logs instead of guessed at. Fields are counts, codes and
// reasons only. Each event's shape is fixed here, so a nickname cannot be logged by accident.

export type QuestionCloseReason = "timer" | "all_answered" | "teacher";

export type ClassLogEvent =
  | { event: "game_created"; game: string; questions: number }
  | { event: "game_started"; game: string; players: number; sockets: number }
  | {
      event: "question_closed";
      game: string;
      question: number;
      reason: QuestionCloseReason;
      answered: number;
      expected: number;
      sockets: number;
    }
  | { event: "player_dropped"; game: string; phase: string; connected: number; players: number }
  | { event: "player_resumed"; game: string; phase: string; connected: number; players: number }
  | { event: "host_away"; game: string; phase: string }
  | { event: "room_full"; game: string; limit: "players" | "sockets" }
  | { event: "flood_closed"; game: string; role: "pending" | "host" | "player" }
  | { event: "host_auth_failed"; game: string }
  | { event: "game_expired"; game: string; phase: string; players: number };

export function classLog(entry: ClassLogEvent): void {
  console.log(JSON.stringify(entry));
}
