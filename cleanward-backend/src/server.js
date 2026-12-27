import http from "node:http";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { initSocket } from "./realtime/socket.js";
import { startLiveTracker, stopLiveTracker } from "./realtime/liveTracker.js";
import { closePgPool } from "./db/pgPool.js";
import { store } from "./db/store.js";
import { closeRedis, connectRedis, getRedisStatus } from "./cache/redisClient.js";

await store.connectPostgres();
await connectRedis();
const app = createApp();
const server = http.createServer(app);
initSocket(server);
startLiveTracker();

server.listen(env.port, () => {
  const dbStatus = store.getStatus();
  const redisStatus = getRedisStatus();
  console.log(`
  CleanWard Live Server v2.0.0 (PRD Version 2)
  ────────────────────────────────────────────
  App / UI : http://localhost:${env.port}
  HTTP API : http://localhost:${env.port}/api/v1
  Health   : http://localhost:${env.port}/api/v1/health
  Live     : http://localhost:${env.port}/api/v1/live/status
  DB Status: http://localhost:${env.port}/api/v1/db/status
  Cache    : http://localhost:${env.port}/api/v1/cache/status
  OpenAPI  : http://localhost:${env.port}/api/v1/docs
  Socket.IO: ws://localhost:${env.port} (every ${env.pingIntervalSec}s)
  Database : ${dbStatus.activeBackend} (configured: ${dbStatus.client})
  Redis    : ${redisStatus.connected ? "connected" : redisStatus.enabled ? "unavailable (bypassed)" : "disabled"}
  Demo OTP : ${env.demoOtpEnabled ? env.demoOtp : "disabled"}
  `);
});

async function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  stopLiveTracker();
  server.close(async () => {
    await closeRedis();
    await closePgPool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
