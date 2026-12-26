import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { buildSeedDatabase } from "./seedData.js";

/**
 * Atomic file-backed JSON datastore (zero external setup required).
 * Uses in-memory cache + atomic rename writes to prevent partial JSON corruption.
 * For production multi-instance deployments, set DB_CLIENT=postgres and apply db/schema.sql.
 */
class JsonStore {
  constructor(filePath = env.jsonDbPath) {
    this.filePath = filePath;
    this.data = null;
  }

  init() {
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
    this.persist();
    return this.data;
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

  persist() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmpPath, this.filePath);
  }
}

export const store = new JsonStore();
export { JsonStore };
