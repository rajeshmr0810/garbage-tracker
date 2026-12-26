import http from "node:http";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { initSocket } from "./realtime/socket.js";
import { closePgPool } from "./db/pgPool.js";

const app = createApp();
const server = http.createServer(app);
initSocket(server);

server.listen(env.port, () => {
  console.log(`
  CleanWard Backend API v2.0.0 (PRD Version 2)
  ────────────────────────────────────────────
  HTTP API : http://localhost:${env.port}/api/v1
  Health   : http://localhost:${env.port}/api/v1/health
  OpenAPI  : http://localhost:${env.port}/api/v1/docs
  Socket.IO: ws://localhost:${env.port}
  Database : ${env.dbClient} (${env.dbClient === "json" ? env.jsonDbPath : "DATABASE_URL"})
  Demo OTP : ${env.demoOtpEnabled ? env.demoOtp : "disabled"}
  `);
});

async function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    await closePgPool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
