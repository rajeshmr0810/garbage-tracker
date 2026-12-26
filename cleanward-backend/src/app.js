import fs from "node:fs";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { store } from "./db/store.js";
import { errorHandler, notFoundHandler } from "./utils/errors.js";
import publicRoutes from "./routes/publicRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import residentRoutes from "./routes/residentRoutes.js";
import driverRoutes from "./routes/driverRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";

export function createApp() {
  store.init();
  fs.mkdirSync(env.uploadDir, { recursive: true });

  const app = express();
  app.set("trust proxy", 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" }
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
        console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`);
      });
      next();
    });
  }

  // Static photo uploads
  app.use("/uploads", express.static(env.uploadDir));

  // Root banner
  app.get("/", (_req, res) => {
    res.json({
      ok: true,
      name: "CleanWard Backend API",
      version: "2.0.0",
      docs: "/api/v1/docs",
      health: "/api/v1/health"
    });
  });

  // API v1 routers
  app.use("/api/v1", publicRoutes);
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/resident", residentRoutes);
  app.use("/api/v1/driver", driverRoutes);
  app.use("/api/v1/admin", adminRoutes);

  // 404 & central error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
