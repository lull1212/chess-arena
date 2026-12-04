import { useEffect, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import { ChessAI, RATINGS } from "./chess/ai";
import { socket } from "./multiplayer/socket";

const PIECES: Record<string, string> = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟"
};

const TIMES: Record<string, number> = {
  Bullet: 60,
  "Blitz 3+2": 180,
  "Blitz 5+0": 300,
  "Rapid 10+0": 600,
  "Rapid 15+10": 900,
  Classical: 1800
};

type Mode = "local" | "ai" | "online";

export default function App() {
  const [game, setGame] = useState(() => {
  try {
    const saved = localStorage.getItem("chess-arena");
    return saved ? new Chess(saved) : new Chess();
  } catch {
    return new Chess();
  }
});

const [positionVersion, setPositionVersion] = useState(0);

  const [selected, setSelected] = useState<Square | null>(null);
  const [targets, setTargets] = useState<Square[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [mode, setMode] = useState<Mode>("local");
  const [rating, setRating] = useState(1200);
  const [timeControl, setTimeControl] = useState("Blitz 5+0");

  const [whiteTime, setWhiteTime] = useState(300);
  const [blackTime, setBlackTime] = useState(300);
  const [running, setRunning] = useState(false);

  const [thinking, setThinking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [analysis, setAnalysis] = useState(false);

  const [history, setHistory] = useState<string[]>(game.history());

  const [lastMove, setLastMove] = useState<{
    from: Square;
    to: Square;
  } | null>(null);

  const [roomCode, setRoomCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [myColor, setMyColor] = useState<"w" | "b">("w");
  const [lobby, setLobby] = useState("Choose a game mode");
  const [showLobby, setShowLobby] = useState(false);

  const [promotion, setPromotion] = useState<{
    from: Square;
    to: Square;
  } | null>(null);

  const gameRef = useRef(game);
  const aiRef = useRef(new ChessAI());
  const codeRef = useRef("");
  const soundRef = useRef<AudioContext | null>(null);
  const aiBusy = useRef(false);

  function updateGame(next: Chess) {
  gameRef.current = next;
  setGame(next);
  setHistory(next.history());
  localStorage.setItem("chess-arena", next.fen());
  setPositionVersion(v => v + 1);
}

  function playSound(type: string) {
    if (muted) return;

    try {
      const audio = soundRef.current || new AudioContext();
      soundRef.current = audio;

      const oscillator = audio.createOscillator();
      const gain = audio.createGain();

      oscillator.connect(gain);
      gain.connect(audio.destination);

      oscillator.frequency.value =
        type === "capture" ? 180 :
        type === "check" ? 620 :
        type === "end" ? 300 : 420;

      gain.gain.setValueAtTime(0.08, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        audio.currentTime + 0.13
      );

      oscillator.start();
      oscillator.stop(audio.currentTime + 0.13);
    } catch {
      // Audio unavailable.
    }
  }

  function status() {
    if (game.isCheckmate()) {
      return `Checkmate! ${game.turn() === "w" ? "Black" : "White"} wins`;
    }

    if (game.isStalemate()) return "Draw by stalemate";
    if (game.isThreefoldRepetition()) return "Draw by repetition";
    if (game.isInsufficientMaterial()) return "Draw: insufficient material";
    if (game.isDraw()) return "Draw";
    if (game.isCheck()) return "Check!";

    return game.turn() === "w" ? "White to move" : "Black to move";
  }

  function finishGame() {
    if (!gameRef.current.isGameOver()) return false;

    setRunning(false);
    setThinking(false);
    playSound("end");
    setLobby(status());

    return true;
  }

  function commitMove(
    from: Square,
    to: Square,
    promotionPiece = "q"
  ) {
    const current = gameRef.current;

    try {
      const move = current.move({
        from,
        to,
        promotion: promotionPiece
      });

      setSelected(null);
      setTargets([]);
      setPromotion(null);
      setLastMove({ from, to });

      updateGame(current);

      playSound(
        current.isCheck() ? "check" :
        move.captured ? "capture" : "move"
      );

      setRunning(true);

      if (finishGame()) return;

      if (mode === "online" && codeRef.current) {
        socket.emit(
          "make-move",
          {
            code: codeRef.current,
            move: { from, to, promotion: promotionPiece }
          },
          (response: any) => {
            if (!response?.ok) {
              setLobby(response?.error || "Move rejected");
            }
          }
        );
      }
    } catch {
      setSelected(null);
      setTargets([]);
    }
  }

  function selectSquare(square: Square) {
    setSelected(square);

    const moves = gameRef.current.moves({
      square,
      verbose: true
    });

    setTargets(moves.map(move => move.to));
  }

  function handleSquare(square: Square) {
  if (gameRef.current.isGameOver() || thinking) return;

  if (
    mode === "ai" &&
    gameRef.current.turn() === "b"
  ) return;

  if (
    mode === "online" &&
    gameRef.current.turn() !== myColor
  ) return;

  const piece = gameRef.current.get(square);

  if (selected) {
    if (targets.includes(square)) {
      const movingPiece = gameRef.current.get(selected);

      if (
        movingPiece?.type === "p" &&
        (square[1] === "8" || square[1] === "1")
      ) {
        setPromotion({ from: selected, to: square });
        return;
      }

      commitMove(selected, square);
      return;
    }

    if (piece?.color === gameRef.current.turn()) {
      selectSquare(square);
    } else {
      setSelected(null);
      setTargets([]);
    }

    return;
  }

  if (piece && piece.color === gameRef.current.turn()) {
    selectSquare(square);
  }
}

  function handleDrop(
  event: React.DragEvent,
  square: Square
) {
  event.preventDefault();

  if (gameRef.current.isGameOver() || thinking) return;

  if (
    mode === "ai" &&
    gameRef.current.turn() === "b"
  ) return;

  if (
    mode === "online" &&
    gameRef.current.turn() !== myColor
  ) return;

  const from = event.dataTransfer.getData("square") as Square;
  if (!from) return;

  const piece = gameRef.current.get(from);

  if (!piece || piece.color !== gameRef.current.turn()) return;

  const legal = gameRef.current.moves({
    square: from,
    verbose: true
  });

  if (!legal.some(move => move.to === square)) return;

  if (
    piece.type === "p" &&
    (square[1] === "8" || square[1] === "1")
  ) {
    setPromotion({ from, to: square });
  } else {
    commitMove(from, square);
  }
}

  function resetGame() {
    const next = new Chess();

    updateGame(next);
    setSelected(null);
    setTargets([]);
    setLastMove(null);
    setPromotion(null);

    setWhiteTime(TIMES[timeControl]);
    setBlackTime(TIMES[timeControl]);

    setRunning(false);
    setThinking(false);
    aiBusy.current = false;

    localStorage.removeItem("chess-arena");
    setLobby("New game started");
  }

  function createOnline() {
    setLobby("Creating game...");

    socket.emit("create-game", (result: any) => {
      if (!result?.ok) {
        setLobby(result?.error || "Could not create game");
        return;
      }

      codeRef.current = result.code;
      setRoomCode(result.code);
      setMyColor("w");
      setMode("online");

      updateGame(new Chess(result.fen));
      setShowLobby(true);
      setLobby("Waiting for your opponent...");
    });
  }

  function joinOnline() {
    const code = joinCode.trim().toUpperCase();

    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
      setLobby("Enter a valid six-character code");
      return;
    }

    setLobby("Joining game...");

    socket.emit("join-game", { code }, (result: any) => {
      if (!result?.ok) {
        setLobby(result?.error || "Could not join game");
        return;
      }

      codeRef.current = result.code;
      setRoomCode(result.code);
      setMyColor("b");
      setMode("online");

      updateGame(new Chess(result.fen));
      setShowLobby(false);
      setLobby("Connected! You play Black.");
    });
  }

  // Receive multiplayer updates.
  useEffect(() => {
    function onUpdate(result: any) {
      if (!result?.fen) return;

      const next = new Chess(result.fen);
      const moves = next.history({ verbose: true });
      const last = moves[moves.length - 1];

      updateGame(next);

      if (last) {
        setLastMove({
          from: last.from,
          to: last.to
        });

        playSound(
          next.isCheck() ? "check" :
          last.captured ? "capture" : "move"
        );
      }

      finishGame();
    }

    function onOpponent() {
      setLobby("Opponent connected! White moves first.");
    }

    function onDisconnect() {
      setLobby("Opponent disconnected.");
    }

    socket.on("game-update", onUpdate);
    socket.on("opponent-joined", onOpponent);
    socket.on("opponent-disconnected", onDisconnect);

    return () => {
      socket.off("game-update", onUpdate);
      socket.off("opponent-joined", onOpponent);
      socket.off("opponent-disconnected", onDisconnect);
    };
  }, [muted]);

  // Synchronize the game after reconnecting.
  useEffect(() => {
    if (mode !== "online" || !roomCode) return;

    function sync() {
      socket.emit("request-sync", roomCode, (result: any) => {
        if (result?.ok) {
          updateGame(new Chess(result.fen));
        }
      });
    }

    socket.on("connect", sync);

    if (socket.connected) sync();

    return () => {
      socket.off("connect", sync);
    };
  }, [mode, roomCode]);

  // Game clock.
  useEffect(() => {
    if (!running || game.isGameOver()) return;

    const timer = window.setInterval(() => {
      if (gameRef.current.turn() === "w") {
        setWhiteTime(value => {
          if (value <= 1) {
            setRunning(false);
            setLobby("Black wins on time");
            playSound("end");
            return 0;
          }

          return value - 1;
        });
      } else {
        setBlackTime(value => {
          if (value <= 1) {
            setRunning(false);
            setLobby("White wins on time");
            playSound("end");
            return 0;
          }

          return value - 1;
        });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [running, game]);

  // Computer opponent.
  useEffect(() => {
    if (
      mode !== "ai" ||
      game.turn() !== "b" ||
      game.isGameOver() ||
      aiBusy.current
    ) return;

    aiBusy.current = true;
    setThinking(true);

    let cancelled = false;

    async function think() {
      try {
        const currentFen = gameRef.current.fen();

        const bestMove = await aiRef.current.getMove(
          currentFen,
          rating
        );

        await new Promise(resolve => setTimeout(resolve, 450));

        if (
          cancelled ||
          gameRef.current.fen() !== currentFen
        ) return;

        commitMove(
          bestMove.slice(0, 2) as Square,
          bestMove.slice(2, 4) as Square,
          bestMove[4] || "q"
        );
      } catch (error) {
        console.error(error);
        setLobby("Stockfish unavailable. Check AI setup.");
      } finally {
        aiBusy.current = false;
        setThinking(false);
      }
    }

    think();

    return () => {
      cancelled = true;
      aiBusy.current = false;
    };
  }, [mode, game, rating, positionVersion]);

  // Read an invitation link.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = params.get("room");

    if (code) {
      setJoinCode(code.toUpperCase());
      setShowLobby(true);
      setLobby("Invite link detected. Join the game!");
    }
  }, []);

  // Clean up resources.
  useEffect(() => {
    return () => {
      aiRef.current.destroy();
      soundRef.current?.close();
    };
  }, []);

  function formatTime(seconds: number) {
    return (
      `${Math.floor(seconds / 60).toString().padStart(2, "0")}:` +
      `${(seconds % 60).toString().padStart(2, "0")}`
    );
  }

  const files = flipped
    ? ["h", "g", "f", "e", "d", "c", "b", "a"]
    : ["a", "b", "c", "d", "e", "f", "g", "h"];

  const ranks = flipped
    ? [1, 2, 3, 4, 5, 6, 7, 8]
    : [8, 7, 6, 5, 4, 3, 2, 1];

  const captured = game.history({ verbose: true })
    .filter(move => move.captured);

  const capturedWhite = captured
    .filter(move => move.color === "b")
    .map(move => PIECES["w" + move.captured]);

  const capturedBlack = captured
    .filter(move => move.color === "w")
    .map(move => PIECES["b" + move.captured]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">♞</span>
          CHESS <span>ARENA</span>
        </div>

        <div className="top-actions">
          <button onClick={() => setFlipped(!flipped)}>
            ↻ Flip board
          </button>
          <button onClick={() => setMuted(!muted)}>
            {muted ? "🔇" : "🔊"}
          </button>
          <button onClick={() => setAnalysis(!analysis)}>
            Analysis
          </button>
        </div>
      </header>

      <main className="layout">
        <aside className="sidebar">
          <h2>Play Chess</h2>

          <button className="mode-button" onClick={() => {
            resetGame();
            setMode("local");
            setLobby("Local two-player game");
          }}>
            <span>♟</span>
            <div>
              <strong>Local Game</strong>
              <small>Play on this device</small>
            </div>
          </button>

          <button className="mode-button" onClick={() => {
            resetGame();
            setMode("ai");
            setLobby("Play against the computer");
          }}>
            <span>🤖</span>
            <div>
              <strong>Play Computer</strong>
              <small>Choose your opponent</small>
            </div>
          </button>

          <button className="mode-button" onClick={() => setShowLobby(true)}>
            <span>👥</span>
            <div>
              <strong>Play a Friend</strong>
              <small>Online multiplayer</small>
            </div>
          </button>

          <div className="sidebar-divider" />

          <h3>Time Control</h3>

          <select
            value={timeControl}
            onChange={event => {
              const value = event.target.value;
              setTimeControl(value);
              setWhiteTime(TIMES[value]);
              setBlackTime(TIMES[value]);
              setRunning(false);
            }}
          >
            {Object.keys(TIMES).map(time => (
              <option key={time}>{time}</option>
            ))}
          </select>

          {mode === "ai" && (
            <>
              <h3>Computer Rating</h3>
              <select
                value={rating}
                onChange={event => setRating(Number(event.target.value))}
              >
                {RATINGS.map(value => (
                  <option value={value} key={value}>
                    {value} Elo
                  </option>
                ))}
              </select>
            </>
          )}

          
        </aside>

        <section className="board-section">
          <div className="player-row">
            <div className="avatar">♚</div>
            <div className="player-info">
              <strong>
                {mode === "ai"
                  ? `Stockfish ${rating}`
                  : mode === "online" && myColor === "w"
                    ? "Opponent"
                    : "Black"}
              </strong>
              <small>{mode === "ai" ? "Computer" : "Player 2"}</small>
            </div>
            <div className={`clock ${game.turn() === "b" ? "active" : ""}`}>
              {formatTime(blackTime)}
            </div>
          </div>

          <div className="board">
            {ranks.map(rank =>
              files.map(file => {
                const square = `${file}${rank}` as Square;
                const piece = game.get(square);
                const light =
                  ("abcdefgh".indexOf(file) + rank) % 2 === 0;

                const isLast =
                  lastMove?.from === square ||
                  lastMove?.to === square;

                const isCheck =
                  piece?.type === "k" &&
                  piece.color === game.turn() &&
                  game.isCheck();

                return (
                  <div
                    key={square}
                    className={[
                      "square",
                      light ? "light" : "dark",
                      selected === square ? "selected" : "",
                      isLast ? "last-move" : "",
                      isCheck ? "in-check" : ""
                    ].join(" ")}
                    onClick={() => handleSquare(square)}
                    onDragOver={event => event.preventDefault()}
                    onDrop={event => handleDrop(event, square)}
                  >
                    {file === files[0] && (
                      <span className="coordinate rank">{rank}</span>
                    )}

                    {rank === ranks[ranks.length - 1] && (
                      <span className="coordinate file">{file}</span>
                    )}

                    {piece && (
                      <span
                        className={`piece ${
                          piece.color === "w"
                            ? "white-piece"
                            : "black-piece"
                        }`}
                        draggable={
                        !game.isGameOver() &&
                        (mode === "local" ||
                        (mode === "online" && game.turn() === myColor) ||
                        (mode === "ai" && game.turn() === "w"))
}
                        onDragStart={event => {
                          if (piece.color !== game.turn()) {
                            event.preventDefault();
                            return;
                          }

                          event.dataTransfer.setData("square", square);
                          selectSquare(square);
                        }}
                      >
                        {PIECES[piece.color + piece.type]}
                      </span>
                    )}

                    {targets.includes(square) && (
                      <span className={
                        piece ? "capture-target" : "move-target"
                      } />
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="player-row bottom-player">
            <div className="avatar">♔</div>
            <div className="player-info">
              <strong>
                {mode === "online" && myColor === "b"
                  ? "You (Black)"
                  : "White"}
              </strong>
              <small>{mode === "ai" ? "You" : "Player 1"}</small>
            </div>
            <div className={`clock ${game.turn() === "w" ? "active" : ""}`}>
              {formatTime(whiteTime)}
            </div>
          </div>
        </section>

        <aside className="game-panel">
          <div className="panel-heading">
            <h2>Game Info</h2>
            <span className="live-dot" />
          </div>

          <div className="status-card">
            <span className="status-icon">
              {thinking ? "🤔" : "♟"}
            </span>
            <div>
              <strong>
                {thinking ? "Computer thinking..." : status()}
              </strong>
              <small>{lobby}</small>
            </div>
          </div>

          <div className="captured-section">
            <h3>Captured Pieces</h3>
            <small>White captured:</small>
            <div className="captured-pieces">
              {capturedWhite.join(" ") || "—"}
            </div>
            <small>Black captured:</small>
            <div className="captured-pieces">
              {capturedBlack.join(" ") || "—"}
            </div>
          </div>

          <div className="history-section">
            <h3>Move History</h3>
            <div className="move-list">
              {history.length === 0 ? (
                <p className="empty-history">
                  Your moves will appear here
                </p>
              ) : (
                Array.from(
                  { length: Math.ceil(history.length / 2) },
                  (_, index) => (
                    <div className="move-entry" key={index}>
                      <span>{index + 1}.</span>
                      <span>{history[index * 2]}</span>
                      <span>{history[index * 2 + 1] || ""}</span>
                    </div>
                  )
                )
              )}
            </div>
          </div>

          

          {analysis && (
            <div className="analysis-card">
              <strong>Position Analysis</strong>
              <p>
                {game.isCheck()
                  ? "The current player is in check."
                  : "The king is not in check."}
              </p>
            </div>
          )}
        </aside>
      </main>

      {showLobby && (
        <div className="modal-backdrop">
          <div className="modal">
            <button
              className="close-modal"
              onClick={() => setShowLobby(false)}
            >
              ✕
            </button>

            <div className="modal-icon">♞</div>
            <h2>Play a Friend</h2>
            <p>Create a private game or join with a room code.</p>

            <button className="create-button" onClick={createOnline}>
              Create Game
            </button>

            {roomCode && (
              <div className="room-code">
                <small>YOUR ROOM CODE</small>
                <strong>{roomCode}</strong>

                <div className="room-actions">
                  <button onClick={() => {
                    navigator.clipboard.writeText(roomCode);
                    setLobby("Room code copied!");
                  }}>
                    Copy Code
                  </button>

                  <button onClick={() => {
                    navigator.clipboard.writeText(
                      `${location.origin}?room=${roomCode}`
                    );
                    setLobby("Invite link copied!");
                  }}>
                    Share Link
                  </button>
                </div>
              </div>
            )}

            <div className="modal-divider">OR JOIN A GAME</div>

            <input
              placeholder="Enter 6-character code"
              maxLength={6}
              value={joinCode}
              onChange={event =>
                setJoinCode(event.target.value.toUpperCase())
              }
            />

            <button className="join-button" onClick={joinOnline}>
              Join Game
            </button>

            <p className="modal-status">{lobby}</p>
          </div>
        </div>
      )}

      {promotion && (
        <div className="modal-backdrop">
          <div className="promotion-modal">
            <h3>Choose your promotion</h3>
            <div className="promotion-options">
              {["q", "r", "b", "n"].map(type => (
                <button
                  key={type}
                  onClick={() =>
                    commitMove(
                      promotion.from,
                      promotion.to,
                      type
                    )
                  }
                >
                  {PIECES[
                    (game.get(promotion.from)?.color || "w") + type
                  ]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
