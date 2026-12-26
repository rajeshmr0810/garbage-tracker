import { Server } from "socket.io";
import { env } from "../config/env.js";
import { verifyJwt } from "../utils/jwt.js";

let ioInstance = null;

export function initSocket(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: env.corsOrigins,
      methods: ["GET", "POST", "PATCH", "DELETE"],
      credentials: true
    }
  });

  ioInstance.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (token) {
      const payload = verifyJwt(token);
      if (payload) socket.data.user = payload;
    }
    next();
  });

  ioInstance.on("connection", (socket) => {
    const user = socket.data.user;
    if (user?.role === "ward_admin" || user?.role === "senior_officer") {
      socket.join("admin");
    }
    if (user?.role === "driver" && user.sub) {
      socket.join(`driver:${user.sub}`);
    }

    socket.on("subscribe:ward", (ward) => {
      if (typeof ward === "string" && ward.trim()) {
        socket.join(`ward:${ward.trim()}`);
      }
    });

    socket.on("subscribe:route", (routeId) => {
      if (typeof routeId === "string" && routeId.trim()) {
        socket.join(`route:${routeId.trim()}`);
      }
    });

    socket.on("unsubscribe:ward", (ward) => {
      if (typeof ward === "string" && ward.trim()) {
        socket.leave(`ward:${ward.trim()}`);
      }
    });

    socket.on("unsubscribe:route", (routeId) => {
      if (typeof routeId === "string" && routeId.trim()) {
        socket.leave(`route:${routeId.trim()}`);
      }
    });
  });

  return ioInstance;
}

export function getIO() {
  return ioInstance;
}

export function emitEvent(eventName, payload, rooms = []) {
  if (!ioInstance) return;
  if (!rooms || rooms.length === 0) {
    ioInstance.emit(eventName, payload);
    return;
  }
  let emitter = ioInstance;
  for (const room of rooms) {
    emitter = emitter.to(room);
  }
  emitter.emit(eventName, payload);
}
