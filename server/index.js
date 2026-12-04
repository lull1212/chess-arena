import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server } from "socket.io";

import {
  createRoom,
  joinRoom,
  playMove,
  getRoom,
  removePlayer
} from "./rooms.js";

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:5173"
}));

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    methods: ["GET", "POST"]
  }
});

io.on("connection", (socket) => {
  console.log("Connected:", socket.id);

  socket.on("create-game", (callback) => {
    try {
      const result = createRoom(socket);
      callback({ ok: true, ...result });
    } catch (error) {
      callback({ ok: false, error: error.message });
    }
  });

  socket.on("join-game", ({ code }, callback) => {
    try {
      const result = joinRoom(socket, code);

      const room = getRoom(result.code);

      callback({
        ok: true,
        ...result
      });

      socket.to(result.code).emit("opponent-joined", {
        fen: result.fen,
        players: room.players
      });
    } catch (error) {
      callback({ ok: false, error: error.message });
    }
  });

  socket.on("make-move", ({ code, move }, callback) => {
    try {
      const result = playMove(socket, code, move);

      io.to(code).emit("game-update", result);

      callback({ ok: true, ...result });
    } catch (error) {
      callback({ ok: false, error: error.message });
    }
  });

  socket.on("request-sync", (code, callback) => {
    const room = getRoom(code);

    if (!room) {
      return callback({ ok: false, error: "Room expired" });
    }

    callback({
      ok: true,
      fen: room.chess.fen(),
      history: room.chess.history(),
      turn: room.chess.turn(),
      players: room.players
    });
  });

  socket.on("disconnect", () => {
    removePlayer(socket);
    socket.broadcast.emit("opponent-disconnected");
  });
});

app.get("/health", (_, res) => {
  res.json({ status: "ok" });
});

const PORT = process.env.PORT || 3001;

httpServer.listen(PORT, () => {
  console.log(`Chess Arena server running on port ${PORT}`);
});