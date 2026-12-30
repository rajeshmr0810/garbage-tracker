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
process.env.SMS_PROVIDER = "console";
process.env.RESEND_API_KEY = "";
process.env.FAST2SMS_API_KEY = "";
process.env.REDIS_ENABLED = "false";
process.env.REDIS_URL = "";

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

  // 6. Resident pickup mismatch & direct complaint (NO OTP required)
  const mismatch = await api("/resident/pickup-confirmations", {
    method: "POST",
    body: JSON.stringify({ areaId: area.json.data.id, answer: "no" })
  });
  assert.equal(mismatch.status, 201);
  assert.equal(mismatch.json.data.mismatch, true);

  // Complaint without any OTP / JWT / phone works immediately
  const cmpNoOtp = await api("/resident/complaints", {
    method: "POST",
    body: JSON.stringify({
      areaId: area.json.data.id,
      issueType: "Missed pickup",
      description: "Gate lane was skipped with no OTP."
    })
  });
  assert.equal(cmpNoOtp.status, 201);
  assert.equal(cmpNoOtp.json.data.phone, undefined);

  // Complaint with optional phone (no OTP) masks phone in public list
  const cmpWithPhone = await api("/resident/complaints", {
    method: "POST",
    body: JSON.stringify({
      routeId: route.json.data.id,
      areaName: "Ward 1 · Main Gate",
      ward: "Ward 1",
      phone: "9876543210",
      issueType: "Delayed arrival",
      description: "Truck arrived late on main road."
    })
  });
  assert.equal(cmpWithPhone.status, 201);
  assert.equal(cmpWithPhone.json.data.phoneMasked, "****3210");
  assert.equal(cmpWithPhone.json.data.phone, undefined);

  const publicCmps = await api("/resident/complaints");
  assert.equal(publicCmps.status, 200);
  assert.ok(publicCmps.json.data.length >= 2);
  assert.ok(publicCmps.json.data.every((c) => c.phone === undefined));

  // Admin assigns driver to complaint with no OTP
  const assignedCmp = await api(`/admin/complaints/${cmpNoOtp.json.data.id}`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ status: "Assigned", assignedTo: "Kiran S. (KA-01-G-1001)", assignedDriverId: drv.json.data.id, adminNote: "Go back and pick up missed bag" })
  });
  assert.equal(assignedCmp.status, 200);
  assert.equal(assignedCmp.json.data.status, "Assigned");
  assert.equal(assignedCmp.json.data.assignedDriverId, drv.json.data.id);

  // Driver receives assigned complaint in /driver/me/route and /driver/complaints
  const drvRouteWithCmp = await api("/driver/me/route", { token: drvToken });
  assert.equal(drvRouteWithCmp.status, 200);
  assert.ok(Array.isArray(drvRouteWithCmp.json.data.assignedComplaints));
  assert.ok(drvRouteWithCmp.json.data.assignedComplaints.some((c) => c.id === cmpNoOtp.json.data.id));

  const drvComplaints = await api("/driver/complaints", { token: drvToken });
  assert.equal(drvComplaints.status, 200);
  const foundAssigned = drvComplaints.json.data.find((c) => c.id === cmpNoOtp.json.data.id);
  assert.ok(foundAssigned);
  assert.equal(foundAssigned.status, "Assigned");
  assert.equal(foundAssigned.adminNote, "Go back and pick up missed bag");
  assert.equal(typeof foundAssigned.lat, "number");
  assert.equal(typeof foundAssigned.lng, "number");

  // Driver resolves assigned return-pickup complaint
  const drvResolve = await api(`/driver/complaints/${cmpNoOtp.json.data.id}/resolve`, {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ note: "Returned and collected missed bag" })
  });
  assert.equal(drvResolve.status, 200);
  assert.equal(drvResolve.json.data.status, "Resolved");
  assert.match(drvResolve.json.data.adminNote, /Returned and collected missed bag/);

  const cmp = cmpNoOtp;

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
  assert.match(csv.text, /Ward 1 · Main Gate/);

  // Driver PATCH vehicleId syncs route vehicleId
  const patchDrvVeh = await api(`/admin/drivers/${drv.json.data.id}`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ vehicleId: v1.json.data.id })
  });
  assert.equal(patchDrvVeh.status, 200);
  const routeCheckAfterDrvPatch = await api("/admin/routes", { token: wardToken });
  const patchedRouteObj = routeCheckAfterDrvPatch.json.data.find((r) => r.id === route.json.data.id);
  assert.equal(patchedRouteObj.vehicleId, v1.json.data.id);

  // Long ward label (>80 chars) works on PATCH route and POST notice
  const longWard = "Ward 29 · Jannapura Extension Near Main Bus Stand (Bhadravathi Municipal Corporation, Shivamogga)";
  assert.ok(longWard.length > 80);
  const longNotice = await api("/admin/notices", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ type: "alert", ward: longWard, title: "Long ward test", message: "Testing >80 char ward name." })
  });
  assert.equal(longNotice.status, 201);
  await api(`/admin/notices/${longNotice.json.data.id}`, { method: "DELETE", token: seniorToken });

  // 9. Stop complete / delay / undo / reset / spoofed upload / double-book / deleted-token security checks
  const manualDone = await api(`/driver/stops/${area.json.data.id}`, {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ action: "complete", qrCode: "STOP-QR-01" })
  });
  assert.equal(manualDone.status, 200);
  assert.equal(manualDone.json.data.stopState.status, "completed");
  assert.equal(manualDone.json.data.stopState.qrCode, "STOP-QR-01");

  const roadBlock = await api("/driver/road-blocks", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({ areaId: area.json.data.id, severity: "High", reason: "Fallen tree blocking street" })
  });
  assert.equal(roadBlock.status, 201);
  assert.equal(roadBlock.json.data.status, "Open");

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

  // 9b. Self-service profile & password/PIN update checks
  const badAdmProfile = await api("/auth/admin/profile", {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ currentPassword: "wrongpassword", newPassword: "evennewerpassword" })
  });
  assert.equal(badAdmProfile.status, 401);

  const okAdmProfile = await api("/auth/admin/profile", {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ name: "Ward Admin Updated" })
  });
  assert.equal(okAdmProfile.status, 200);
  assert.equal(okAdmProfile.json.data.name, "Ward Admin Updated");

  const badDrvProfile = await api("/auth/driver/profile", {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ currentPin: "0000", newPin: "5555" })
  });
  assert.equal(badDrvProfile.status, 401);

  const okDrvProfile = await api("/auth/driver/profile", {
    method: "PATCH",
    token: drvToken,
    body: JSON.stringify({ name: "Test Driver Updated" })
  });
  assert.equal(okDrvProfile.status, 200);
  assert.equal(okDrvProfile.json.data.name, "Test Driver Updated");

  // 9c. Waste Sorting Guide, Bulk Pickups, AI Triage, Green Points & Monthly CSV
  const guideRes = await api("/waste-guide?q=battery");
  assert.equal(guideRes.status, 200);
  assert.ok(guideRes.json.data.length >= 1);
  assert.match(guideRes.json.data[0].item.toLowerCase(), /batter/);

  const bulkCreate = await api("/resident/bulk-pickups", {
    method: "POST",
    body: JSON.stringify({
      areaId: area.json.data.id,
      itemType: "Furniture",
      preferredDate: "2026-12-30",
      description: "Old wooden sofa near gate",
      phone: "9876543210"
    })
  });
  assert.equal(bulkCreate.status, 201);

  const bulkList = await api("/resident/bulk-pickups");
  assert.equal(bulkList.status, 200);
  assert.ok(bulkList.json.data.some((b) => b.id === bulkCreate.json.data.id));

  const bulkUpdate = await api(`/admin/bulk-pickups/${bulkCreate.json.data.id}`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ status: "Scheduled" })
  });
  assert.equal(bulkUpdate.status, 200);
  assert.equal(bulkUpdate.json.data.status, "Scheduled");

  const ovfCreate = await api("/resident/overflow-reports", {
    method: "POST",
    body: JSON.stringify({
      areaId: area.json.data.id,
      category: "Overflowing bin",
      severity: "Medium",
      description: "Bin full near corner shop",
      reporterPhone: "9876543210"
    })
  });
  assert.equal(ovfCreate.status, 201);
  assert.equal(ovfCreate.json.data.aiTriage.status, "manual_review");

  const ovfResolve1 = await api(`/admin/overflow-reports/${ovfCreate.json.data.id}`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ status: "Resolved" })
  });
  assert.equal(ovfResolve1.status, 200);
  assert.equal(ovfResolve1.json.rewarded, true);

  // Anti-duplicate check: resolving again must not re-award
  const ovfResolve2 = await api(`/admin/overflow-reports/${ovfCreate.json.data.id}`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ status: "Resolved" })
  });
  assert.equal(ovfResolve2.status, 200);
  assert.equal(ovfResolve2.json.rewarded, false);

  const gpRes = await api("/resident/green-points?phone=9876543210");
  assert.equal(gpRes.status, 200);
  assert.equal(gpRes.json.data.totalPoints, 25);

  const award1 = await api("/admin/green-points/award", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({
      phone: "9876543210",
      points: 30,
      sourceType: "cleanliness_drive",
      sourceId: "DRIVE-01",
      note: "Weekend park cleanup"
    })
  });
  assert.equal(award1.status, 201);

  const awardDup = await api("/admin/green-points/award", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({
      phone: "9876543210",
      points: 30,
      sourceType: "cleanliness_drive",
      sourceId: "DRIVE-01",
      note: "Duplicate attempt"
    })
  });
  assert.equal(awardDup.status, 409);

  const monthlyCsv = await api("/admin/exports/monthly-report.csv", { token: wardToken });
  assert.equal(monthlyCsv.status, 200);
  assert.match(monthlyCsv.text, /Ward/);

  // 9d. AI Automation across Resident, Driver & Admin portals
  const aiStatus = await api("/ai/status");
  assert.equal(aiStatus.status, 200);
  assert.equal(aiStatus.json.data.builtInEngine, true);

  const aiClassify = await api("/ai/classify-complaint", {
    method: "POST",
    body: JSON.stringify({
      areaId: area.json.data.id,
      description: "Garbage spilled on the road near school causing bad smell and urgent health risk."
    })
  });
  assert.equal(aiClassify.status, 200);
  assert.equal(aiClassify.json.data.suggestedIssueType, "Waste spilled during loading");
  assert.equal(aiClassify.json.data.priority, "High");

  const aiWaste = await api("/ai/waste-chat", {
    method: "POST",
    body: JSON.stringify({ question: "Where do I throw old batteries?" })
  });
  assert.equal(aiWaste.status, 200);
  assert.ok(aiWaste.json.data.answer.length > 10);

  const drvBrief = await api("/ai/driver/briefing", { token: drvToken });
  assert.equal(drvBrief.status, 200);
  assert.ok(Array.isArray(drvBrief.json.data.tips));

  const drvDelay = await api("/ai/driver/suggest-delay", {
    method: "POST",
    token: drvToken,
    body: JSON.stringify({ note: "tyre puncture on main road" })
  });
  assert.equal(drvDelay.status, 200);
  assert.equal(drvDelay.json.data.reason, "Vehicle mechanical issue");

  const drvOpt = await api("/ai/driver/optimize-route", { method: "POST", token: drvToken });
  assert.equal(drvOpt.status, 200);

  const admInsights = await api("/ai/admin/insights", { token: wardToken });
  assert.equal(admInsights.status, 200);
  assert.equal(typeof admInsights.json.data.healthScore, "number");

  const admDraftNotice = await api("/ai/admin/draft-notice", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ type: "delay", ward: "Ward 1", topic: "heavy rain" })
  });
  assert.equal(admDraftNotice.status, 200);
  assert.ok(admDraftNotice.json.data.title && admDraftNotice.json.data.message);

  const admDraftReply = await api("/ai/admin/draft-complaint-reply", {
    method: "POST",
    token: wardToken,
    body: JSON.stringify({ complaintId: cmpNoOtp.json.data.id, status: "Resolved" })
  });
  assert.equal(admDraftReply.status, 200);
  assert.ok(admDraftReply.json.data.note.includes("Resolved"));

  const admAutoAssign = await api("/ai/admin/auto-assign-complaints", {
    method: "POST",
    token: wardToken
  });
  assert.equal(admAutoAssign.status, 200);

  const admSetting = await api("/ai/admin/settings", {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ autoAssignComplaints: false })
  });
  assert.equal(admSetting.status, 200);
  assert.equal(admSetting.json.data.autoAssignComplaints, false);

  const admOpt = await api(`/ai/admin/optimize-route/${route.json.data.id}`, {
    method: "POST",
    token: wardToken
  });
  assert.equal(admOpt.status, 200);
  assert.ok(admOpt.json.data.orderedStops.length >= 2);

  // 9e. Admin Vehicle From → To assignment
  const badAssign = await api(`/admin/vehicles/${v1.json.data.id}/assignment`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({ origin: { name: "Depot" } })
  });
  assert.equal(badAssign.status, 400);

  const okAssign = await api(`/admin/vehicles/${v1.json.data.id}/assignment`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({
      routeId: route.json.data.id,
      origin: { name: "Municipal Depot", lat: 12.9281, lng: 77.5801 },
      destination: { name: "Central Dump Yard", lat: 12.9365, lng: 77.5902 },
      startScheduled: "07:15"
    })
  });
  assert.equal(okAssign.status, 200);
  assert.equal(okAssign.json.data.route.origin.name, "Municipal Depot");
  assert.equal(okAssign.json.data.route.destination.name, "Central Dump Yard");
  assert.equal(okAssign.json.data.vehicle.assignedRouteId, route.json.data.id);

  // Driver end point assignment syncs to driver and linked route
  const drvEndPt = await api(`/admin/drivers/${drv.json.data.id}`, {
    method: "PATCH",
    token: wardToken,
    body: JSON.stringify({
      routeId: route.json.data.id,
      origin: { name: "Ward 1 Gate", lat: 12.929, lng: 77.581 },
      destination: { name: "North Transfer Station", lat: 12.941, lng: 77.595 }
    })
  });
  assert.equal(drvEndPt.status, 200);
  assert.equal(drvEndPt.json.data.destination.name, "North Transfer Station");
  const drvMeAfterEndPt = await api("/driver/me/route", { token: drvToken });
  assert.equal(drvMeAfterEndPt.status, 200);
  assert.equal(drvMeAfterEndPt.json.data.driver.destination.name, "North Transfer Station");
  assert.equal(drvMeAfterEndPt.json.data.route.destination.name, "North Transfer Station");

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
