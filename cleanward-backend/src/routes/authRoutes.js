import { Router } from "express";
import { store } from "../db/store.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { signJwt } from "../utils/jwt.js";
import { maskPhone, verifySecret } from "../utils/crypto.js";
import { normalizePhone, requireString } from "../utils/validate.js";
import { createOtpChallenge, verifyOtpChallenge } from "../services/otpService.js";
import { appendAudit } from "../services/auditService.js";
import { authenticate } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();

const otpLimiter = rateLimit({ windowMs: 60_000, max: 10, keyPrefix: "otp" });
const loginLimiter = rateLimit({ windowMs: 60_000, max: 20, keyPrefix: "login" });

// ── Resident Phone OTP Flow ───────────────────────────────
router.post(
  "/resident/send-otp",
  otpLimiter,
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const challenge = store.mutate((state) => createOtpChallenge(state, phone));
    res.json({
      ok: true,
      message: "OTP sent successfully.",
      data: {
        phoneMasked: maskPhone(phone),
        expiresAt: challenge.expiresAt,
        expiresInSec: challenge.expiresInSec,
        ...(challenge.demoHint ? { demoHint: challenge.demoHint } : {})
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
