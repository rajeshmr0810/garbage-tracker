import fs from "node:fs";
import path from "node:path";
import { env, ROOT_DIR } from "../config/env.js";
import { getPgPool, closePgPool } from "./pgPool.js";
import { buildSeedDatabase } from "./seedData.js";

async function migrate() {
  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is required in cleanward-backend/.env");
  }

  const forcePostgres = env.dbClient === "postgres";
  if (!forcePostgres) {
    console.log("Note: DB_CLIENT is currently", env.dbClient, "— connecting to DATABASE_URL directly for migration.");
  }

  const { default: pg } = await import("pg");
  const pool =
    (await getPgPool()) ||
    new pg.Pool({ connectionString: env.databaseUrl, max: 4 });

  try {
    const schemaPath = path.resolve(ROOT_DIR, "db/schema.sql");
    const seedPath = path.resolve(ROOT_DIR, "db/seed.sql");

    console.log("Applying schema:", schemaPath);
    await pool.query(fs.readFileSync(schemaPath, "utf8"));

    console.log("Applying seed:", seedPath);
    await pool.query(fs.readFileSync(seedPath, "utf8"));

    const seeded = buildSeedDatabase();

    // Seed admin accounts with real scrypt hashes
    for (const adm of seeded.adminAccounts) {
      await pool.query(
        `INSERT INTO admin_accounts (email, password_hash, name, role, ward_scope, active)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO NOTHING`,
        [adm.email, adm.passwordHash, adm.name, adm.role, adm.wardScope, adm.active !== false]
      );
    }

    // Seed drivers with real scrypt PIN hashes
    for (const drv of seeded.drivers) {
      await pool.query(
        `INSERT INTO drivers (id, code, pin_hash, name, phone, vehicle_id, route_id, on_time_pct, avg_stop_min, trips_this_week, rating, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO NOTHING`,
        [
          drv.id,
          drv.code,
          drv.pinHash,
          drv.name,
          drv.phone,
          drv.vehicleId,
          drv.routeId,
          drv.onTimePct,
          drv.avgStopMin,
          drv.tripsThisWeek,
          drv.rating,
          drv.active !== false
        ]
      );
    }

    // Link routes to drivers
    for (const route of seeded.routes) {
      await pool.query(`UPDATE routes SET driver_id = $1 WHERE id = $2 AND driver_id IS NULL`, [
        route.driverId,
        route.id
      ]);
    }

    // Ensure runtime app_state snapshot exists for live server Postgres mode
    await pool.query(
      `INSERT INTO app_state (id, payload, updated_at)
       VALUES (1, $1::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(seeded)]
    );

    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS table_count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    console.log(`PostgreSQL migration complete! Public tables ready: ${rows[0].table_count}`);
  } finally {
    await closePgPool();
    if (!forcePostgres) await pool.end().catch(() => {});
  }
}

migrate().catch((err) => {
  console.error("PostgreSQL migration failed:", err.message);
  process.exit(1);
});
