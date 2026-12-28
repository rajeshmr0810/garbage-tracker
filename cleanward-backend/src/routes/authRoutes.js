import crypto from "node:crypto";
import { Router } from "express";
import { store } from "../db/store.js";
import { env } from "../config/env.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { signJwt } from "../utils/jwt.js";
import { hashSecret, maskPhone, verifySecret } from "../utils/crypto.js";
import { normalizePhone, requireString } from "../utils/validate.js";
import { createOtpChallenge, dispatchResidentOtp, verifyOtpChallenge } from "../services/otpService.js";
import { deliverEmailOtp, deliverSmsOtp } from "../services/otpDelivery.js";
import { appendAudit } from "../services/auditService.js";
import { authenticate } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();

const otpLimiter = rateLimit({ windowMs: 60_000, max: 10, keyPrefix: "otp" });
const loginLimiter = rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "login" });
const resetLimiter = rateLimit({ windowMs: 60_000, max: 10, keyPrefix: "reset" });

function extractDigits(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function generateResetCode() {
  if (env.demoOtpEnabled) return env.demoOtp;
  return String(crypto.randomInt(100000, 999999));
}

function findAdminByIdentifier(state, rawIdentifier) {
  const trimmed = String(rawIdentifier || "").trim();
  const lower = trimmed.toLowerCase();
  const digits = extractDigits(trimmed);
  return state.adminAccounts.find((a) => {
    if (a.active === false) return false;
    if (a.email && a.email.toLowerCase() === lower) return true;
    if (digits.length === 10 && a.phone && extractDigits(a.phone) === digits) return true;
    return false;
  }) || null;
}

function findDriverByIdentifier(state, rawIdentifier) {
  const trimmed = String(rawIdentifier || "").trim();
  const upper = trimmed.toUpperCase();
  const digits = extractDigits(trimmed);
  return state.drivers.find((d) => {
    if (d.active === false) return false;
    if (d.code && d.code.toUpperCase() === upper) return true;
    if (digits.length === 10 && d.phone && extractDigits(d.phone) === digits) return true;
    return false;
  }) || null;
}

function issueResetChallenge(state, key) {
  if (!state.resetChallenges) state.resetChallenges = {};
  const code = generateResetCode();
  const expiresAt = Date.now() + env.otpTtlSec * 1000;
  state.resetChallenges[key] = {
    codeHash: hashSecret(code),
    attempts: 0,
    expiresAt,
    createdAt: Date.now()
  };
  return {
    code,
    expiresAt,
    expiresInSec: env.otpTtlSec,
    ...(env.demoOtpEnabled ? { devOtp: code } : {})
  };
}

function consumeResetChallenge(state, key, providedCode) {
  const record = state.resetChallenges?.[key];
  if (!record) {
    throw new AppError(400, "Invalid or expired OTP. Please request a new one.", "RESET_INVALID");
  }
  if (Date.now() > record.expiresAt) {
    delete state.resetChallenges[key];
    throw new AppError(400, "OTP has expired. Please request a new one.", "RESET_EXPIRED");
  }
  if (record.attempts >= env.otpMaxAttempts) {
    delete state.resetChallenges[key];
    throw new AppError(429, "Too many invalid OTP attempts. Please request a new OTP.", "RESET_LOCKED");
  }
  if (!verifySecret(String(providedCode || "").trim(), record.codeHash)) {
    record.attempts += 1;
    const remaining = Math.max(0, env.otpMaxAttempts - record.attempts);
    throw new AppError(401, `Invalid OTP code. ${remaining} attempt(s) remaining.`, "RESET_INVALID");
  }
  delete state.resetChallenges[key];
}

function issueVerifiedResetToken(state, scope, accountId) {
  if (!state.resetTokens) state.resetTokens = {};
  const token = crypto.randomBytes(24).toString("hex");
  const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes
  state.resetTokens[token] = { scope, accountId, expiresAt };
  return { resetToken: token, expiresAt, expiresInSec: 300 };
}

function consumeVerifiedResetToken(state, token, expectedScope) {
  const record = state.resetTokens?.[token];
  if (!record || record.scope !== expectedScope) {
    throw new AppError(401, "OTP verification required or reset session expired.", "RESET_TOKEN_INVALID");
  }
  if (Date.now() > record.expiresAt) {
    delete state.resetTokens[token];
    throw new AppError(401, "Reset session expired. Please verify OTP again.", "RESET_TOKEN_EXPIRED");
  }
  delete state.resetTokens[token];
  return record.accountId;
}

// ── Resident Phone OTP Flow ───────────────────────────────
router.post(
  "/resident/send-otp",
  otpLimiter,
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const challenge = store.mutate((state) => createOtpChallenge(state, phone));
    const delivery = await dispatchResidentOtp(phone, challenge.code);
    res.json({
      ok: true,
      message: delivery.delivered
        ? `OTP sent via ${delivery.provider.toUpperCase()} to ${maskPhone(phone)}.`
        : "OTP generated.",
      data: {
        phoneMasked: maskPhone(phone),
        expiresAt: challenge.expiresAt,
        expiresInSec: challenge.expiresInSec,
        deliveryMode: delivery.delivered ? delivery.provider : "dev",
        ...(challenge.demoHint && !delivery.delivered ? { demoHint: challenge.demoHint } : {}),
        ...(challenge.devOtp && !delivery.delivered ? { devOtp: challenge.devOtp } : {})
      }
    });
  })
);

router.post(
  "/resident/verify-otp",
  otpLimiter,
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const otp = requireString(req.body?.otp, "OTP", { min: 4, max: 8 });
    store.mutate((state) => verifyOtpChallenge(state, phone, otp));

    const token = signJwt({
      sub: `res:${phone}`,
      role: "resident",
      phone
    });

    res.json({
      ok: true,
      data: {
        token,
        user: {
          role: "resident",
          phone,
          phoneMasked: maskPhone(phone)
        }
      }
    });
  })
);

// ── Driver Code + 4-Digit PIN Login ──────────────────────
router.post(
  "/driver/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const code = requireString(req.body?.code, "Employee code", { min: 3, max: 24 }).toUpperCase();
    const pin = requireString(req.body?.pin, "PIN", { min: 4, max: 8 });

    const driver = store
      .getState()
      .drivers.find((d) => d.code.toUpperCase() === code && d.active !== false);

    if (!driver || !verifySecret(pin, driver.pinHash)) {
      throw new AppError(401, "Invalid employee code or PIN.", "INVALID_CREDENTIALS");
    }

    const token = signJwt({
      sub: driver.id,
      role: "driver",
      code: driver.code,
      name: driver.name,
      routeId: driver.routeId,
      vehicleId: driver.vehicleId
    });

    const { pinHash: _ignored, ...safeDriver } = driver;
    res.json({
      ok: true,
      data: {
        token,
        driver: safeDriver
      }
    });
  })
);

// ── Admin Login (Ward Admin & Senior Officer RBAC) ────────
router.post(
  "/admin/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const email = requireString(req.body?.email, "Email", { min: 5, max: 160 }).toLowerCase();
    const password = requireString(req.body?.password, "Password", { min: 4, max: 120 });

    const result = store.mutate((state) => {
      const account = state.adminAccounts.find(
        (a) => a.email.toLowerCase() === email && a.active !== false
      );
      if (!account || !verifySecret(password, account.passwordHash)) {
        throw new AppError(401, "Invalid email or password.", "INVALID_CREDENTIALS");
      }

      const auditEntry = appendAudit(state, {
        actor: account.email,
        role: account.role,
        category: "Auth",
        target: account.wardScope,
        detail: `Signed in as ${account.name} (${account.role === "senior_officer" ? "Senior Officer" : "Ward Admin"})`
      });

      const token = signJwt({
        sub: account.id,
        email: account.email,
        name: account.name,
        role: account.role,
        wardScope: account.wardScope
      });

      const { passwordHash: _ignored, ...safeAdmin } = account;
      return { token, admin: safeAdmin, auditEntry };
    });

    emitEvent("audit:entry", result.auditEntry, ["admin"]);

    res.json({
      ok: true,
      data: {
        token: result.token,
        admin: result.admin
      }
    });
  })
);

// ── Admin Forgot / Verify OTP / Reset Password (Email or Phone) ──
router.post(
  "/admin/forgot-password",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const identifier = requireString(req.body?.identifier, "Email or phone number", { min: 5, max: 160 });

    let challenge = null;
    let targetAccount = null;
    store.mutate((state) => {
      const account = findAdminByIdentifier(state, identifier);
      if (!account) return;
      targetAccount = account;
      challenge = issueResetChallenge(state, `admin:${account.id}`);
    });

    let delivery = { delivered: false, provider: "console", channel: "console" };
    if (targetAccount && challenge) {
      const looksLikePhone = !identifier.includes("@") && extractDigits(identifier).length === 10;
      if (looksLikePhone && targetAccount.phone) {
        delivery = await deliverSmsOtp(targetAccount.phone, challenge.code, "admin password reset");
      } else if (targetAccount.email) {
        delivery = await deliverEmailOtp(targetAccount.email, challenge.code, "admin password reset");
      }
    }

    const devOtpNote =
      !delivery.delivered && env.demoOtpEnabled && challenge?.devOtp
        ? " (Dev mode: configure SMS_PROVIDER or RESEND_API_KEY in .env for live delivery.)"
        : "";

    res.json({
      ok: true,
      message: delivery.delivered
        ? `If a matching admin account exists, a 6-digit OTP has been sent via ${delivery.provider.toUpperCase()}.`
        : `If a matching admin account exists, a 6-digit OTP has been generated.${devOtpNote}`,
      data: {
        expiresInSec: env.otpTtlSec,
        deliveryMode: delivery.delivered ? delivery.provider : env.demoOtpEnabled ? "dev" : env.smsProvider,
        ...(!delivery.delivered && env.demoOtpEnabled && challenge?.devOtp ? { devOtp: challenge.devOtp } : {})
      }
    });
  })
);

router.post(
  "/admin/verify-reset-otp",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const identifier = requireString(req.body?.identifier, "Email or phone number", { min: 5, max: 160 });
    const otp = requireString(req.body?.otp || req.body?.code, "OTP", { min: 4, max: 8 });

    const tokenData = store.mutate((state) => {
      const account = findAdminByIdentifier(state, identifier);
      if (!account) {
        throw new AppError(401, "Invalid or expired OTP. Please request a new one.", "RESET_INVALID");
      }
      consumeResetChallenge(state, `admin:${account.id}`, otp);
      return issueVerifiedResetToken(state, "admin", account.id);
    });

    res.json({
      ok: true,
      message: "OTP verified. You can now set a new password.",
      data: tokenData
    });
  })
);

router.post(
  "/admin/reset-password",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const newPassword = requireString(req.body?.newPassword, "New password", { min: 6, max: 120 });
    const resetToken = String(req.body?.resetToken || "").trim();

    const auditEntry = store.mutate((state) => {
      let account = null;
      if (resetToken) {
        const accountId = consumeVerifiedResetToken(state, resetToken, "admin");
        account = state.adminAccounts.find((a) => a.id === accountId && a.active !== false);
        if (!account) throw new AppError(404, "Admin account not found.", "NOT_FOUND");
      } else {
        const identifier = requireString(req.body?.identifier, "Email or phone number", { min: 5, max: 160 });
        const code = requireString(req.body?.code || req.body?.otp, "OTP", { min: 4, max: 8 });
        account = findAdminByIdentifier(state, identifier);
        if (!account) {
          throw new AppError(400, "Invalid or expired OTP. Please request a new one.", "RESET_INVALID");
        }
        consumeResetChallenge(state, `admin:${account.id}`, code);
      }

      account.passwordHash = hashSecret(newPassword);
      return appendAudit(state, {
        actor: account.email,
        role: account.role,
        category: "Auth",
        target: account.email,
        detail: "Password reset completed after OTP verification"
      });
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({
      ok: true,
      message: "Password updated successfully. You can now sign in with your new password."
    });
  })
);

// ── Driver Forgot / Verify OTP / Reset PIN (Phone or Employee Code) ──
router.post(
  "/driver/forgot-pin",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const identifier = requireString(req.body?.identifier, "Employee code or phone number", { min: 3, max: 40 });

    let challenge = null;
    let targetDriver = null;
    store.mutate((state) => {
      const driver = findDriverByIdentifier(state, identifier);
      if (!driver) return;
      targetDriver = driver;
      challenge = issueResetChallenge(state, `driver:${driver.id}`);
    });

    let delivery = { delivered: false, provider: "console", channel: "console" };
    if (targetDriver && challenge && targetDriver.phone) {
      delivery = await deliverSmsOtp(targetDriver.phone, challenge.code, "driver PIN reset");
    }

    const devOtpNote =
      !delivery.delivered && env.demoOtpEnabled && challenge?.devOtp
        ? " (Dev mode: configure SMS_PROVIDER in .env for live SMS delivery.)"
        : "";

    res.json({
      ok: true,
      message: delivery.delivered
        ? `If a matching driver account exists, a 6-digit OTP has been sent via ${delivery.provider.toUpperCase()}.`
        : `If a matching driver account exists, a 6-digit OTP has been generated.${devOtpNote}`,
      data: {
        expiresInSec: env.otpTtlSec,
        deliveryMode: delivery.delivered ? delivery.provider : env.demoOtpEnabled ? "dev" : env.smsProvider,
        ...(!delivery.delivered && env.demoOtpEnabled && challenge?.devOtp ? { devOtp: challenge.devOtp } : {})
      }
    });
  })
);

router.post(
  "/driver/verify-reset-otp",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const identifier = requireString(req.body?.identifier, "Employee code or phone number", { min: 3, max: 40 });
    const otp = requireString(req.body?.otp || req.body?.code, "OTP", { min: 4, max: 8 });

    const tokenData = store.mutate((state) => {
      const driver = findDriverByIdentifier(state, identifier);
      if (!driver) {
        throw new AppError(401, "Invalid or expired OTP. Please request a new one.", "RESET_INVALID");
      }
      consumeResetChallenge(state, `driver:${driver.id}`, otp);
      return issueVerifiedResetToken(state, "driver", driver.id);
    });

    res.json({
      ok: true,
      message: "OTP verified. You can now set a new PIN.",
      data: tokenData
    });
  })
);

router.post(
  "/driver/reset-pin",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const newPin = requireString(req.body?.newPin, "New PIN", { min: 4, max: 8 });
    const resetToken = String(req.body?.resetToken || "").trim();

    const auditEntry = store.mutate((state) => {
      let driver = null;
      if (resetToken) {
        const driverId = consumeVerifiedResetToken(state, resetToken, "driver");
        driver = state.drivers.find((d) => d.id === driverId && d.active !== false);
        if (!driver) throw new AppError(404, "Driver account not found.", "NOT_FOUND");
      } else {
        const identifier = requireString(req.body?.identifier, "Employee code or phone number", { min: 3, max: 40 });
        const code = requireString(req.body?.code || req.body?.otp, "OTP", { min: 4, max: 8 });
        driver = findDriverByIdentifier(state, identifier);
        if (!driver) {
          throw new AppError(400, "Invalid or expired OTP. Please request a new one.", "RESET_INVALID");
        }
        consumeResetChallenge(state, `driver:${driver.id}`, code);
      }

      driver.pinHash = hashSecret(newPin);
      return appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Auth",
        target: driver.code,
        detail: "Driver PIN reset completed after OTP verification"
      });
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({
      ok: true,
      message: "PIN updated successfully. You can now sign in with your new PIN."
    });
  })
);

// ── Self-Service Profile & Password / PIN Change ──────────
router.patch(
  "/admin/profile",
  authenticate,
  asyncHandler(async (req, res) => {
    if (!["ward_admin", "senior_officer"].includes(req.user.role)) {
      throw new AppError(403, "Admin role required.", "FORBIDDEN");
    }

    const result = store.mutate((state) => {
      const account = state.adminAccounts.find((a) => a.id === req.user.sub && a.active !== false);
      if (!account) throw new AppError(404, "Admin account not found.", "NOT_FOUND");

      if (req.body?.name != null) {
        account.name = requireString(req.body.name, "Name", { min: 2, max: 120 });
      }
      if (req.body?.phone !== undefined) {
        const raw = String(req.body.phone || "").trim();
        account.phone = raw ? normalizePhone(raw) : null;
      }
      if (req.body?.email != null) {
        const nextEmail = requireString(req.body.email, "Email", { min: 5, max: 160 }).toLowerCase();
        if (state.adminAccounts.some((a) => a.id !== account.id && a.email.toLowerCase() === nextEmail)) {
          throw new AppError(409, "That email is already used by another admin.", "CONFLICT");
        }
        account.email = nextEmail;
      }
      if (req.body?.newPassword) {
        const curPw = requireString(req.body?.currentPassword, "Current password", { min: 1, max: 120 });
        if (!verifySecret(curPw, account.passwordHash)) {
          throw new AppError(401, "Current password is incorrect.", "INVALID_CREDENTIALS");
        }
        const newPw = requireString(req.body.newPassword, "New password", { min: 6, max: 120 });
        account.passwordHash = hashSecret(newPw);
      }

      const auditEntry = appendAudit(state, {
        actor: account.email,
        role: account.role,
        category: "Auth",
        target: account.email,
        detail: req.body?.newPassword ? "Updated profile & changed password" : "Updated profile details"
      });
      const { passwordHash: _ignored, ...safeAdmin } = account;
      return { admin: safeAdmin, auditEntry };
    });

    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    res.json({ ok: true, data: result.admin, message: "Profile updated successfully." });
  })
);

router.patch(
  "/driver/profile",
  authenticate,
  asyncHandler(async (req, res) => {
    if (req.user.role !== "driver") {
      throw new AppError(403, "Driver role required.", "FORBIDDEN");
    }

    const result = store.mutate((state) => {
      const driver = state.drivers.find((d) => d.id === req.user.sub && d.active !== false);
      if (!driver) throw new AppError(404, "Driver account not found.", "NOT_FOUND");

      if (req.body?.name != null) {
        driver.name = requireString(req.body.name, "Name", { min: 2, max: 100 });
      }
      if (req.body?.phone != null) {
        driver.phone = normalizePhone(req.body.phone);
      }
      if (req.body?.newPin) {
        const curPin = requireString(req.body?.currentPin, "Current PIN", { min: 4, max: 8 });
        if (!verifySecret(curPin, driver.pinHash)) {
          throw new AppError(401, "Current PIN is incorrect.", "INVALID_CREDENTIALS");
        }
        const newPin = requireString(req.body.newPin, "New PIN", { min: 4, max: 8 });
        driver.pinHash = hashSecret(newPin);
      }

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Auth",
        target: driver.code,
        detail: req.body?.newPin ? "Updated profile & changed PIN" : "Updated driver profile details"
      });
      const { pinHash: _ignored, ...safeDriver } = driver;
      return { driver: safeDriver, auditEntry };
    });

    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    res.json({ ok: true, data: result.driver, message: "Driver profile updated." });
  })
);

// ── Current Authenticated Session ─────────────────────────
router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    res.json({ ok: true, data: { user: req.user } });
  })
);

router.post("/logout", (_req, res) => {
  res.json({ ok: true, message: "Signed out. Remove token on client." });
});

export default router;
