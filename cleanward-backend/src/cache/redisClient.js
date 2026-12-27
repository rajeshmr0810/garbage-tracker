import { env } from "../config/env.js";

let client = null;
let connected = false;
let lastError = null;
let stats = { hits: 0, misses: 0, writes: 0, invalidations: 0 };

/**
 * Optional Redis cache layer.
 * When REDIS_ENABLED=true (or REDIS_URL is set), connects using node-redis.
 * Fails fast and falls back safely if Redis is unreachable so the API never breaks.
 */
export async function connectRedis() {
  if (!env.redisEnabled || process.env.NODE_ENV === "test") {
    return { enabled: false, connected: false };
  }
  if (connected && client) {
    return { enabled: true, connected: true };
  }

  try {
    const { createClient } = await import("redis");
    const c = createClient({
      url: env.redisUrl,
      socket: {
        connectTimeout: 2500,
        reconnectStrategy: (retries) => {
          if (retries >= 2) return false;
          return 500;
        }
      }
    });

    c.on("error", (err) => {
      lastError = err.message;
      connected = false;
    });
    c.on("ready", () => {
      connected = true;
      lastError = null;
    });
    c.on("end", () => {
      connected = false;
    });

    await c.connect();
    client = c;
    connected = true;
    lastError = null;
    console.log(`[Redis] Connected to ${env.redisUrl}`);
    return { enabled: true, connected: true };
  } catch (err) {
    connected = false;
    lastError = err.message;
    console.warn("[Redis] Unavailable, running without Redis cache:", err.message);
    return { enabled: true, connected: false, error: err.message };
  }
}

export async function getCacheJson(key) {
  if (!connected || !client) return null;
  try {
    const raw = await client.get(key);
    if (raw == null) {
      stats.misses += 1;
      return null;
    }
    stats.hits += 1;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function setCacheJson(key, value, ttlSec = env.cacheTtlSec) {
  if (!connected || !client) return false;
  try {
    await client.set(key, JSON.stringify(value), { EX: Math.max(1, ttlSec) });
    stats.writes += 1;
    return true;
  } catch {
    return false;
  }
}

export async function delCachePrefix(prefix) {
  if (!connected || !client) return 0;
  try {
    const keys = [];
    for await (const key of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
      keys.push(key);
    }
    if (!keys.length) return 0;
    await client.del(keys);
    stats.invalidations += keys.length;
    return keys.length;
  } catch {
    return 0;
  }
}

export function getRedisStatus() {
  return {
    enabled: env.redisEnabled,
    connected,
    url: env.redisUrl,
    ttlSec: env.cacheTtlSec,
    lastError,
    stats
  };
}

export async function closeRedis() {
  if (client) {
    try {
      await client.quit();
    } catch {
      // ignore close errors
    }
    client = null;
    connected = false;
  }
}
