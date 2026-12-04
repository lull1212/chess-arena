import { Chess } from "chess.js";

export const RATINGS = [
  250, 400, 600, 800, 1000, 1200,
  1400, 1600, 1800, 2000, 2200, 2500
];

type Difficulty = {
  skill: number;
  depth: number;
  time: number;
  randomChance: number;
};

// Approximate human-strength settings.
// Stockfish Elo limits have a minimum around 1350,
// so Skill Level and occasional legal-move randomness
// are also used for the lower requested ratings.
const DIFFICULTY: Record<number, Difficulty> = {
  250:  { skill: 0,  depth: 2,  time: 100,  randomChance: 0.55 },
  400:  { skill: 1,  depth: 3,  time: 150,  randomChance: 0.45 },
  600:  { skill: 2,  depth: 4,  time: 200,  randomChance: 0.35 },
  800:  { skill: 4,  depth: 5,  time: 250,  randomChance: 0.25 },
  1000: { skill: 5,  depth: 6,  time: 300,  randomChance: 0.18 },
  1200: { skill: 7,  depth: 7,  time: 400,  randomChance: 0.12 },
  1400: { skill: 9,  depth: 9,  time: 500,  randomChance: 0.08 },
  1600: { skill: 11, depth: 11, time: 700,  randomChance: 0.04 },
  1800: { skill: 13, depth: 13, time: 900,  randomChance: 0.02 },
  2000: { skill: 16, depth: 15, time: 1200, randomChance: 0 },
  2200: { skill: 18, depth: 18, time: 1800, randomChance: 0 },
  2500: { skill: 20, depth: 22, time: 2500, randomChance: 0 }
};

export class ChessAI {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private pending:
    | ((move: string) => void)
    | null = null;
  private failed:
    | ((error: Error) => void)
    | null = null;

  private initialized = false;

  private createEngine(): Promise<void> {
    if (this.ready) return this.ready;

    this.ready = new Promise((resolve, reject) => {
      try {
        // Copy stockfish.js and its matching WASM file
        // into public/stockfish before starting the app.
        this.worker = new Worker("/stockfish/stockfish-nnue-16-single.js");;

        const timeout = window.setTimeout(() => {
          reject(new Error("Stockfish initialization timed out"));
        }, 30000);

        this.worker.onmessage = (event: MessageEvent) => {
          const message = String(event.data);

          if (message.includes("uciok")) {
            this.worker?.postMessage("isready");
          }

          if (message.includes("readyok")) {
            window.clearTimeout(timeout);
            this.initialized = true;
            resolve();
          }

          if (message.startsWith("bestmove")) {
            const match = message.match(
              /bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/
            );

            if (match && this.pending) {
              this.pending(match[1]);
              this.pending = null;
              this.failed = null;
            } else if (this.failed) {
              this.failed(new Error("Stockfish returned no legal move"));
              this.failed = null;
              this.pending = null;
            }
          }
        };

        this.worker.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("Could not load Stockfish worker"));
        };

        this.worker.postMessage("uci");
      } catch (error) {
        reject(error);
      }
    });

    return this.ready;
  }

  async getMove(fen: string, rating: number): Promise<string> {
    await this.createEngine();

    if (!this.worker || !this.initialized) {
      throw new Error("Stockfish is not ready");
    }

    const level = DIFFICULTY[rating] || DIFFICULTY[1200];

    // Weak opponents occasionally make a random legal move.
    // This prevents low levels from playing like a strong engine
    // with merely a shallow search.
    if (Math.random() < level.randomChance) {
      const game = new Chess(fen);
      const moves = game.moves({ verbose: true });

      if (moves.length > 0) {
        const move = moves[
          Math.floor(Math.random() * moves.length)
        ];

        return (
          move.from +
          move.to +
          (move.promotion || "")
        );
      }
    }

    return new Promise((resolve, reject) => {
      this.pending = resolve;
      this.failed = reject;

      const engine = this.worker!;

      // Reset previous search and configure the new opponent.
      engine.postMessage("stop");
      engine.postMessage("ucinewgame");

      engine.postMessage(
        `setoption name Skill Level value ${level.skill}`
      );

      engine.postMessage(
        "setoption name UCI_LimitStrength value true"
      );

      // Stockfish's UCI_Elo range does not reach the lowest
      // requested ratings. Skill Level handles those levels.
      const elo = Math.max(1350, Math.min(2850, rating));

      engine.postMessage(
        `setoption name UCI_Elo value ${elo}`
      );

      engine.postMessage(`position fen ${fen}`);

      engine.postMessage(
        `go depth ${level.depth} movetime ${level.time}`
      );

      window.setTimeout(() => {
        if (this.pending === resolve) {
          this.pending = null;
          this.failed = null;
          reject(new Error("Stockfish search timed out"));
        }
      }, level.time + 15000);
    });
  }

  destroy() {
    this.worker?.postMessage("quit");
    this.worker?.terminate();

    this.worker = null;
    this.ready = null;
    this.pending = null;
    this.failed = null;
    this.initialized = false;
  }
}
