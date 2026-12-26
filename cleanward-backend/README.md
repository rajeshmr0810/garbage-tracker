# CleanWard Backend (PRD Version 2)

Complete, production-structured **Node.js + Express + Socket.IO** backend implementing every backend requirement from *PRD: Garbage collection tracking website (Version 2 · Dec 26, 2026 · Owner: Rajesh MR)*.

## What's Included

- **Authentication & RBAC** (`src/routes/authRoutes.js`, `src/middleware/auth.js`, `src/utils/jwt.js`, `src/utils/crypto.js`)
  - Resident **Phone OTP** flow (scrypt-hashed challenges, TTL, attempt lock, pluggable SMS/Firebase hook; dev code `482910`)
  - Driver **Code + 4-digit PIN** login (`DRV-104 / 1234`, `DRV-118 / 1234`, `DRV-132 / 1234`)
  - Separate **Ward Admin** (`admin@ward14.gov.in`) and **Senior Officer** (`officer@municipal.gov.in`) roles (password: `cleanward2026`)
  - Senior Officer exclusive actions: **escalate overdue SLA complaints** and **delete notices**
- **Smart Live Tracking & ETA Engine** (`src/services/etaService.js`)
  - Real-time route & truck coordinate updates via **Socket.IO** rooms (`admin`, `ward:<ward>`, `route:<routeId>`, `driver:<driverId>`)
  - Automatic **stale GPS detection** (`> 120s` → fixed timetable fallback)
- **Server-Side Geofence Auto-Complete Engine** (`src/services/geofenceService.js`)
  - Configurable street radius (`40m–300m`)
  - Haversine distance evaluation on every live GPS ping
  - Auto-marks stop done (`autoCompleted: true, needsConfirmation: true`), notifies driver & emits real-time event + audit log + arrival push alert
- **Offline Sync Queue** (`POST /api/v1/driver/sync`)
  - Idempotent batch replay (`idempotencyKey`) for queued driver trip/stop/location updates
- **Resident Phase 2 Features** (`src/routes/residentRoutes.js`)
  - Missed-pickup complaints (OTP-protected) with **48-hour SLA timer**
  - One-tap **"Was your waste collected today?"** confirmation with **driver-vs-resident mismatch alerting**
  - **Web Push** alert subscriptions & preferences (`arrival`, `delay`, `holiday`) with optional VAPID (`web-push`)
  - Anonymous **Overflow / Illegal Dumping** reports (photo + GPS + deduplicating confirm counter)
  - 5-star **Ratings & Feedback**
- **Admin Command, SLA, Audit & Exports** (`src/routes/adminRoutes.js`)
  - Overdue-first **48h SLA** sorting & escalation
  - **Backup Vehicle Reassignment** (updates route/vehicle/driver, logs history, publishes resident notice, dispatches push alert)
  - Editable **Areas, Schedules & Geofence Zones** (`40m–300m`)
  - **Vehicle Health & Breakdown** reports (auto-flags breakdown + publishes urgent alert)
  - Immutable **Audit Log** with filtering & CSV export
  - Analytics KPIs, pickup verification mismatches & **RFC-4180 formula-safe CSV exports** (`complaints.csv`, `audit-log.csv`, `overflow.csv`)
  - Pilot readiness checklist endpoints
- **Database Layer** (`src/db/`, `db/`)
  - Zero-setup persistent atomic JSON store (`data/cleanward-db.json`) auto-seeded on first start
  - Full **PostgreSQL 14+ schema** (`db/schema.sql`, 20 tables + indexes + SLA view) and demo seed (`db/seed.sql`)
- **OpenAPI 3.0 Spec** served live at `GET /api/v1/docs`

## Quick Start

```bash
cp .env.example .env
npm install
npm start
```

Server boots at:
- **HTTP API:** `http://localhost:4000/api/v1`
- **Health:** `http://localhost:4000/api/v1/health`
- **OpenAPI Spec:** `http://localhost:4000/api/v1/docs`
- **Socket.IO:** `ws://localhost:4000`

### Scripts

```bash
npm run dev       # Auto-reload with node --watch
npm test          # End-to-end automated API tests (node:test)
npm run db:reset  # Delete local JSON DB so it re-seeds on next start
```

### Demo Credentials

| Role | Credentials |
|---|---|
| Resident OTP | Any 10-digit mobile · Demo OTP: `482910` |
| Driver | `DRV-104` / `1234` (also `DRV-118`, `DRV-132`) |
| Ward Admin (Ward 14) | `admin@ward14.gov.in` / `cleanward2026` |
| Senior Officer (All Wards) | `officer@municipal.gov.in` / `cleanward2026` |

## Switching to PostgreSQL

1. Create a PostgreSQL database and run:
   ```bash
   psql "$DATABASE_URL" -f db/schema.sql
   psql "$DATABASE_URL" -f db/seed.sql
   ```
2. Install `pg` (`npm install pg`) and set `DB_CLIENT=postgres` + `DATABASE_URL` in `.env`.
3. Generate real VAPID keys if enabling live browser Web Push: `npx web-push generate-vapid-keys`.

## Socket.IO Events

| Event | Rooms | Description |
|---|---|---|
| `trip:location` | `admin`, `route:<id>`, `ward:<ward>` | Live GPS coordinates & progress |
| `trip:status` | `admin`, `route:<id>`, `ward:<ward>` | Trip started/stopped/sharing toggled |
| `stop:updated` | `admin`, `route:<id>`, `ward:<ward>` | Stop completed/delayed/confirmed/undone |
| `geofence:triggered` | `admin`, `route:<id>`, `ward:<ward>` | Stop auto-completed inside geofence |
| `complaint:created` | `admin`, `ward:<ward>` | New complaint filed (48h SLA started) |
| `complaint:updated` | `admin` | Complaint status/assignee updated |
| `complaint:escalated` | `admin` | Senior Officer escalated overdue ticket |
| `pickup:mismatch` | `admin` | Resident flagged "No" after driver "Done" |
| `overflow:created` | `admin`, `ward:<ward>` | New anonymous overflow report |
| `overflow:updated` | `admin` | Overflow confirmation count updated |
| `vehicle:issue_created` | `admin` | Driver reported breakdown/maintenance |
| `vehicle:backup_assigned` | `admin`, `ward:<ward>` | Backup vehicle swapped onto route |
| `notice:published` | `admin`, `ward:<ward>` | New delay/holiday/alert notice |
| `audit:entry` | `admin` | New audit log entry recorded |
