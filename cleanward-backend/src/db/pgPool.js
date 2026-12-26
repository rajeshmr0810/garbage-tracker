import { env } from "../config/env.js";

let poolInstance = null;

/**
 * Optional PostgreSQL pool adapter.
 * Activated when DB_CLIENT=postgres and `pg` is installed.
 */
export async function getPgPool() {
  if (env.dbClient !== "postgres") return null;
  if (poolInstance) return poolInstance;
  if (!env.databaseUrl) {
    throw new Error("DB_CLIENT=postgres requires DATABASE_URL to be set.");
  }
  const { default: pg } = await import("pg");
  poolInstance = new pg.Pool({
    connectionString: env.databaseUrl,
    max: 10,
    idleTimeoutMillis: 30000
  });
  return poolInstance;
}

export async function closePgPool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
