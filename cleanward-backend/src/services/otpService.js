import crypto from "node:crypto";
import { env } from "../config/env.js";
import { hashSecret, verifySecret } from "../utils/crypto.js";
import { AppError } from "../utils/errors.js";

function generateOtpCode() {
  if (env.demoOtpEnabled) return env.demoOtp;
  return String(crypto.randomInt(100000, 999999));
}

export function createOtpChallenge(state, phone) {
  const code = generateOtpCode();
  const expiresAt = Date.now() + env.otpTtlSec * 1000;
  if (!state.otpChallenges) state.otpChallenges = {};

  state.otpChallenges[phone] = {
    otpHash: hashSecret(code),
    attempts: 0,
    expiresAt,
    createdAt: Date.now()
  };

  // Pluggable SMS provider hook (Firebase Auth / MSG91 / Twilio)
  if (env.smsProvider === "console") {
    console.log(`[OTP:${env.smsProvider}] Phone=****${phone.slice(-4)} Code=${env.demoOtpEnabled ? code : "******"} (expires in ${env.otpTtlSec}s)`);
  }

  return {
    phone,
    expiresAt,
    expiresInSec: env.otpTtlSec,
    ...(env.demoOtpEnabled ? { demoHint: "Use configured demo OTP for development testing." } : {})
  };
}

export function verifyOtpChallenge(state, phone, code) {
  const record = state.otpChallenges?.[phone];
  const provided = String(code || "").trim();

  if (!record) {
    throw new AppError(400, "No active OTP request found. Please request a new OTP.", "OTP_NOT_FOUND");
  }
  if (Date.now() > record.expiresAt) {
    delete state.otpChallenges[phone];
    throw new AppError(400, "OTP has expired. Please request a new code.", "OTP_EXPIRED");
  }
  if (record.attempts >= env.otpMaxAttempts) {
    delete state.otpChallenges[phone];
    throw new AppError(429, "Too many invalid OTP attempts. Request a new code.", "OTP_LOCKED");
  }

  const valid = verifySecret(provided, record.otpHash);
  if (!valid) {
    record.attempts += 1;
    const remaining = Math.max(0, env.otpMaxAttempts - record.attempts);
    throw new AppError(401, `Invalid OTP code. ${remaining} attempt(s) remaining.`, "INVALID_OTP");
  }

  delete state.otpChallenges[phone];
  return true;
}
