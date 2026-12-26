import crypto from "node:crypto";

const SCRYPT_KEYLEN = 64;

/**
 * Hash a password or PIN with a per-secret random salt using Node's built-in scrypt.
 * Format: scrypt$<saltHex>$<hashHex>
 */
export function hashSecret(plain) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(plain), salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifySecret(plain, stored) {
  if (!stored || typeof stored !== "string") return false;
  if (!stored.startsWith("scrypt$")) return false;
  const parts = stored.split("$");
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(String(plain), salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function nextCodeId(items, prefix, fallbackStart) {
  const maxNum = (items || []).reduce((max, item) => {
    const match = String(item.id || "").match(/(\d+)$/);
    const n = match ? Number(match[1]) : 0;
    return n > max ? n : max;
  }, fallbackStart - 1);
  return `${prefix}-${maxNum + 1}`;
}

export function makeUniqueId(prefix) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function daysAgoISO(n) {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
}

export function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 4 ? `****${digits.slice(-4)}` : "****";
}
