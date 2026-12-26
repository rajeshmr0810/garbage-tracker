# CleanWard — Garbage Collection Tracker (React Frontend)

Frontend built strictly with **React 18 + Vite** based on the *PRD: Garbage collection tracking website (Version 2 · Dec 26, 2026 · Owner: Rajesh MR)*.

All original themes (**Morning Eco**, **Golden Hour**, **Emerald Night**), aerial animated backgrounds, custom cursor, mouse trail, magnetic words, 3D card hover effects, `Scene3D.jsx`, and the animated truck preloader are preserved.

## What's New in PRD Version 2

- **Geofence auto-complete (Driver · Phase 1):** Configurable radius per street (40m–300m). Automatically marks a stop done when the truck enters the zone and lets the driver **Confirm Done** or **Not Done (Correct)**. Includes dashed geofence rings on the map and an **Enter Geofence** simulator button.
- **Pickup confirmation prompt (Resident · Phase 2):** One-tap *"Was your waste collected today?"* prompt feeding missed-pickup detection and highlighting driver-vs-resident mismatches in Admin.
- **Installable web app & push alerts (Resident · Phase 2):** Web App Manifest (`public/manifest.json`), Service Worker (`public/sw.js`), SVG icon (`public/icon.svg`), Add-to-Home-Screen button, and configurable arrival/delay/holiday push alert preferences.
- **Complaint SLA timers (Admin & Resident · Phase 2):** Live 48-hour SLA countdown badges; Admin view automatically sorts **overdue items first** with escalation controls.
- **Audit log & role permissions (Admin · Phase 2):** Tracks changes to schedules, routes, vehicles, notices, complaints, and geofence triggers, with separate **Ward Admin** and **Senior Officer** roles and Audit Log CSV export.
- **Editable area schedules & geofence radii:** Edit any locality's morning pickup time and geofence radius in Admin → Areas & Geofence.

## Run locally

```bash
npm install
npm run dev
```

Open the local URL shown by Vite (default: `http://localhost:5173`).

Build for production:

```bash
npm run build
```

## Demo credentials & flows

- **Resident** (default, no login required for schedules & ETA)
  - Use the one-tap **Was your waste collected today?** check or **Install App & Push Alerts** bar
  - File a missed-pickup complaint using simulated Phone OTP: **`482910`**
  - Explore Phase 2 tabs: **Overflow** (anonymous photo + GPS report) and **Rate** (5-star feedback)
- **Driver**
  - Code: **`DRV-104`** · PIN: **`1234`** (or click quick demo buttons)
  - Test **Geofence Auto-Complete** (`Enter Geofence`), confirm/correct auto-detected stops
  - Toggle **Offline Mode**, mark stops done or delayed, then reconnect to auto-sync queued updates
- **Admin** (two separate roles; demo password: **`cleanward2026`**)
  - **Ward Admin (Ward 14):** `admin@ward14.gov.in`
  - **Senior Officer (All Wards):** `officer@municipal.gov.in` (can escalate overdue SLA tickets & delete notices)
  - Monitor active/stale trips & pickup mismatches, manage overdue-first **Complaints & SLA**, assign **Backup Vehicles**, edit **Areas & Geofence**, inspect **Audit Log**, view **Analytics**, and export **CSV**
