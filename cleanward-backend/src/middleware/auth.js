import { verifyJwt } from "../utils/jwt.js";
import { AppError } from "../utils/errors.js";
import { store } from "../db/store.js";

function extractBearer(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return null;
}

export function optionalAuth(req, _res, next) {
  const token = extractBearer(req);
  if (token) {
    const payload = verifyJwt(token);
    if (payload) req.user = payload;
  }
  next();
}

export function authenticate(req, _res, next) {
  const token = extractBearer(req);
  if (!token) {
    return next(new AppError(401, "Authentication token required.", "UNAUTHORIZED"));
  }
  const payload = verifyJwt(token);
  if (!payload) {
    return next(new AppError(401, "Invalid or expired token.", "INVALID_TOKEN"));
  }
  req.user = payload;
  next();
}

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, "Authentication required.", "UNAUTHORIZED"));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          `Access denied. Required role: ${allowedRoles.join(" or ")}.`,
          "FORBIDDEN"
        )
      );
    }
    next();
  };
}

function requireActiveAccount(req, _res, next) {
  const state = store.getState();
  const role = req.user?.role;
  if (role === "ward_admin" || role === "senior_officer") {
    const acct = state.adminAccounts.find((a) => a.id === req.user.sub && a.active !== false);
    if (!acct) {
      return next(new AppError(401, "Admin account no longer active. Please sign in again.", "INVALID_TOKEN"));
    }
    req.user.role = acct.role;
    req.user.wardScope = acct.wardScope;
  } else if (role === "driver") {
    const drv = state.drivers.find((d) => d.id === req.user.sub && d.active !== false);
    if (!drv) {
      return next(new AppError(401, "Driver account no longer active. Please sign in again.", "INVALID_TOKEN"));
    }
  }
  next();
}

export const requireAdmin = [authenticate, requireRole("ward_admin", "senior_officer"), requireActiveAccount];
export const requireSeniorOfficer = [authenticate, requireRole("senior_officer"), requireActiveAccount];
export const requireDriver = [authenticate, requireRole("driver"), requireActiveAccount];
export const requireResident = [authenticate, requireRole("resident")];
