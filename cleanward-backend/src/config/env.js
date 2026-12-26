import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "../..");

function parseOrigins(raw) {
  if (!raw || raw.trim() === "*") return "*";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT || 4000),
  corsOrigins: parseOrigins(process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173"),

  jwtSecret: process.env.JWT_SECRET || "cleanward-dev-secret-change-in-production",
  jwtExpiresInSec: Number(process.env.JWT_EXPIRES_IN_SEC || 86400),

  dbClient: (process.env.DB_CLIENT || "json").toLowerCase(),
  databaseUrl: process.env.DATABASE_URL || "",
  jsonDbPath: path.resolve(ROOT_DIR, process.env.JSON_DB_PATH || "data/cleanward-db.json"),

  smsProvider: (process.env.SMS_PROVIDER || "console").toLowerCase(),
  demoOtpEnabled:
    process.env.DEMO_OTP_ENABLED != null
      ? process.env.DEMO_OTP_ENABLED === "true"
      : (process.env.NODE_ENV || "development") !== "production",
  demoOtp: process.env.DEMO_OTP || "482910",
  otpTtlSec: Number(process.env.OTP_TTL_SEC || 300),
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS || 5),

  pingIntervalSec: Number(process.env.PING_INTERVAL_SEC || 30),
  staleThresholdSec: Number(process.env.STALE_THRESHOLD_SEC || 120),
  slaHours: Number(process.env.SLA_HOURS || 48),
  minGeofenceMeters: Number(process.env.MIN_GEOFENCE_METERS || 40),
  maxGeofenceMeters: Number(process.env.MAX_GEOFENCE_METERS || 300),

  storageProvider: (process.env.STORAGE_PROVIDER || "local").toLowerCase(),
  uploadDir: path.resolve(ROOT_DIR, process.env.UPLOAD_DIR || "uploads"),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 5) * 1024 * 1024,

  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || "",
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || "",
  vapidSubject: process.env.VAPID_SUBJECT || "mailto:admin@ward14.gov.in"
};
