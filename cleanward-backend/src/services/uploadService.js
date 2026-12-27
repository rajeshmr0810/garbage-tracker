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
    if (dataUrl.length > 500 || dataUrl.includes("..")) {
      throw new AppError(400, "Invalid photo URL.", "INVALID_PHOTO");
    }
    return dataUrl;
  }

  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new AppError(400, "Photo must be a valid base64 image data URL.", "INVALID_PHOTO");
  }

  const [, mime, rawBase64] = match;
  const ext = ALLOWED_MIME.get(mime.toLowerCase());
  if (!ext) {
    throw new AppError(400, "Unsupported image type. Allowed: JPEG, PNG, WebP.", "UNSUPPORTED_MEDIA_TYPE");
  }

  const buffer = Buffer.from(rawBase64.replace(/\s+/g, ""), "base64");
  if (!buffer.length) {
    throw new AppError(400, "Empty image payload.", "INVALID_PHOTO");
  }
  // Verify real image magic bytes (prevents spoofed MIME uploads)
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";
  if ((ext === "jpg" && !isJpeg) || (ext === "png" && !isPng) || (ext === "webp" && !isWebp)) {
    throw new AppError(400, "Image contents do not match declared file type.", "INVALID_PHOTO");
  }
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
