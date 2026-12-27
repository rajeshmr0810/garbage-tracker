import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanward-test-"));
process.env.NODE_ENV = "test";
process.env.DB_CLIENT = "json";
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

test("Clean initial database starts with zero demo operational records", async () => {
  const health = await api("/health");
  assert.equal(health.status, 200);
  assert.equal(health.json.counts.areas, 0);
  assert.equal(health.json.counts.routes, 0);
  assert.equal(health.json.counts.vehicles, 0);

  const areas = await api("/areas");
  assert.equal(areas.status, 200);
  assert.equal(areas.json.data.length, 0);
});

test("Full Admin CRUD → Driver Geofence/Sync → Resident OTP/SLA → Senior Officer RBAC", async () => {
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

  // 1. Add two vehicles
  const v1 = await api("/admin/vehicles", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ reg: "KA-01-G-1001", type: "Compactor (3.5T)", status: "active", fuel: 88 })
  });
  assert.equal(v1.status, 201);

  const v2 = await api("/admin/vehicles", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ reg: "KA-01-G-1002", type: "Standby Tipper", status: "standby", fuel: 95 })
  });
  assert.equal(v2.status, 201);

  // 2. Add a driver
  const drv = await api("/admin/drivers", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ code: "DRV-501", name: "Kiran S.", phone: "9876500001", pin: "5678", vehicleId: v1.json.data.id })
  });
  assert.equal(drv.status, 201);

  // 3. Add a route linking vehicle & driver
  const route = await api("/admin/routes", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({
      name: "Route 1 · Main Loop",
      ward: "Ward 1",
      startScheduled: "07:00",
      vehicleId: v1.json.data.id,
      driverId: drv.json.data.id
    })
  });
  assert.equal(route.status, 201);

  // 4. Add a collection area stop
  const area = await api("/admin/areas", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({
      ward: "Ward 1",
      name: "Central Park Gate",
      street: "1st Main Rd",
      routeId: route.json.data.id,
      scheduledTime: "07:30",
      geofenceRadius: 100,
      lat: 12.9301,
      lng: 77.5855
    })
  });
  assert.equal(area.status, 201);

  // 5. Driver logs in with newly created credentials, starts trip, pings inside geofence
  const drvLogin = await api("/auth/driver/login", {
    method: "POST",
    body: JSON.stringify({ code: "DRV-501", pin: "5678" })
  });
  assert.equal(drvLogin.status, 200);
  const drvToken = drvLogin.json.data.token;

  const start = await api("/driver/trip/start", { method: "POST", token: drvToken });
  assert.equal(start.status, 200);

  const ping = await api("/driver/trip/location", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({ lat: 12.9301, lng: 77.5855 })
  });
  assert.equal(ping.status, 200);
  assert.ok(ping.json.data.geofenceTriggered.some((h) => h.stopId === area.json.data.id));

  // 6. Resident pickup mismatch & OTP complaint
  const mismatch = await api("/resident/pickup-confirmations", {
    method: "POST",
    body: JSON.stringify({ areaId: area.json.data.id, answer: "no" })
  });
  assert.equal(mismatch.status, 201);
  assert.equal(mismatch.json.data.mismatch, true);

  await api("/auth/resident/send-otp", {
    method: "POST",
    body: JSON.stringify({ phone: "9876543210" })
  });
  const verify = await api("/auth/resident/verify-otp", {
    method: "POST",
    body: JSON.stringify({ phone: "9876543210", otp: "482910" })
  });
  assert.equal(verify.status, 200);

  const cmp = await api("/resident/complaints", {
    method: "POST",
    token: verify.json.data.token,
    body: JSON.stringify({
      areaId: area.json.data.id,
      issueType: "Missed pickup",
      description: "Gate lane was skipped."
    })
  });
  assert.equal(cmp.status, 201);

  // 7. Notice RBAC: Ward Admin cannot delete, Senior Officer can
  const notice = await api("/admin/notices", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ type: "delay", ward: "Ward 1", title: "Delay notice", message: "Traffic delay" })
  });
  assert.equal(notice.status, 201);

  const denyDel = await api(`/admin/notices/${notice.json.data.id}`, { method: "DELETE", token: wardToken });
  assert.equal(denyDel.status, 403);

  const allowDel = await api(`/admin/notices/${notice.json.data.id}`, { method: "DELETE", token: seniorToken });
  assert.equal(allowDel.status, 200);

  // 8. Backup swap & CSV export
  const backup = await api(`/admin/routes/${route.json.data.id}/backup`, {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ vehicleId: v2.json.data.id, reason: "Maintenance" })
  });
  assert.equal(backup.status, 200);

  const csv = await api("/admin/exports/complaints.csv", { token: wardToken });
  assert.equal(csv.status, 200);
  assert.match(csv.text, /ComplaintID/);

  // 9. Stop complete / delay / undo / reset / spoofed upload / double-book / deleted-token security checks
  const manualDone = await api(`/driver/stops/${area.json.data.id}`, {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ action: "complete" })
  });
  assert.equal(manualDone.status, 200);
  assert.equal(manualDone.json.data.stopState.status, "completed");

  const manualDelay = await api(`/driver/stops/${area.json.data.id}`, {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ action: "delay", delayMinutes: 20, delayReason: "Traffic" })
  });
  assert.equal(manualDelay.status, 200);
  assert.equal(manualDelay.json.data.stopState.status, "delayed");

  const manualUndo = await api(`/driver/stops/${area.json.data.id}`, {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ action: "undo" })
  });
  assert.equal(manualUndo.status, 200);
  assert.equal(manualUndo.json.data.stopState.status, "pending");

  const resetRes = await api("/driver/trip/reset", {
    method: "POST",
    token: drvToken
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.json.data.stopStatuses[area.json.data.id].status, "pending");

  // Cross-route sync tampering blocked / skipped
  const badSync = await api("/driver/sync", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({
      events: [{ idempotencyKey: "k-bad-1", type: "stop_status", areaId: "fake-other-route", status: "completed" }]
    })
  });
  assert.equal(badSync.status, 200);
  assert.equal(badSync.json.data.applied.length, 0);
  assert.equal(badSync.json.data.skipped.length, 1);

  // Spoofed image upload rejected
  const badUpload = await api("/resident/overflow-reports", {
    method: "POST",
    body: JSON.stringify({
      areaId: area.json.data.id,
      category: "Overflowing bin",
      severity: "Low",
      description: "Test",
      photo: `data:image/png;base64,${Buffer.from("not-a-real-png").toString("base64")}`
    })
  });
  assert.equal(badUpload.status, 400);

  // Double-booking prevention: second route steals driver & clears first route's driverId
  const route2 = await api("/admin/routes", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({
      name: "Route 2 · East Loop",
      ward: "Ward 2",
      startScheduled: "08:00",
      driverId: drv.json.data.id
    })
  });
  assert.equal(route2.status, 201);
  const allRoutes = await api("/admin/routes", { token: wardToken });
  const r1Check = allRoutes.json.data.find((r) => r.id === route.json.data.id);
  assert.equal(r1Check.driverId, null);

  // Forgot & reset Admin password by email (plus generic non-enumeration response)
  const unknownForgot = await api("/auth/admin/forgot-password", {
    method: "POST",
    body: JSON.stringify({ identifier: "nonexistent@example.com" })
  });
  assert.equal(unknownForgot.status, 200);

  const admForgot = await api("/auth/admin/forgot-password", {
    method: "POST",
    body: JSON.stringify({ identifier: "admin@ward14.gov.in" })
  });
  assert.equal(admForgot.status, 200);
  assert.equal(admForgot.json.data.devOtp, "482910");

  // Reorder route stops check
  const area2 = await api("/admin/areas", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({
      ward: "Ward 1",
      name: "Second Stop Gate",
      street: "2nd Cross",
      routeId: route.json.data.id,
      scheduledTime: "07:45",
      geofenceRadius: 90,
      lat: 12.9312,
      lng: 77.5861
    })
  });
  assert.equal(area2.status, 201);
  const reorder = await api(`/admin/routes/${route.json.data.id}/reorder-stops`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ areaIds: [area2.json.data.id, area.json.data.id] })
  });
  assert.equal(reorder.status, 200);
  assert.equal(reorder.json.data.stops[0].id, area2.json.data.id);
  assert.equal(reorder.json.data.stops[0].order, 1);

  const badCodeReset = await api("/auth/admin/verify-reset-otp", {
    method: "POST",
    body: JSON.stringify({ identifier: "admin@ward14.gov.in", otp: "000000" })
  });
  assert.equal(badCodeReset.status, 401);

  const admVerifyOtp = await api("/auth/admin/verify-reset-otp", {
    method: "POST",
    body: JSON.stringify({ identifier: "admin@ward14.gov.in", otp: "482910" })
  });
  assert.equal(admVerifyOtp.status, 200);
  assert.ok(admVerifyOtp.json.data.resetToken);

  const goodAdmReset = await api("/auth/admin/reset-password", {
    method: "POST",
    body: JSON.stringify({ resetToken: admVerifyOtp.json.data.resetToken, newPassword: "newpassword99" })
  });
  assert.equal(goodAdmReset.status, 200);

  const reuseToken = await api("/auth/admin/reset-password", {
    method: "POST",
    body: JSON.stringify({ resetToken: admVerifyOtp.json.data.resetToken, newPassword: "anotherpassword" })
  });
  assert.equal(reuseToken.status, 401);

  const oldPwLogin = await api("/auth/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@ward14.gov.in", password: "cleanward2026" })
  });
  assert.equal(oldPwLogin.status, 401);

  const newPwLogin = await api("/auth/admin/login", {
    method: "POST",
    body: JSON.stringify({ email: "admin@ward14.gov.in", password: "newpassword99" })
  });
  assert.equal(newPwLogin.status, 200);

  // Forgot → Verify OTP → Reset Driver PIN by registered phone number
  const drvForgot = await api("/auth/driver/forgot-pin", {
    method: "POST",
    body: JSON.stringify({ identifier: "9876500001" })
  });
  assert.equal(drvForgot.status, 200);

  const drvVerifyOtp = await api("/auth/driver/verify-reset-otp", {
    method: "POST",
    body: JSON.stringify({ identifier: "9876500001", otp: "482910" })
  });
  assert.equal(drvVerifyOtp.status, 200);
  assert.ok(drvVerifyOtp.json.data.resetToken);

  const drvReset = await api("/auth/driver/reset-pin", {
    method: "POST",
    body: JSON.stringify({ resetToken: drvVerifyOtp.json.data.resetToken, newPin: "9999" })
  });
  assert.equal(drvReset.status, 200);

  const newPinLogin = await api("/auth/driver/login", {
    method: "POST",
    body: JSON.stringify({ code: "DRV-501", pin: "9999" })
  });
  assert.equal(newPinLogin.status, 200);

  // 10. Clean delete CRUD check + verify deleted driver JWT is immediately revoked
  const delRoute2 = await api(`/admin/routes/${route2.json.data.id}`, { method: "DELETE", token: wardToken });
  assert.equal(delRoute2.status, 200);
  const delArea = await api(`/admin/areas/${area.json.data.id}`, { method: "DELETE", token: wardToken });
  assert.equal(delArea.status, 200);
  const delRoute = await api(`/admin/routes/${route.json.data.id}`, { method: "DELETE", token: wardToken });
  assert.equal(delRoute.status, 200);
  const delDrv = await api(`/admin/drivers/${drv.json.data.id}`, { method: "DELETE", token: wardToken });
  assert.equal(delDrv.status, 200);
  const revokedRes = await api("/driver/me/route", { token: drvToken });
  assert.equal(revokedRes.status, 401);
  const delVeh = await api(`/admin/vehicles/${v2.json.data.id}`, { method: "DELETE", token: wardToken });
  assert.equal(delVeh.status, 200);
});
