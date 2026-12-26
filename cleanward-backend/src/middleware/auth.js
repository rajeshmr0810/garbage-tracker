import { verifyJwt } from "../utils/jwt.js";
import { AppError } from "../utils/errors.js";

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

export const requireAdmin = [authenticate, requireRole("ward_admin", "senior_officer")];
export const requireSeniorOfficer = [authenticate, requireRole("senior_officer")];
export const requireDriver = [authenticate, requireRole("driver")];
export const requireResident = [authenticate, requireRole("resident")];
