
import { io } from "socket.io-client";

const SERVER_URL =
  import.meta.env.VITE_SOCKET_URL ||
  "http://localhost:3001";

export const socket = io(SERVER_URL, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 10000,
  transports: ["websocket", "polling"]
});

socket.on("connect", () => {
  console.log("Chess Arena connected:", socket.id);
});

socket.on("disconnect", (reason) => {
  console.log("Disconnected:", reason);
});

socket.on("connect_error", (error) => {
  console.error("Connection error:", error.message);
});