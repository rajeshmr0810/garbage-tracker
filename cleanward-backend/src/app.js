import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env, ROOT_DIR } from "./config/env.js";
import { store } from "./db/store.js";
import { errorHandler, notFoundHandler } from "./utils/errors.js";
import publicRoutes from "./routes/publicRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import residentRoutes from "./routes/residentRoutes.js";
import driverRoutes from "./routes/driverRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";

export function createApp() {
  store.init();
  fs.mkdirSync(env.uploadDir, { recursive: true });

  const app = express();
  app.set("trust proxy", 1);

  // Security headers (relaxed CSP so built React app & base64 photo previews render cleanly)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false
    })
  );

  // CORS
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true
    })
  );

  // Body parsing (supports compressed base64 photo previews)
  app.use(express.json({ limit: "8mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));

  // Lightweight request log (disabled in tests unless requested)
  if (process.env.NODE_ENV !== "test") {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        if (req.originalUrl === "/api/v1/driver/trip/location" && res.statusCode < 400) return;
        console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
      });
      next();
    });
  }

  // Static photo uploads
  app.use("/uploads", express.static(env.uploadDir));

  const frontendDistDir = path.resolve(
    ROOT_DIR,
    process.env.FRONTEND_DIST_DIR || "../cleanward-frontend/dist"
  );
  const serveFrontend =
    process.env.SERVE_FRONTEND !== "false" && fs.existsSync(path.join(frontendDistDir, "index.html"));

  // Root banner (only when not serving the built React frontend)
  if (!serveFrontend) {
    app.get("/", (_req, res) => {
      res.json({
        ok: true,
        name: "CleanWard Live Server",
        version: "2.0.0",
        docs: "/api/v1/docs",
        health: "/api/v1/health",
        liveStatus: "/api/v1/live/status"
      });
    });
  }

  // API v1 routers
  app.use("/api/v1", publicRoutes);
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/resident", residentRoutes);
  app.use("/api/v1/driver", driverRoutes);
  app.use("/api/v1/admin", adminRoutes);
  app.use("/api/v1/ai", aiRoutes);

  // Serve built React SPA on the same live server (production / single-command mode)
  if (serveFrontend) {
    app.use(express.static(frontendDistDir));
    app.get(/^\/(?!api|uploads|socket\.io).*/, (_req, res) => {
      res.sendFile(path.join(frontendDistDir, "index.html"));
    });
  }

  // 404 & central error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
