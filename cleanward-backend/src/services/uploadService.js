import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

const ALLOWED_MIME = new Map([
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"]
]);

/**
 * Accepts an optional base64 data URL (e.g. from frontend FileReader/canvas compression),
 * validates MIME & byte size, writes safely under UPLOAD_DIR, and returns a relative URL.
 * Ready to swap with Cloudinary / AWS S3 when STORAGE_PROVIDER != "local".
 */
export function saveDataUrlImage(dataUrl, prefix = "photo") {
  if (!dataUrl) return null;
  if (typeof dataUrl !== "string") {
    throw new AppError(400, "Invalid photo payload.", "INVALID_PHOTO");
  }
  if (/^https?:\/\//i.test(dataUrl) || dataUrl.startsWith("/uploads/")) {
    return dataUrl;
  }

  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    throw new AppError(400, "Photo must be a valid base64 image data URL.", "INVALID_PHOTO");
  }

  const [, mime, base64Body] = match;
  const ext = ALLOWED_MIME.get(mime.toLowerCase());
  if (!ext) {
    throw new AppError(400, "Unsupported image type. Allowed: JPEG, PNG, WebP.", "UNSUPPORTED_MEDIA_TYPE");
  }

  const buffer = Buffer.from(base64Body, "base64");
  if (buffer.length > env.maxUploadBytes) {
    throw new AppError(
      413,
      `Photo exceeds maximum allowed size (${Math.round(env.maxUploadBytes / 1024 / 1024)} MB).`,
      "PAYLOAD_TOO_LARGE"
    );
  }

  fs.mkdirSync(env.uploadDir, { recursive: true });
  const filename = `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
  const fullPath = path.join(env.uploadDir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}
