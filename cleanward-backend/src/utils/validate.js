import { AppError } from "./errors.js";
import { env } from "../config/env.js";

export function normalizePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) {
    throw new AppError(400, "Enter a valid mobile number (10–15 digits).", "INVALID_PHONE");
  }
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function requireString(value, fieldName, { min = 1, max = 500 } = {}) {
  const str = String(value ?? "").trim();
  if (str.length < min || str.length > max) {
    throw new AppError(400, `${fieldName} must be between ${min} and ${max} characters.`, "VALIDATION_ERROR");
  }
  return str;
}

export function optionalString(value, max = 1000) {
  if (value == null) return "";
  return String(value).trim().slice(0, max);
}

export function requireEnum(value, allowed, fieldName) {
  if (!allowed.includes(value)) {
    throw new AppError(
      400,
      `${fieldName} must be one of: ${allowed.join(", ")}.`,
      "VALIDATION_ERROR"
    );
  }
  return value;
}

export function clampGeofenceRadius(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new AppError(400, "Geofence radius must be a valid number in meters.", "VALIDATION_ERROR");
  }
  return Math.max(env.minGeofenceMeters, Math.min(env.maxGeofenceMeters, Math.round(num)));
}

export function validateLatLng(lat, lng) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || nLat < -90 || nLat > 90) {
    throw new AppError(400, "Invalid latitude value (-90 to 90).", "INVALID_COORDS");
  }
  if (!Number.isFinite(nLng) || nLng < -180 || nLng > 180) {
    throw new AppError(400, "Invalid longitude value (-180 to 180).", "INVALID_COORDS");
  }
  return { lat: nLat, lng: nLng };
}

export function validateTimeHHMM(value) {
  const str = String(value || "").trim();
  if (!/^\d{2}:\d{2}$/.test(str)) {
    throw new AppError(400, "Time must be in 24-hour HH:MM format (e.g. 07:45).", "VALIDATION_ERROR");
  }
  const [h, m] = str.split(":").map(Number);
  if (h > 23 || m > 59) {
    throw new AppError(400, "Time must be between 00:00 and 23:59.", "VALIDATION_ERROR");
  }
  return str;
}

export function validateIntRange(value, min, max, fieldName) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new AppError(400, `${fieldName} must be an integer between ${min} and ${max}.`, "VALIDATION_ERROR");
  }
  return n;
}
