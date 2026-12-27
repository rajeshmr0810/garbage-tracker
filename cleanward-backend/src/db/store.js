import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { buildSeedDatabase } from "./seedData.js";
import { getPgPool } from "./pgPool.js";

/**
 * Atomic file-backed JSON datastore (zero external setup required)
 * with optional PostgreSQL persistence when DB_CLIENT=postgres.
 *
 * When DB_CLIENT=postgres:
 *  - On startup, server.js calls `await store.connectPostgres()` which loads the
 *    snapshot from PostgreSQL (`app_state` table, creating it if needed).
 *  - Every `mutate()` / `reset()` updates the in-memory cache synchronously and
 *    persists the snapshot to PostgreSQL asynchronously (and safely serialized).
 */
class JsonStore {
  constructor(filePath = env.jsonDbPath) {
    this.filePath = filePath;
    this.data = null;
    this.pgConnected = false;
    this.pgError = null;
    this.pgWriteChain = Promise.resolve();
  }

  init() {
    if (this.data) return this.data;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, "utf8");
        this.data = JSON.parse(raw);
        return this.data;
      } catch (err) {
        console.warn("[JsonStore] Failed to parse existing DB, re-seeding:", err.message);
      }
    }
    this.data = buildSeedDatabase();
    this.persistLocal();
    return this.data;
  }

  async connectPostgres() {
    if (env.dbClient !== "postgres") {
      return { enabled: false, connected: false };
    }
    try {
      const pool = await getPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const res = await pool.query(`SELECT payload FROM app_state WHERE id = 1`);
      if (res.rows.length > 0 && res.rows[0].payload) {
        this.data = res.rows[0].payload;
      } else {
        this.data = this.data || buildSeedDatabase();
        await pool.query(
          `INSERT INTO app_state (id, payload, updated_at) VALUES (1, $1::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          [JSON.stringify(this.data)]
        );
      }
      this.pgConnected = true;
      this.pgError = null;
      console.log("[Store] Connected to PostgreSQL (DB_CLIENT=postgres).");
      return { enabled: true, connected: true };
    } catch (err) {
      this.pgConnected = false;
      this.pgError = err.message;
      console.error("[Store] PostgreSQL connection failed, falling back to local JSON:", err.message);
      this.init();
      return { enabled: true, connected: false, error: err.message };
    }
  }

  getStatus() {
    return {
      client: env.dbClient,
      activeBackend: this.pgConnected ? "postgres" : "json",
      postgresConfigured: Boolean(env.databaseUrl),
      postgresConnected: this.pgConnected,
      postgresError: this.pgError,
      jsonPath: this.filePath
    };
  }

  getState() {
    if (!this.data) this.init();
    return this.data;
  }

  mutate(fn) {
    const state = this.getState();
    const result = fn(state);
    this.persist();
    return result;
  }

  reset() {
    this.data = buildSeedDatabase();
    this.persist();
    return this.data;
  }

  persistLocal() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }

  persist() {
    if (this.pgConnected) {
      const snapshot = JSON.stringify(this.data);
      this.pgWriteChain = this.pgWriteChain
        .then(async () => {
          const pool = await getPgPool();
          if (!pool) return;
          await pool.query(
            `INSERT INTO app_state (id, payload, updated_at) VALUES (1, $1::jsonb, NOW())
             ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
            [snapshot]
          );
        })
        .catch((err) => {
          this.pgError = err.message;
          console.error("[Store] PostgreSQL persist error:", err.message);
        });
      return;
    }
    this.persistLocal();
  }
}

export const store = new JsonStore();
export { JsonStore };
