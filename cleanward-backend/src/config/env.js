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

  redisEnabled: process.env.REDIS_ENABLED === "true" || Boolean(process.env.REDIS_URL),
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  cacheTtlSec: Number(process.env.CACHE_TTL_SEC || 20),

  smsProvider: (process.env.SMS_PROVIDER || "console").toLowerCase(),
  defaultCountryCode: process.env.DEFAULT_COUNTRY_CODE || "+91",
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID || "",
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || "",
  twilioFromNumber: process.env.TWILIO_FROM_NUMBER || "",
  fast2SmsApiKey: process.env.FAST2SMS_API_KEY || "",
  fast2SmsRoute: (process.env.FAST2SMS_ROUTE || "otp").toLowerCase(),
  msg91AuthKey: process.env.MSG91_API_KEY || process.env.MSG91_AUTH_KEY || "",
  msg91TemplateId: process.env.MSG91_TEMPLATE_ID || "",
  resendApiKey: process.env.RESEND_API_KEY || "",
  emailFrom: process.env.EMAIL_FROM || "CleanWard <onboarding@resend.dev>",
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
