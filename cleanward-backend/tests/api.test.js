import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanward-test-"));
process.env.NODE_ENV = "test";
process.env.JSON_DB_PATH = path.join(tmpDir, "test-db.json");
process.env.UPLOAD_DIR = path.join(tmpDir, "uploads");
process.env.DEMO_OTP_ENABLED = "true";
process.env.DEMO_OTP = "482910";
process.env.JWT_SECRET = "test-secret-key-cleanward-12345";

const { createApp } = await import("../src/app.js");

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function api(route, opts = {}) {
  const res = await fetch(`${baseUrl}${route}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.headers || {})
    }
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // CSV or plain text
  }
  return { status: res.status, json, text, headers: res.headers };
}

test("Public health, areas, schedule & smart ETA work without login", async () => {
  const health = await api("/health");
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);

  const areas = await api("/areas?ward=Ward%2014");
  assert.equal(areas.status, 200);
  assert.equal(areas.json.data.length, 6);

  const etaLive = await api("/areas/a3/eta");
  assert.equal(etaLive.status, 200);
  assert.ok(["live", "delayed"].includes(etaLive.json.data.eta.state));

  // Route r2 starts stale (>120s old ping) → must fall back to fixed timetable
  const etaStale = await api("/areas/a8/eta");
  assert.equal(etaStale.status, 200);
  assert.equal(etaStale.json.data.eta.state, "stale");
});

test("Resident OTP flow, complaint SLA, pickup mismatch, overflow & rating work", async () => {
  // Unauthenticated complaint submit must fail
  const blocked = await api("/resident/complaints", {
    method: "POST",
    body: JSON.stringify({ areaId: "a3", issueType: "Missed pickup", description: "Test skip" })
  });
  assert.equal(blocked.status, 401);

  const sendOtp = await api("/auth/resident/send-otp", {
    method: "POST",
    body: JSON.stringify({ phone: "9876543210" })
  });
  assert.equal(sendOtp.status, 200);

  const verify = await api("/auth/resident/verify-otp", {
    method: "POST",
    body: JSON.stringify({ phone: "9876543210", otp: "482910" })
  });
  assert.equal(verify.status, 200);
  const resToken = verify.json.data.token;

  const cmp = await api("/resident/complaints", {
    method: "POST",
    token: resToken,
    body: JSON.stringify({
      areaId: "a3",
      issueType: "Missed pickup",
      description: "Truck skipped lane #5 this morning."
    })
  });
  assert.equal(cmp.status, 201);
  assert.equal(cmp.json.data.sla.overdue, false);

  // One-tap mismatch (area a1 is completed by driver)
  const mismatch = await api("/resident/pickup-confirmations", {
    method: "POST",
    body: JSON.stringify({ areaId: "a1", answer: "no" })
  });
  assert.equal(mismatch.status, 201);
  assert.equal(mismatch.json.data.mismatch, true);

  const ovf = await api("/resident/overflow-reports", {
    method: "POST",
    body: JSON.stringify({ areaId: "a4", category: "Overflowing bin", severity: "High", description: "Full bin" })
  });
  assert.equal(ovf.status, 201);

  const confirmOvf = await api(`/resident/overflow-reports/${ovf.json.data.id}/confirm`, { method: "POST" });
  assert.equal(confirmOvf.status, 200);
  assert.equal(confirmOvf.json.data.confirmations, 2);

  const rating = await api("/resident/ratings", {
    method: "POST",
    body: JSON.stringify({ areaId: "a3", stars: 5, flags: ["On time"], comment: "Great job!" })
  });
  assert.equal(rating.status, 201);
});

test("Driver login, geofence auto-complete, offline sync & vehicle health work", async () => {
  const login = await api("/auth/driver/login", {
    method: "POST",
    body: JSON.stringify({ code: "DRV-104", pin: "1234" })
  });
  assert.equal(login.status, 200);
  const drvToken = login.json.data.token;

  // Ping directly at stop a3 (12.9301, 77.5855) → geofence auto-complete should fire!
  const ping = await api("/driver/trip/location", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({ lat: 12.9301, lng: 77.5855 })
  });
  assert.equal(ping.status, 200);
  assert.ok(ping.json.data.geofenceTriggered.some((h) => h.stopId === "a3"));

  // Confirm geofence auto-complete
  const confirm = await api("/driver/stops/a3", {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ action: "confirm_geofence" })
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.json.data.stopState.needsConfirmation, false);

  // Idempotent offline sync queue
  const sync1 = await api("/driver/sync", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({
      events: [{ idempotencyKey: "Q-TEST-1", type: "stop_status", areaId: "a4", status: "delayed", delayMinutes: 12, note: "Traffic" }]
    })
  });
  assert.equal(sync1.json.data.applied.length, 1);

  const sync2 = await api("/driver/sync", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({
      events: [{ idempotencyKey: "Q-TEST-1", type: "stop_status", areaId: "a4", status: "completed" }]
    })
  });
  assert.equal(sync2.json.data.applied.length, 0);
  assert.equal(sync2.json.data.skipped.length, 1);
});

test("Admin RBAC: Ward Admin vs Senior Officer permissions, SLA sort, backup & CSV exports", async () => {
  const wardLogin = await api("/auth/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@ward14.gov.in", password: "cleanward2026" })
  });
  assert.equal(wardLogin.status, 200);
  const wardToken = wardLogin.json.data.token;

  const seniorLogin = await api("/auth/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "officer@municipal.gov.in", password: "cleanward2026" })
  });
  assert.equal(seniorLogin.status, 200);
  const seniorToken = seniorLogin.json.data.token;

  // Complaints must be sorted overdue-first (CMP-2035 is 53h old)
  const cmps = await api("/admin/complaints", { token: wardToken });
  assert.equal(cmps.status, 200);
  assert.equal(cmps.json.data[0].id, "CMP-2035");
  assert.equal(cmps.json.data[0].sla.overdue, true);

  // Ward Admin CANNOT escalate overdue complaint
  const denyEscalate = await api("/admin/complaints/CMP-2035/escalate", {
    method: "POST",
    token: wardToken
  });
  assert.equal(denyEscalate.status, 403);

  // Senior Officer CAN escalate overdue complaint
  const allowEscalate = await api("/admin/complaints/CMP-2035/escalate", {
    method: "POST",
    token: seniorToken
  });
  assert.equal(allowEscalate.status, 200);
  assert.equal(allowEscalate.json.data.escalated, true);

  // Ward Admin CANNOT delete notice; Senior Officer CAN
  const denyDelete = await api("/admin/notices/n1", { method: "DELETE", token: wardToken });
  assert.equal(denyDelete.status, 403);

  const allowDelete = await api("/admin/notices/n1", { method: "DELETE", token: seniorToken });
  assert.equal(allowDelete.status, 200);

  // Backup vehicle swap
  const backup = await api("/admin/routes/r1/backup", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ vehicleId: "v3", reason: "Scheduled checkup" })
  });
  assert.equal(backup.status, 200);

  // CSV exports
  const cmpCsv = await api("/admin/exports/complaints.csv", { token: wardToken });
  assert.equal(cmpCsv.status, 200);
  assert.match(cmpCsv.text, /ComplaintID/);

  const auditCsv = await api("/admin/exports/audit-log.csv", { token: wardToken });
  assert.equal(auditCsv.status, 200);
  assert.match(auditCsv.text, /AuditID/);
});
