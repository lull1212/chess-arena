import { Chess } from "chess.js";
import { randomInt } from "node:crypto";

const rooms = new Map();

function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  let code;

  do {
    code = Array.from(
      { length: 6 },
      () => chars[randomInt(chars.length)]
    ).join("");
  } while (rooms.has(code));

  return code;
}

export function createRoom(socket) {
  const code = makeCode();

  const room = {
    code,
    chess: new Chess(),
    players: { w: socket.id, b: null },
    created: Date.now(),
    lastActivity: Date.now()
  };

  rooms.set(code, room);
  socket.join(code);

  return {
    code,
    color: "w",
    fen: room.chess.fen()
  };
}

export function joinRoom(socket, code) {
  const room = rooms.get(code.toUpperCase());

  if (!room) {
    throw new Error("Invalid or expired room code");
  }

  if (room.players.b || room.players.w === socket.id) {
    throw new Error("This room is already occupied");
  }

  room.players.b = socket.id;
  room.lastActivity = Date.now();

  socket.join(room.code);

  return {
    code: room.code,
    color: "b",
    fen: room.chess.fen()
  };
}

export function playMove(socket, code, move) {
  const room = rooms.get(code);

  if (!room) throw new Error("Room no longer exists");

  const color =
    room.players.w === socket.id ? "w" :
    room.players.b === socket.id ? "b" : null;

  if (!color) throw new Error("You are not in this room");

  if (room.chess.turn() !== color) {
    throw new Error("It is not your turn");
  }

  if (room.chess.isGameOver()) {
    throw new Error("Game is already over");
  }

  const result = room.chess.move(move);

  if (!result) throw new Error("Illegal move");

  room.lastActivity = Date.now();

  return {
    fen: room.chess.fen(),
    san: result.san,
    move: result,
    status: room.chess.isGameOver()
      ? "finished"
      : room.chess.isCheck()
        ? "check"
        : "playing"
  };
}

export function getRoom(code) {
  return rooms.get(code);
}

export function removePlayer(socket) {
  for (const [code, room] of rooms) {
    if (room.players.w === socket.id) room.players.w = null;
    if (room.players.b === socket.id) room.players.b = null;

    if (!room.players.w && !room.players.b) {
      rooms.delete(code);
    }
  }
}

// Remove inactive rooms after 30 minutes.
setInterval(() => {
  for (const [code, room] of rooms) {
    if (Date.now() - room.lastActivity > 30 * 60 * 1000) {
      rooms.delete(code);
    }
  }
}, 60_000);