export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "CleanWard Municipal Garbage Collection Tracker API",
    version: "2.0.0",
    description:
      "Complete backend API for CleanWard PRD Version 2 (Dec 26, 2026 · Owner: Rajesh MR). Supports public schedules & live ETA, Resident Phone OTP & complaints with 48h SLA, Driver geofence auto-complete & offline sync queue, Ward Admin & Senior Officer RBAC, audit logs, Web Push alerts, overflow reports, ratings, and CSV exports."
  },
  servers: [{ url: "/api/v1", description: "Version 1 API Base" }],
  tags: [
    { name: "Public" },
    { name: "Auth" },
    { name: "Resident" },
    { name: "Driver" },
    { name: "Admin" }
  ],
  paths: {
    "/health": { get: { tags: ["Public"], summary: "Service health & active counts" } },
    "/config": { get: { tags: ["Public"], summary: "Runtime tracking rules & VAPID public key" } },
    "/areas": { get: { tags: ["Public"], summary: "List areas (filter by ward, routeId, q)" } },
    "/areas/{areaId}/schedule": { get: { tags: ["Public"], summary: "Weekly collection timetable" } },
    "/areas/{areaId}/eta": { get: { tags: ["Public"], summary: "Smart live ETA with stale GPS fallback" } },
    "/routes": { get: { tags: ["Public"], summary: "Routes with stops, truck coordinates & trip state" } },
    "/notices": { get: { tags: ["Public"], summary: "Active holiday, delay & alert notices" } },
    "/auth/resident/send-otp": { post: { tags: ["Auth"], summary: "Send OTP challenge (demo: 482910)" } },
    "/auth/resident/verify-otp": { post: { tags: ["Auth"], summary: "Verify OTP and issue resident JWT" } },
    "/auth/driver/login": { post: { tags: ["Auth"], summary: "Driver code + PIN login" } },
    "/auth/admin/login": { post: { tags: ["Auth"], summary: "Ward Admin / Senior Officer login" } },
    "/auth/me": { get: { tags: ["Auth"], summary: "Inspect current authenticated token" } },
    "/resident/complaints": {
      get: { tags: ["Resident"], summary: "List complaints sorted by SLA (no OTP required)" },
      post: { tags: ["Resident"], summary: "Submit complaint directly (no OTP required, starts 48h SLA)" }
    },
    "/resident/pickup-confirmations": {
      get: { tags: ["Resident"], summary: "List pickup confirmations" },
      post: { tags: ["Resident"], summary: "One-tap yes/no confirmation (flags driver mismatch)" }
    },
    "/resident/push/subscribe": { post: { tags: ["Resident"], summary: "Save push alert subscription & prefs" } },
    "/resident/push/test": { post: { tags: ["Resident"], summary: "Send test arrival notification" } },
    "/resident/overflow-reports": {
      get: { tags: ["Resident"], summary: "List anonymous overflow reports" },
      post: { tags: ["Resident"], summary: "Submit anonymous overflow report with photo + GPS" }
    },
    "/resident/overflow-reports/{id}/confirm": { post: { tags: ["Resident"], summary: "Confirm existing overflow report" } },
    "/resident/ratings": {
      get: { tags: ["Resident"], summary: "List ratings & average score" },
      post: { tags: ["Resident"], summary: "Submit 1–5 star collection rating" }
    },
    "/driver/me/route": { get: { tags: ["Driver"], summary: "Driver route, stops, vehicle & trip" } },
    "/driver/trip/start": { post: { tags: ["Driver"], summary: "Start live trip & location sharing" } },
    "/driver/trip/stop": { post: { tags: ["Driver"], summary: "End live trip & pause location sharing" } },
    "/driver/trip/location-sharing": { patch: { tags: ["Driver"], summary: "Toggle live GPS sharing" } },
    "/driver/trip/location": { post: { tags: ["Driver"], summary: "Ingest GPS ping & run geofence engine" } },
    "/driver/trip/simulate-geofence": { post: { tags: ["Driver"], summary: "Simulate entering next pending stop geofence" } },
    "/driver/stops/{areaId}": { patch: { tags: ["Driver"], summary: "complete | confirm_geofence | delay | undo" } },
    "/driver/sync": { post: { tags: ["Driver"], summary: "Idempotent offline batch queue sync" } },
    "/driver/vehicle-issues": { post: { tags: ["Driver"], summary: "Report vehicle breakdown or maintenance" } },
    "/admin/monitor": { get: { tags: ["Admin"], summary: "Live fleet, stale trips, mismatches & alerts" } },
    "/admin/complaints": { get: { tags: ["Admin"], summary: "Complaints sorted overdue-first by 48h SLA" } },
    "/admin/complaints/{id}": { patch: { tags: ["Admin"], summary: "Assign, resolve, reject or add note" } },
    "/admin/complaints/{id}/escalate": { post: { tags: ["Admin"], summary: "Senior Officer only: escalate overdue ticket" } },
    "/admin/routes/{routeId}/backup": { post: { tags: ["Admin"], summary: "Assign backup vehicle & notify ward" } },
    "/admin/vehicles": {
      get: { tags: ["Admin"], summary: "List fleet vehicles" },
      post: { tags: ["Admin"], summary: "Register new fleet vehicle" }
    },
    "/admin/vehicle-issues/{id}/resolve": { patch: { tags: ["Admin"], summary: "Resolve vehicle issue" } },
    "/admin/overflow-reports/{id}": { patch: { tags: ["Admin"], summary: "Update overflow report status" } },
    "/admin/areas": { post: { tags: ["Admin"], summary: "Add collection area with geofence radius" } },
    "/admin/areas/{areaId}": { patch: { tags: ["Admin"], summary: "Edit schedule time & geofence (40–300m)" } },
    "/admin/settings/geofence": { patch: { tags: ["Admin"], summary: "Enable/disable global geofence engine" } },
    "/admin/notices": {
      get: { tags: ["Admin"], summary: "List all notices (active & paused)" },
      post: { tags: ["Admin"], summary: "Publish delay, holiday or alert notice" }
    },
    "/admin/notices/{id}": {
      patch: { tags: ["Admin"], summary: "Toggle/edit notice" },
      delete: { tags: ["Admin"], summary: "Senior Officer only: permanently delete notice" }
    },
    "/admin/analytics": { get: { tags: ["Admin"], summary: "KPIs, SLA summary, pickup verification & drivers" } },
    "/admin/audit-log": { get: { tags: ["Admin"], summary: "Filter immutable audit log" } },
    "/admin/pilot-checklist": { get: { tags: ["Admin"], summary: "List pilot readiness questions" } },
    "/admin/pilot-checklist/{id}": { patch: { tags: ["Admin"], summary: "Toggle pilot checklist question" } },
    "/admin/exports/complaints.csv": { get: { tags: ["Admin"], summary: "Download complaints & SLA CSV" } },
    "/admin/exports/audit-log.csv": { get: { tags: ["Admin"], summary: "Download audit log CSV" } },
    "/admin/exports/overflow.csv": { get: { tags: ["Admin"], summary: "Download overflow reports CSV" } }
  }
};
