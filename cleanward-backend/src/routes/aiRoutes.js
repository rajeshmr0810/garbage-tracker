import { Router } from "express";
import { store } from "../db/store.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { optionalString, requireString } from "../utils/validate.js";
import { requireAdmin, requireDriver } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { appendAudit } from "../services/auditService.js";
import { enrichComplaintWithSla } from "../services/slaService.js";
import { getRouteStops } from "../services/etaService.js";
import { delCachePrefix } from "../cache/redisClient.js";
import { emitEvent } from "../realtime/socket.js";
import { maskPhone } from "../utils/crypto.js";
import {
  answerWasteQuestion,
  buildAdminInsights,
  buildDriverBriefing,
  classifyComplaint,
  draftComplaintReply,
  draftPublicNotice,
  findBestDriverForComplaint,
  getAiCapabilitiesStatus,
  optimizeRouteStops,
  suggestDriverDelay
} from "../services/aiAutomationService.js";

const router = Router();
const aiLimiter = rateLimit({ windowMs: 60_000, max: 60, keyPrefix: "ai" });

// ── Public AI Status & Resident Automation ────────────────
router.get("/status", (_req, res) => {
  res.json({ ok: true, data: getAiCapabilitiesStatus() });
});

router.post(
  "/classify-complaint",
  aiLimiter,
  asyncHandler(async (req, res) => {
    const description = optionalString(req.body?.description, 1000);
    const issueType = optionalString(req.body?.issueType, 80);
    const areaId = optionalString(req.body?.areaId, 40);
    const routeId = optionalString(req.body?.routeId, 40);
    const ward = optionalString(req.body?.ward, 160);

    const result = classifyComplaint(store.getState(), {
      description,
      issueType,
      areaId,
      routeId,
      ward
    });
    res.json({ ok: true, data: result });
  })
);

router.post(
  "/waste-chat",
  aiLimiter,
  asyncHandler(async (req, res) => {
    const question = requireString(req.body?.question, "Question", { min: 2, max: 400 });
    const result = await answerWasteQuestion(question);
    res.json({ ok: true, data: result });
  })
);

// ── Driver AI Automation ──────────────────────────────────
router.get(
  "/driver/briefing",
  ...requireDriver,
  asyncHandler(async (req, res) => {
    const briefing = buildDriverBriefing(store.getState(), req.user.sub, Date.now());
    if (!briefing) throw new AppError(404, "Driver not found.", "NOT_FOUND");
    res.json({ ok: true, data: briefing });
  })
);

router.post(
  "/driver/optimize-route",
  ...requireDriver,
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const driver = state.drivers.find((d) => d.id === req.user.sub && d.active !== false);
    if (!driver) throw new AppError(401, "Driver not found or inactive.", "INVALID_TOKEN");
    const route =
      state.routes.find((r) => r.driverId === driver.id) ||
      state.routes.find((r) => r.id === driver.routeId);
    if (!route) throw new AppError(400, "No route assigned to this driver.", "NO_ROUTE");

    const trip = state.trips?.[route.id] || {};
    const stops = getRouteStops(state.areas, route.id);
    const pendingStops = stops.filter((s) => (trip.stopStatuses?.[s.id]?.status || "pending") === "pending");
    const startCoords =
      req.body?.lat != null && req.body?.lng != null
        ? { lat: Number(req.body.lat), lng: Number(req.body.lng) }
        : trip.lastLat != null && trip.lastLng != null
        ? { lat: Number(trip.lastLat), lng: Number(trip.lastLng) }
        : null;

    const result = optimizeRouteStops(pendingStops, startCoords);
    res.json({ ok: true, data: { routeId: route.id, routeName: route.name, ...result } });
  })
);

router.post(
  "/driver/suggest-delay",
  ...requireDriver,
  asyncHandler(async (req, res) => {
    const note = optionalString(req.body?.note, 400);
    res.json({ ok: true, data: suggestDriverDelay(note) });
  })
);

// ── Admin AI Automation ───────────────────────────────────
router.get(
  "/admin/insights",
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    const insights = buildAdminInsights(store.getState(), Date.now());
    res.json({ ok: true, data: insights });
  })
);

router.patch(
  "/admin/settings",
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const enabled = Boolean(req.body?.autoAssignComplaints);
    const auditEntry = store.mutate((state) => {
      if (!state.settings) state.settings = {};
      state.settings.autoAssignComplaints = enabled;
      return appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Complaint",
        target: "AI Auto-Dispatcher",
        detail: `Turned AI complaint auto-assignment ${enabled ? "ON" : "OFF"}`
      });
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: { autoAssignComplaints: enabled } });
  })
);

router.post(
  "/admin/auto-assign-complaints",
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const { updated, auditEntry } = store.mutate((state) => {
      const candidates = state.complaints.filter(
        (c) => !["Resolved", "Rejected"].includes(c.status) && !c.assignedTo
      );
      const assignedList = [];
      for (const cmp of candidates) {
        const best = findBestDriverForComplaint(state, {
          areaId: cmp.areaId,
          routeId: cmp.routeId,
          ward: cmp.ward
        });
        if (!best) break;
        cmp.assignedTo = best.label;
        cmp.assignedDriverId = best.driver.id;
        cmp.status = "Assigned";
        if (!cmp.adminNote) {
          cmp.adminNote = `Auto-assigned by AI Dispatcher (${best.reason}).`;
        }
        cmp.aiTriage = {
          ...(cmp.aiTriage || {}),
          autoAssigned: true,
          assignReason: best.reason
        };
        cmp.updatedAt = Date.now();
        const area = cmp.areaId ? state.areas.find((a) => a.id === cmp.areaId) : null;
        assignedList.push({
          ...enrichComplaintWithSla(cmp),
          _driverId: best.driver.id,
          _lat: area?.lat ?? null,
          _lng: area?.lng ?? null,
          _street: area?.street || ""
        });
      }

      const entry = assignedList.length
        ? appendAudit(state, {
            actor: `${req.user.email} (AI Auto-Assign)`,
            role: req.user.role,
            category: "Complaint",
            target: `${assignedList.length} complaint(s)`,
            detail: `AI auto-assigned: ${assignedList.map((c) => `${c.id} → ${c.assignedTo}`).join(", ").slice(0, 300)}`
          })
        : null;

      return { updated: assignedList, auditEntry: entry };
    });

    for (const rawCmp of updated) {
      const { _driverId, _lat, _lng, _street, ...cmp } = rawCmp;
      emitEvent("complaint:updated", cmp, ["admin"]);
      if (cmp.ward) {
        const { phone, ...publicCmp } = cmp;
        emitEvent("complaint:updated", { ...publicCmp, phoneMasked: phone ? maskPhone(phone) : "" }, [`ward:${cmp.ward}`]);
      }
      if (_driverId) {
        emitEvent(
          "driver:complaint_assigned",
          { ...cmp, lat: _lat, lng: _lng, street: _street, assignedAt: Date.now() },
          [`driver:${_driverId}`]
        );
      }
    }
    if (auditEntry) emitEvent("audit:entry", auditEntry, ["admin"]);

    res.json({
      ok: true,
      data: {
        assignedCount: updated.length,
        complaints: updated.map(({ _driverId, _lat, _lng, _street, ...rest }) => rest)
      }
    });
  })
);

router.post(
  "/admin/optimize-route/:routeId",
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const { route, result, auditEntry } = store.mutate((state) => {
      const targetRoute = state.routes.find((r) => r.id === req.params.routeId);
      if (!targetRoute) throw new AppError(404, "Route not found.", "NOT_FOUND");
      const stops = getRouteStops(state.areas, targetRoute.id);
      if (stops.length < 2) {
        throw new AppError(400, "At least 2 stops are required to optimize a route.", "VALIDATION_ERROR");
      }
      const opt = optimizeRouteStops(stops);
      if (opt.changed) {
        opt.orderedStops.forEach((s, idx) => {
          const real = state.areas.find((a) => a.id === s.id);
          if (real) real.order = idx + 1;
        });
      }
      const entry = appendAudit(state, {
        actor: `${req.user.email} (AI Optimizer)`,
        role: req.user.role,
        category: "Route",
        target: targetRoute.name,
        detail: opt.changed
          ? `Optimized ${opt.orderedStops.length} stops (saved ~${opt.savedKm} km / ~${opt.savedMinutes} min)`
          : `Checked ${opt.orderedStops.length} stops — already optimal order`
      });
      return { route: targetRoute, result: opt, auditEntry: entry };
    });

    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
    emitEvent("audit:entry", auditEntry, ["admin"]);

    res.json({ ok: true, data: { routeId: route.id, routeName: route.name, ...result } });
  })
);

router.post(
  "/admin/draft-notice",
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const type = optionalString(req.body?.type, 20) || "delay";
    const ward = optionalString(req.body?.ward, 160) || "All Wards";
    const topic = optionalString(req.body?.topic, 300) || "";
    const routeId = optionalString(req.body?.routeId, 40) || "";

    const draft = await draftPublicNotice(store.getState(), { type, ward, topic, routeId });
    res.json({ ok: true, data: draft });
  })
);

router.post(
  "/admin/draft-complaint-reply",
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const complaintId = optionalString(req.body?.complaintId, 40);
    const state = store.getState();
    const complaint = complaintId
      ? state.complaints.find((c) => c.id === complaintId)
      : {
          id: "CMP",
          issueType: optionalString(req.body?.issueType, 80) || "Missed pickup",
          areaName: optionalString(req.body?.areaName, 160) || "",
          ward: optionalString(req.body?.ward, 160) || "",
          description: optionalString(req.body?.description, 600) || "",
          status: optionalString(req.body?.status, 40) || "Open",
          assignedTo: optionalString(req.body?.assignedTo, 160) || ""
        };
    if (complaintId && !complaint) {
      throw new AppError(404, "Complaint not found.", "NOT_FOUND");
    }

    const draft = await draftComplaintReply(complaint, {
      status: optionalString(req.body?.status, 40) || undefined,
      assignedTo: optionalString(req.body?.assignedTo, 160) || undefined
    });
    res.json({ ok: true, data: draft });
  })
);

export default router;
