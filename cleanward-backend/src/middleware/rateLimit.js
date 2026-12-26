import { AppError } from "../utils/errors.js";

/**
 * Simple in-memory sliding-window rate limiter per IP + route key.
 * For horizontal scaling across multiple API instances, swap with Redis.
 */
export function rateLimit({ windowMs = 60_000, max = 30, keyPrefix = "rl" } = {}) {
  const hits = new Map();

  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, Math.max(windowMs, 30_000));
  if (timer.unref) timer.unref();

  return (req, _res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= max) {
      return next(
        new AppError(429, "Too many requests. Please slow down and try again shortly.", "RATE_LIMITED")
      );
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
