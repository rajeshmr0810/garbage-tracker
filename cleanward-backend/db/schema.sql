-- CleanWard Municipal Garbage Collection Tracker — PostgreSQL Schema
-- PRD Version 2 (Dec 26, 2026) · Owner: Rajesh MR
-- Compatible with PostgreSQL 14+ (run before db/seed.sql)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Admin Accounts (Ward Admin & Senior Officer RBAC)
CREATE TABLE IF NOT EXISTS admin_accounts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email        VARCHAR(160) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name         VARCHAR(120) NOT NULL,
  role         VARCHAR(32) NOT NULL CHECK (role IN ('ward_admin', 'senior_officer')),
  ward_scope   VARCHAR(80) NOT NULL,
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Vehicles
CREATE TABLE IF NOT EXISTS vehicles (
  id                VARCHAR(32) PRIMARY KEY,
  reg               VARCHAR(32) UNIQUE NOT NULL,
  type              VARCHAR(80) NOT NULL,
  status            VARCHAR(24) NOT NULL CHECK (status IN ('active', 'standby', 'maintenance', 'breakdown')),
  fuel_pct          SMALLINT NOT NULL DEFAULT 100 CHECK (fuel_pct BETWEEN 0 AND 100),
  assigned_route_id VARCHAR(32),
  backup_for        VARCHAR(32),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Drivers
CREATE TABLE IF NOT EXISTS drivers (
  id              VARCHAR(32) PRIMARY KEY,
  code            VARCHAR(32) UNIQUE NOT NULL,
  pin_hash        TEXT NOT NULL,
  name            VARCHAR(120) NOT NULL,
  phone           VARCHAR(20) NOT NULL,
  vehicle_id      VARCHAR(32) REFERENCES vehicles(id) ON DELETE SET NULL,
  route_id        VARCHAR(32),
  on_time_pct     NUMERIC(5,2) NOT NULL DEFAULT 90,
  avg_stop_min    NUMERIC(5,2) NOT NULL DEFAULT 15,
  trips_this_week INTEGER NOT NULL DEFAULT 0,
  rating          NUMERIC(3,2) NOT NULL DEFAULT 4.5,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Routes
CREATE TABLE IF NOT EXISTS routes (
  id              VARCHAR(32) PRIMARY KEY,
  name            VARCHAR(140) NOT NULL,
  ward            VARCHAR(80) NOT NULL,
  vehicle_id      VARCHAR(32) REFERENCES vehicles(id) ON DELETE SET NULL,
  driver_id       VARCHAR(32) REFERENCES drivers(id) ON DELETE SET NULL,
  start_scheduled CHAR(5) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE vehicles
  DROP CONSTRAINT IF EXISTS fk_vehicles_route,
  ADD CONSTRAINT fk_vehicles_route FOREIGN KEY (assigned_route_id) REFERENCES routes(id) ON DELETE SET NULL;

ALTER TABLE drivers
  DROP CONSTRAINT IF EXISTS fk_drivers_route,
  ADD CONSTRAINT fk_drivers_route FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE SET NULL;

-- 5. Collection Areas / Stops (with configurable geofence radius 40m-300m)
CREATE TABLE IF NOT EXISTS areas (
  id              VARCHAR(32) PRIMARY KEY,
  ward            VARCHAR(80) NOT NULL,
  name            VARCHAR(140) NOT NULL,
  street          VARCHAR(180) NOT NULL,
  households      INTEGER NOT NULL DEFAULT 0,
  route_id        VARCHAR(32) NOT NULL REFERENCES routes(id) ON DELETE RESTRICT,
  stop_order      INTEGER NOT NULL,
  scheduled_time  CHAR(5) NOT NULL,
  geofence_radius INTEGER NOT NULL DEFAULT 100 CHECK (geofence_radius BETWEEN 40 AND 300),
  map_x           INTEGER NOT NULL DEFAULT 0,
  map_y           INTEGER NOT NULL DEFAULT 0,
  lat             DOUBLE PRECISION NOT NULL,
  lng             DOUBLE PRECISION NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_areas_route_order ON areas(route_id, stop_order);
CREATE INDEX IF NOT EXISTS idx_areas_ward ON areas(ward);

-- 6. Weekly Collection Schedules
CREATE TABLE IF NOT EXISTS weekly_schedules (
  id          BIGSERIAL PRIMARY KEY,
  area_id     VARCHAR(32) NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  day_code    CHAR(3) NOT NULL CHECK (day_code IN ('Mon','Tue','Wed','Thu','Fri','Sat','Sun')),
  waste_type  VARCHAR(40) NOT NULL,
  pickup_time VARCHAR(16) NOT NULL,
  status      VARCHAR(24) NOT NULL,
  UNIQUE(area_id, day_code)
);

-- 7. Active & Historical Trips
CREATE TABLE IF NOT EXISTS trips (
  id               BIGSERIAL PRIMARY KEY,
  route_id         VARCHAR(32) NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  driver_id        VARCHAR(32) REFERENCES drivers(id) ON DELETE SET NULL,
  vehicle_id       VARCHAR(32) REFERENCES vehicles(id) ON DELETE SET NULL,
  trip_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  active           BOOLEAN NOT NULL DEFAULT FALSE,
  started_at       TIMESTAMPTZ,
  ended_at         TIMESTAMPTZ,
  last_updated     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  progress         NUMERIC(5,4) NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
  delay_minutes    INTEGER NOT NULL DEFAULT 0,
  delay_reason     TEXT NOT NULL DEFAULT '',
  avg_min_per_stop NUMERIC(5,2) NOT NULL DEFAULT 15,
  location_sharing BOOLEAN NOT NULL DEFAULT TRUE,
  last_lat         DOUBLE PRECISION,
  last_lng         DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS idx_trips_route_date ON trips(route_id, trip_date DESC);

-- 8. Trip Stop Statuses (supports geofence auto-complete + driver confirmation)
CREATE TABLE IF NOT EXISTS trip_stops (
  trip_id            BIGINT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  area_id            VARCHAR(32) NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  status             VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'completed', 'delayed')),
  completed_at       TIMESTAMPTZ,
  note               TEXT NOT NULL DEFAULT '',
  auto_completed     BOOLEAN NOT NULL DEFAULT FALSE,
  needs_confirmation BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(trip_id, area_id)
);

-- 9. GPS Breadcrumbs (retention-friendly time-series log)
CREATE TABLE IF NOT EXISTS gps_pings (
  id          BIGSERIAL PRIMARY KEY,
  trip_id     BIGINT REFERENCES trips(id) ON DELETE CASCADE,
  route_id    VARCHAR(32) NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  driver_id   VARCHAR(32) REFERENCES drivers(id) ON DELETE SET NULL,
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  speed_kmh   NUMERIC(5,2),
  accuracy_m  NUMERIC(6,2),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gps_route_time ON gps_pings(route_id, recorded_at DESC);

-- 10. Public Holiday, Delay & Service Alert Notices
CREATE TABLE IF NOT EXISTS notices (
  id         VARCHAR(40) PRIMARY KEY,
  type       VARCHAR(24) NOT NULL CHECK (type IN ('delay', 'holiday', 'alert')),
  ward       VARCHAR(80) NOT NULL,
  title      VARCHAR(200) NOT NULL,
  message    TEXT NOT NULL,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_by VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notices_active_ward ON notices(active, ward);

-- 11. Resident OTP Challenges (hashed codes with TTL & attempt limits)
CREATE TABLE IF NOT EXISTS otp_challenges (
  phone       VARCHAR(20) PRIMARY KEY,
  otp_hash    TEXT NOT NULL,
  attempts    SMALLINT NOT NULL DEFAULT 0,
  verified    BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Missed-Pickup Complaints (with 48h SLA tracking & Senior Officer escalation)
CREATE TABLE IF NOT EXISTS complaints (
  id            VARCHAR(32) PRIMARY KEY,
  area_id       VARCHAR(32) NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  phone         VARCHAR(20) NOT NULL,
  incident_date DATE NOT NULL,
  issue_type    VARCHAR(80) NOT NULL,
  description   TEXT NOT NULL,
  photo_url     TEXT,
  status        VARCHAR(24) NOT NULL CHECK (status IN ('Open', 'Assigned', 'Resolved', 'Rejected')),
  assigned_to   VARCHAR(160) NOT NULL DEFAULT '',
  admin_note    TEXT NOT NULL DEFAULT '',
  reject_reason TEXT NOT NULL DEFAULT '',
  sla_hours     INTEGER NOT NULL DEFAULT 48,
  escalated     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_complaints_status_created ON complaints(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_complaints_area ON complaints(area_id);

-- 13. Resident One-Tap Pickup Confirmations (Driver-vs-Resident Mismatch Detection)
CREATE TABLE IF NOT EXISTS pickup_confirmations (
  id            VARCHAR(32) PRIMARY KEY,
  area_id       VARCHAR(32) NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  confirm_date  DATE NOT NULL,
  answer        VARCHAR(8) NOT NULL CHECK (answer IN ('yes', 'no')),
  driver_status VARCHAR(20) NOT NULL,
  mismatch      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(area_id, confirm_date)
);

-- 14. Anonymous Overflow / Illegal Dumping Reports
CREATE TABLE IF NOT EXISTS overflow_reports (
  id            VARCHAR(32) PRIMARY KEY,
  area_id       VARCHAR(32) NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  category      VARCHAR(80) NOT NULL,
  severity      VARCHAR(16) NOT NULL CHECK (severity IN ('Low', 'Medium', 'High')),
  description   TEXT NOT NULL,
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  photo_url     TEXT,
  status        VARCHAR(24) NOT NULL CHECK (status IN ('Open', 'Assigned', 'Resolved', 'Rejected')),
  confirmations INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Service Ratings & Feedback
CREATE TABLE IF NOT EXISTS ratings (
  id         VARCHAR(40) PRIMARY KEY,
  area_id    VARCHAR(32) NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  stars      SMALLINT NOT NULL CHECK (stars BETWEEN 1 AND 5),
  flags      TEXT[] NOT NULL DEFAULT '{}',
  comment    TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Driver Vehicle Health & Breakdown Reports
CREATE TABLE IF NOT EXISTS vehicle_issues (
  id          VARCHAR(32) PRIMARY KEY,
  vehicle_id  VARCHAR(32) REFERENCES vehicles(id) ON DELETE SET NULL,
  driver_id   VARCHAR(32) REFERENCES drivers(id) ON DELETE SET NULL,
  route_id    VARCHAR(32) REFERENCES routes(id) ON DELETE SET NULL,
  category    VARCHAR(80) NOT NULL,
  severity    VARCHAR(16) NOT NULL CHECK (severity IN ('Low', 'Medium', 'High')),
  description TEXT NOT NULL,
  status      VARCHAR(24) NOT NULL CHECK (status IN ('Open', 'Resolved')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

-- 17. Backup Vehicle Assignment History
CREATE TABLE IF NOT EXISTS backup_logs (
  id           BIGSERIAL PRIMARY KEY,
  route_id     VARCHAR(32) REFERENCES routes(id) ON DELETE SET NULL,
  old_vehicle  VARCHAR(32),
  new_vehicle  VARCHAR(32),
  reason       TEXT NOT NULL,
  assigned_by  VARCHAR(160),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Web Push Subscriptions & Notification Preferences
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id       VARCHAR(32) REFERENCES areas(id) ON DELETE SET NULL,
  endpoint      TEXT UNIQUE NOT NULL,
  p256dh        TEXT,
  auth_key      TEXT,
  pref_arrival  BOOLEAN NOT NULL DEFAULT TRUE,
  pref_delay    BOOLEAN NOT NULL DEFAULT TRUE,
  pref_holiday  BOOLEAN NOT NULL DEFAULT TRUE,
  enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Offline Sync Queue Events (idempotent batch sync from driver devices)
CREATE TABLE IF NOT EXISTS offline_sync_events (
  idempotency_key VARCHAR(80) PRIMARY KEY,
  driver_id       VARCHAR(32) REFERENCES drivers(id) ON DELETE SET NULL,
  action_type     VARCHAR(40) NOT NULL,
  payload         JSONB NOT NULL,
  applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Immutable Audit Log
CREATE TABLE IF NOT EXISTS audit_log (
  id         VARCHAR(64) PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor      VARCHAR(160) NOT NULL,
  role       VARCHAR(32) NOT NULL,
  category   VARCHAR(40) NOT NULL,
  target     VARCHAR(180) NOT NULL,
  detail     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_category ON audit_log(category);

-- 21. Residents / Users (PRD: users)
CREATE TABLE IF NOT EXISTS users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone          VARCHAR(20) UNIQUE NOT NULL,
  name           VARCHAR(120),
  ward           VARCHAR(80),
  area_id        VARCHAR(32) REFERENCES areas(id) ON DELETE SET NULL,
  verified       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Green Reward Points Ledger (PRD: reward points — verified reports only)
CREATE TABLE IF NOT EXISTS reward_points (
  id             BIGSERIAL PRIMARY KEY,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type    VARCHAR(32) NOT NULL CHECK (source_type IN ('verified_report', 'cleanliness_drive', 'segregation', 'adjustment')),
  source_id      VARCHAR(64),
  points         INTEGER NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reward_points_user ON reward_points(user_id, created_at DESC);

-- 23. Snapshot table used by the live server runtime adapter when DB_CLIENT=postgres
CREATE TABLE IF NOT EXISTS app_state (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  payload    JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helpful Analytics View: Live Complaint SLA Status
CREATE OR REPLACE VIEW v_complaints_sla AS
SELECT
  c.*,
  a.ward,
  a.name AS area_name,
  (c.created_at + make_interval(hours => c.sla_hours)) AS sla_due_at,
  CASE
    WHEN c.status IN ('Resolved', 'Rejected') THEN (c.updated_at <= c.created_at + make_interval(hours => c.sla_hours))
    ELSE NULL
  END AS sla_met,
  CASE
    WHEN c.status IN ('Resolved', 'Rejected') THEN FALSE
    ELSE (NOW() > c.created_at + make_interval(hours => c.sla_hours))
  END AS is_overdue
FROM complaints c
JOIN areas a ON a.id = c.area_id;
