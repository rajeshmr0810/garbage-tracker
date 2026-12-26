import { Router } from "express";
import { store } from "../db/store.js";
import { defaultWeek } from "../db/seedData.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { todayISO } from "../utils/crypto.js";
import {
  clampGeofenceRadius,
  optionalString,
  requireEnum,
  requireString,
  validateLatLng,
  validateTimeHHMM
} from "../utils/validate.js";
import { requireAdmin, requireSeniorOfficer } from "../middleware/auth.js";
import { getRouteStops, getTruckCoords, isTripStale } from "../services/etaService.js";
import {
  computeSlaSummary,
  enrichComplaintWithSla,
  sortComplaintsBySla
} from "../services/slaService.js";
import { appendAudit, queryAuditLog } from "../services/auditService.js";
import {
  buildAuditCsv,
  buildComplaintsCsv,
  buildOverflowCsv
} from "../services/csvService.js";
import { dispatchPushAlert } from "../services/pushService.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();

// All admin routes require Ward Admin or Senior Officer JWT
router.use(...requireAdmin);

// ── Live Fleet Monitor Overview ───────────────────────────
router.get(
  "/monitor",
  asyncHandler(async (_req, res) => {
    const state = store.getState();
    const nowMs = Date.now();
    const slaSummary = computeSlaSummary(state.complaints, nowMs);
    const routes = state.routes.map((r) => {
      const trip = state.trips[r.id];
      const stops = getRouteStops(state.areas, r.id);
      const completed = stops.filter((s) => trip?.stopStatuses?.[s.id]?.status === "completed").length;
      const delayed = stops.filter((s) => trip?.stopStatuses?.[s.id]?.status === "delayed").length;
      const driver = state.drivers.find((d) => d.id === r.driverId);
      const vehicle = state.vehicles.find((v) => v.id === r.vehicleId);
      return {
        ...r,
        driver: driver ? { id: driver.id, code: driver.code, name: driver.name, phone: driver.phone } : null,
        vehicle,
        truckCoords: getTruckCoords(state.areas, state.trips, r.id),
        stats: { totalStops: stops.length, completed, delayed },
        trip: trip ? { ...trip, stale: isTripStale(trip, nowMs) } : null
      };
    });

    const staleRoutes = routes.filter((r) => r.trip?.stale);
    const mismatches = (state.pickupConfirmations || []).filter((pc) => pc.mismatch);
    const openVehicleIssues = state.vehicleIssues.filter((vi) => vi.status === "Open");

    res.json({
      ok: true,
      data: {
        summary: {
          activeTrips: routes.filter((r) => r.trip?.active).length,
          staleTrips: staleRoutes.length,
          openComplaints: slaSummary.open,
          overdueComplaints: slaSummary.overdue,
          mismatchesCount: mismatches.length,
          openVehicleIssues: openVehicleIssues.length,
          openOverflowReports: state.overflowReports.filter((o) => o.status === "Open").length
        },
        routes,
        mismatches,
        openVehicleIssues,
        backupLogs: state.backupLogs.slice(0, 20),
        serverTimeMs: nowMs
      }
    });
  })
);

// ── Complaints & SLA (Overdue-First Sorting) ──────────────
router.get(
  "/complaints",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const nowMs = Date.now();
    const { status } = req.query;

    const filtered = state.complaints.filter((c) => {
      if (!status || status === "All") return true;
      if (status === "Overdue") return !["Resolved", "Rejected"].includes(c.status) && enrichComplaintWithSla(c, nowMs).sla.overdue;
      return c.status === status;
    });

    const sorted = sortComplaintsBySla(filtered, nowMs).map((c) => enrichComplaintWithSla(c, nowMs));
    res.json({
      ok: true,
      data: sorted,
      meta: computeSlaSummary(state.complaints, nowMs)
    });
  })
);

router.patch(
  "/complaints/:id",
  asyncHandler(async (req, res) => {
    const status = req.body?.status
      ? requireEnum(req.body.status, ["Open", "Assigned", "Resolved", "Rejected"], "status")
      : undefined;
    const assignedTo = req.body?.assignedTo != null ? optionalString(req.body.assignedTo, 160) : undefined;
    const adminNote = req.body?.adminNote != null ? optionalString(req.body.adminNote, 600) : undefined;
    const rejectReason = req.body?.rejectReason != null ? optionalString(req.body.rejectReason, 300) : undefined;

    const { complaint, auditEntry } = store.mutate((state) => {
      const target = state.complaints.find((c) => c.id === req.params.id);
      if (!target) throw new AppError(404, "Complaint not found.", "NOT_FOUND");

      if (status !== undefined) target.status = status;
      if (assignedTo !== undefined) target.assignedTo = assignedTo;
      if (adminNote !== undefined) target.adminNote = adminNote;
      if (rejectReason !== undefined || target.status !== "Rejected") {
        target.rejectReason = target.status === "Rejected" ? rejectReason || target.rejectReason : "";
      }
      target.updatedAt = Date.now();

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Complaint",
        target: target.id,
        detail: `Updated status to ${target.status}${target.assignedTo ? ` · Assigned: ${target.assignedTo}` : ""}`
      });

      return { complaint: enrichComplaintWithSla(target), auditEntry: audit };
    });

    emitEvent("complaint:updated", complaint, ["admin"]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: complaint });
  })
);

// Senior Officer Exclusive: Escalate overdue SLA complaint
router.post(
  "/complaints/:id/escalate",
  ...requireSeniorOfficer,
  asyncHandler(async (req, res) => {
    const { complaint, auditEntry } = store.mutate((state) => {
      const target = state.complaints.find((c) => c.id === req.params.id);
      if (!target) throw new AppError(404, "Complaint not found.", "NOT_FOUND");

      target.escalated = true;
      target.adminNote = target.adminNote
        ? `${target.adminNote} · [Escalated by Senior Officer]`
        : "Escalated by Senior Officer for immediate priority clearing.";
      target.updatedAt = Date.now();

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Complaint",
        target: target.id,
        detail: "Escalated overdue SLA complaint to priority dispatch"
      });

      return { complaint: enrichComplaintWithSla(target), auditEntry: audit };
    });

    emitEvent("complaint:escalated", complaint, ["admin"]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: complaint });
  })
);

// ── Backup Vehicle Assignment & Fleet Management ──────────
router.post(
  "/routes/:routeId/backup",
  asyncHandler(async (req, res) => {
    const vehicleId = requireString(req.body?.vehicleId, "vehicleId", { min: 1, max: 40 });
    const reason = requireString(req.body?.reason, "Reason", { min: 3, max: 300 });

    const result = store.mutate((state) => {
      const route = state.routes.find((r) => r.id === req.params.routeId);
      if (!route) throw new AppError(404, "Route not found.", "NOT_FOUND");
      const oldV = state.vehicles.find((v) => v.id === route.vehicleId);
      const newV = state.vehicles.find((v) => v.id === vehicleId);
      if (!newV) throw new AppError(404, "Selected backup vehicle not found.", "NOT_FOUND");
      if (oldV?.id === newV.id) {
        throw new AppError(400, "Backup vehicle must differ from the currently assigned vehicle.", "VALIDATION_ERROR");
      }

      route.vehicleId = newV.id;
      if (oldV) {
        oldV.assignedRouteId = null;
        if (oldV.status !== "breakdown") oldV.status = "maintenance";
      }
      newV.assignedRouteId = route.id;
      newV.status = "active";
      newV.backupFor = oldV?.reg || "primary";

      const driver = state.drivers.find((d) => d.id === route.driverId);
      if (driver) driver.vehicleId = newV.id;

      const now = Date.now();
      const backupLog = {
        at: now,
        routeId: route.id,
        oldVehicle: oldV?.reg || "—",
        newVehicle: newV.reg,
        reason,
        assignedBy: req.user.email,
        text: `${route.name}: ${oldV?.reg || "—"} → ${newV.reg} (${reason})`
      };
      state.backupLogs.unshift(backupLog);

      const notice = {
        id: `n-${now}`,
        type: "delay",
        ward: route.ward,
        title: `Backup Vehicle Assigned on ${route.name}`,
        message: `Now served by ${newV.reg}. ${reason}.`,
        active: true,
        createdBy: req.user.email,
        createdAt: now
      };
      state.notices.unshift(notice);

      const auditEntry = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Route",
        target: route.name,
        detail: `Reassigned vehicle ${oldV?.reg || "—"} → ${newV.reg} (${reason})`
      });

      return { route, oldV, newV, backupLog, notice, auditEntry };
    });

    emitEvent("vehicle:backup_assigned", result.backupLog, ["admin", `ward:${result.route.ward}`]);
    emitEvent("notice:published", result.notice, [`ward:${result.notice.ward}`]);
    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    await dispatchPushAlert(store.getState(), {
      type: "delay",
      ward: result.route.ward,
      title: result.notice.title,
      body: result.notice.message
    });

    res.json({ ok: true, data: result.backupLog });
  })
);

router.get(
  "/vehicles",
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: store.getState().vehicles });
  })
);

router.post(
  "/vehicles",
  asyncHandler(async (req, res) => {
    const reg = requireString(req.body?.reg, "Registration number", { min: 4, max: 32 }).toUpperCase();
    const type = requireString(req.body?.type, "Vehicle type", { min: 2, max: 80 });
    const status = requireEnum(req.body?.status || "standby", ["standby", "active", "maintenance"], "status");

    const { vehicle, auditEntry } = store.mutate((state) => {
      if (state.vehicles.some((v) => v.reg.toUpperCase() === reg)) {
        throw new AppError(409, `Vehicle ${reg} already exists.`, "CONFLICT");
      }
      const item = {
        id: `v${Date.now()}`,
        reg,
        type,
        status,
        fuel: Number(req.body?.fuel ?? 90),
        assignedRouteId: null,
        backupFor: null
      };
      state.vehicles.push(item);

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Vehicle",
        target: reg,
        detail: `Added fleet vehicle (${type}, ${status})`
      });
      return { vehicle: item, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.status(201).json({ ok: true, data: vehicle });
  })
);

router.patch(
  "/vehicle-issues/:id/resolve",
  asyncHandler(async (req, res) => {
    const { issue, auditEntry } = store.mutate((state) => {
      const target = state.vehicleIssues.find((v) => v.id === req.params.id);
      if (!target) throw new AppError(404, "Vehicle issue not found.", "NOT_FOUND");
      target.status = "Resolved";
      target.resolvedAt = Date.now();
      const veh = state.vehicles.find((v) => v.id === target.vehicleId);
      if (veh && veh.status === "breakdown") {
        veh.status = veh.assignedRouteId ? "active" : "standby";
      }
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Vehicle",
        target: target.id,
        detail: `Resolved vehicle issue (${target.category})`
      });
      return { issue: target, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: issue });
  })
);

// ── Overflow Report Management ────────────────────────────
router.patch(
  "/overflow-reports/:id",
  asyncHandler(async (req, res) => {
    const status = requireEnum(req.body?.status, ["Open", "Assigned", "Resolved", "Rejected"], "status");
    const { report, auditEntry } = store.mutate((state) => {
      const target = state.overflowReports.find((r) => r.id === req.params.id);
      if (!target) throw new AppError(404, "Overflow report not found.", "NOT_FOUND");
      target.status = status;
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Overflow",
        target: target.id,
        detail: `Updated overflow report status to ${status}`
      });
      return { report: target, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: report });
  })
);

// ── Areas, Schedules & Configurable Geofence Zones (40–300m) ──
router.post(
  "/areas",
  asyncHandler(async (req, res) => {
    const ward = requireString(req.body?.ward, "Ward", { min: 2, max: 80 });
    const name = requireString(req.body?.name, "Locality name", { min: 2, max: 140 });
    const street = requireString(req.body?.street, "Street", { min: 2, max: 180 });
    const routeId = requireString(req.body?.routeId, "routeId", { min: 1, max: 40 });
    const scheduledTime = validateTimeHHMM(req.body?.scheduledTime);
    const geofenceRadius = clampGeofenceRadius(req.body?.geofenceRadius ?? 100);
    const coords =
      req.body?.lat != null && req.body?.lng != null
        ? validateLatLng(req.body.lat, req.body.lng)
        : { lat: 12.931 + Math.random() * 0.01, lng: 77.575 + Math.random() * 0.015 };

    const { area, auditEntry } = store.mutate((state) => {
      const route = state.routes.find((r) => r.id === routeId);
      if (!route) throw new AppError(404, "Route not found.", "NOT_FOUND");

      const id = `a${Date.now()}`;
      const newArea = {
        id,
        ward,
        name,
        street,
        households: Number(req.body?.households ?? 190),
        routeId,
        order: getRouteStops(state.areas, routeId).length + 1,
        scheduledTime,
        geofenceRadius,
        x: Number(req.body?.x ?? 180 + Math.floor(Math.random() * 340)),
        y: Number(req.body?.y ?? 90 + Math.floor(Math.random() * 200)),
        lat: coords.lat,
        lng: coords.lng
      };
      state.areas.push(newArea);
      state.weeklySchedule[id] = defaultWeek(scheduledTime);
      if (state.trips[routeId]) {
        state.trips[routeId].stopStatuses[id] = {
          status: "pending",
          completedAt: null,
          note: "",
          autoCompleted: false,
          needsConfirmation: false
        };
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Schedule",
        target: `${ward} · ${name}`,
        detail: `Created area (${scheduledTime}, ${geofenceRadius}m geofence)`
      });
      return { area: newArea, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.status(201).json({ ok: true, data: area });
  })
);

router.patch(
  "/areas/:areaId",
  asyncHandler(async (req, res) => {
    const scheduledTime =
      req.body?.scheduledTime != null ? validateTimeHHMM(req.body.scheduledTime) : undefined;
    const geofenceRadius =
      req.body?.geofenceRadius != null ? clampGeofenceRadius(req.body.geofenceRadius) : undefined;

    const { area, auditEntry } = store.mutate((state) => {
      const target = state.areas.find((a) => a.id === req.params.areaId);
      if (!target) throw new AppError(404, "Area not found.", "NOT_FOUND");

      if (scheduledTime !== undefined) {
        target.scheduledTime = scheduledTime;
        state.weeklySchedule[target.id] = (
          state.weeklySchedule[target.id] || defaultWeek(scheduledTime)
        ).map((day) => (day.time === "—" ? day : { ...day, time: scheduledTime }));
      }
      if (geofenceRadius !== undefined) {
        target.geofenceRadius = geofenceRadius;
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Schedule",
        target: `${target.ward} · ${target.name}`,
        detail: `Updated time to ${target.scheduledTime} and geofence radius to ${target.geofenceRadius}m`
      });
      return { area: target, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: area });
  })
);

router.patch(
  "/settings/geofence",
  asyncHandler(async (req, res) => {
    const enabled = Boolean(req.body?.geofenceAutoComplete);
    const auditEntry = store.mutate((state) => {
      state.settings.geofenceAutoComplete = enabled;
      return appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Schedule",
        target: "Global Geofence Engine",
        detail: `Turned geofence auto-complete ${enabled ? "ON" : "OFF"}`
      });
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: { geofenceAutoComplete: enabled } });
  })
);

// ── Notices (Ward Admin: create/toggle; Senior Officer: delete) ──
router.get(
  "/notices",
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: store.getState().notices });
  })
);

router.post(
  "/notices",
  asyncHandler(async (req, res) => {
    const type = requireEnum(req.body?.type, ["delay", "holiday", "alert"], "type");
    const ward = requireString(req.body?.ward, "Ward", { min: 2, max: 80 });
    const title = requireString(req.body?.title, "Title", { min: 3, max: 200 });
    const message = requireString(req.body?.message, "Message", { min: 3, max: 1000 });

    const { notice, auditEntry } = store.mutate((state) => {
      const id = `n-${Date.now()}`;
      const item = {
        id,
        type,
        ward,
        title,
        message,
        active: true,
        createdBy: req.user.email,
        createdAt: Date.now()
      };
      state.notices.unshift(item);

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Notice",
        target: `${id} · ${ward}`,
        detail: `Published ${type}: "${title}"`
      });
      return { notice: item, auditEntry: audit };
    });

    emitEvent("notice:published", notice, ["admin", `ward:${ward}`]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await dispatchPushAlert(store.getState(), {
      type: type === "holiday" ? "holiday" : "delay",
      ward,
      title,
      body: message
    });

    res.status(201).json({ ok: true, data: notice });
  })
);

router.patch(
  "/notices/:id",
  asyncHandler(async (req, res) => {
    const { notice, auditEntry } = store.mutate((state) => {
      const target = state.notices.find((n) => n.id === req.params.id);
      if (!target) throw new AppError(404, "Notice not found.", "NOT_FOUND");
      if (req.body?.active != null) target.active = Boolean(req.body.active);
      if (req.body?.title != null) target.title = requireString(req.body.title, "Title", { min: 3, max: 200 });
      if (req.body?.message != null) target.message = requireString(req.body.message, "Message", { min: 3, max: 1000 });

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Notice",
        target: `${target.id} · ${target.ward}`,
        detail: `${target.active ? "Activated" : "Paused"} notice "${target.title}"`
      });
      return { notice: target, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: notice });
  })
);

// Senior Officer Exclusive: Delete notice permanently
router.delete(
  "/notices/:id",
  ...requireSeniorOfficer,
  asyncHandler(async (req, res) => {
    const { deleted, auditEntry } = store.mutate((state) => {
      const idx = state.notices.findIndex((n) => n.id === req.params.id);
      if (idx === -1) throw new AppError(404, "Notice not found.", "NOT_FOUND");
      const [removed] = state.notices.splice(idx, 1);

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Notice",
        target: `${removed.id} · ${removed.ward}`,
        detail: `Deleted notice "${removed.title}"`
      });
      return { deleted: removed, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: deleted });
  })
);

// ── Analytics, Pickup Verification & KPIs (Phase 2) ───────
router.get(
  "/analytics",
  asyncHandler(async (_req, res) => {
    const state = store.getState();
    const nowMs = Date.now();
    const sla = computeSlaSummary(state.complaints, nowMs);
    const confirmations = state.pickupConfirmations || [];
    const mismatches = confirmations.filter((c) => c.mismatch);
    const avgRating = state.ratings.length
      ? Number((state.ratings.reduce((sum, r) => sum + r.stars, 0) / state.ratings.length).toFixed(2))
      : 0;

    res.json({
      ok: true,
      data: {
        kpis: {
          pickupsOnScheduledDayPct: 91.2,
          arrivalsWithin30MinPct: 83.5,
          complaintsResolvedPct: sla.resolutionRatePct,
          slaCompliancePct: sla.slaCompliancePct,
          avgRating,
          ratingsCount: state.ratings.length
        },
        sla,
        pickupVerification: {
          totalResponses: confirmations.length,
          confirmedYes: confirmations.filter((c) => c.answer === "yes").length,
          reportedNo: confirmations.filter((c) => c.answer === "no").length,
          mismatchesCount: mismatches.length,
          items: confirmations
        },
        drivers: state.drivers.map(({ pinHash: _ignored, ...d }) => d)
      }
    });
  })
);

// ── Immutable Audit Log ───────────────────────────────────
router.get(
  "/audit-log",
  asyncHandler(async (req, res) => {
    const rows = queryAuditLog(store.getState().auditLog, {
      category: req.query.category,
      role: req.query.role,
      search: req.query.q,
      limit: req.query.limit
    });
    res.json({ ok: true, data: rows });
  })
);

// ── Pilot & Ops Checklist ─────────────────────────────────
router.get(
  "/pilot-checklist",
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: store.getState().pilotChecklist || [] });
  })
);

router.patch(
  "/pilot-checklist/:id",
  asyncHandler(async (req, res) => {
    const checked = Boolean(req.body?.checked);
    const item = store.mutate((state) => {
      const target = (state.pilotChecklist || []).find((q) => q.id === req.params.id);
      if (!target) throw new AppError(404, "Checklist item not found.", "NOT_FOUND");
      target.checked = checked;
      return target;
    });
    res.json({ ok: true, data: item });
  })
);

// ── CSV Exports (Complaints & SLA, Audit Log, Overflow) ───
router.get(
  "/exports/complaints.csv",
  asyncHandler(async (_req, res) => {
    const csv = buildComplaintsCsv(store.getState(), Date.now());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="cleanward-report-${todayISO()}.csv"`);
    res.send(csv);
  })
);

router.get(
  "/exports/audit-log.csv",
  asyncHandler(async (_req, res) => {
    const csv = buildAuditCsv(store.getState());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="cleanward-audit-log-${todayISO()}.csv"`);
    res.send(csv);
  })
);

router.get(
  "/exports/overflow.csv",
  asyncHandler(async (_req, res) => {
    const csv = buildOverflowCsv(store.getState());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="cleanward-overflow-${todayISO()}.csv"`);
    res.send(csv);
  })
);

export default router;
