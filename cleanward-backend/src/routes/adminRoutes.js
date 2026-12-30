import { Router } from "express";
import { store } from "../db/store.js";
import { defaultWeek } from "../db/seedData.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { hashSecret, maskPhone, todayISO } from "../utils/crypto.js";
import {
  clampGeofenceRadius,
  normalizePhone,
  optionalString,
  requireEnum,
  requireString,
  validateLatLng,
  validateTimeHHMM
} from "../utils/validate.js";
import { requireAdmin, requireSeniorOfficer } from "../middleware/auth.js";
import { delCachePrefix } from "../cache/redisClient.js";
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
  buildMonthlyWardReportCsv,
  buildOverflowCsv
} from "../services/csvService.js";
import { dispatchPushAlert } from "../services/pushService.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();

function sanitizeEndpoint(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string") {
    const name = optionalString(raw, 180);
    return name ? { name, lat: null, lng: null } : null;
  }
  if (typeof raw === "object") {
    const name = optionalString(raw.name, 180);
    const hasLat = raw.lat !== undefined && raw.lat !== null && String(raw.lat).trim() !== "";
    const hasLng = raw.lng !== undefined && raw.lng !== null && String(raw.lng).trim() !== "";
    if (!name && !(hasLat && hasLng)) return null;
    let lat = null;
    let lng = null;
    if (hasLat && hasLng) {
      const coords = validateLatLng(raw.lat, raw.lng);
      lat = Number(coords.lat.toFixed(6));
      lng = Number(coords.lng.toFixed(6));
    }
    return {
      name: name || (lat != null && lng != null ? `${lat.toFixed(4)}, ${lng.toFixed(4)}` : ""),
      lat,
      lng
    };
  }
  return null;
}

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
        drivers: state.drivers.map(({ pinHash: _ignored, ...d }) => d),
        vehicles: state.vehicles,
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
    const assignedDriverIdInput = req.body?.assignedDriverId !== undefined
      ? optionalString(req.body.assignedDriverId, 40) || null
      : undefined;
    const adminNote = req.body?.adminNote != null ? optionalString(req.body.adminNote, 600) : undefined;
    const rejectReason = req.body?.rejectReason != null ? optionalString(req.body.rejectReason, 300) : undefined;

    const { complaint, auditEntry, targetDriver, areaCoords, newlyAssigned } = store.mutate((state) => {
      const target = state.complaints.find((c) => c.id === req.params.id);
      if (!target) throw new AppError(404, "Complaint not found.", "NOT_FOUND");

      const prevDriverId = target.assignedDriverId || null;
      const prevAssignedTo = target.assignedTo || "";
      const prevStatus = target.status;

      if (status !== undefined) target.status = status;
      if (assignedTo !== undefined) target.assignedTo = assignedTo;
      if (adminNote !== undefined) target.adminNote = adminNote;
      if (rejectReason !== undefined || target.status !== "Rejected") {
        target.rejectReason = target.status === "Rejected" ? rejectReason || target.rejectReason : "";
      }

      let matchedDriver = null;
      if (assignedDriverIdInput !== undefined) {
        matchedDriver = assignedDriverIdInput
          ? state.drivers.find((d) => d.id === assignedDriverIdInput) || null
          : null;
        target.assignedDriverId = matchedDriver?.id || null;
      } else if (assignedTo !== undefined) {
        const lowerAssign = assignedTo.toLowerCase();
        matchedDriver = lowerAssign
          ? state.drivers.find(
              (d) =>
                (d.name && lowerAssign.includes(d.name.toLowerCase())) ||
                (d.code && lowerAssign.includes(d.code.toLowerCase()))
            ) || null
          : null;
        target.assignedDriverId = matchedDriver?.id || null;
      } else if (target.assignedDriverId) {
        matchedDriver = state.drivers.find((d) => d.id === target.assignedDriverId) || null;
      } else if (target.assignedTo) {
        const lowerAssign = target.assignedTo.toLowerCase();
        matchedDriver =
          state.drivers.find(
            (d) =>
              (d.name && lowerAssign.includes(d.name.toLowerCase())) ||
              (d.code && lowerAssign.includes(d.code.toLowerCase()))
          ) || null;
      }

      target.updatedAt = Date.now();
      const area = target.areaId ? state.areas.find((a) => a.id === target.areaId) : null;
      const enriched = enrichComplaintWithSla(target);

      const didAssign =
        matchedDriver &&
        enriched.status === "Assigned" &&
        (prevDriverId !== matchedDriver.id ||
          prevAssignedTo !== enriched.assignedTo ||
          prevStatus !== "Assigned" ||
          (adminNote !== undefined && adminNote.length > 0));

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Complaint",
        target: target.id,
        detail: `Updated status to ${target.status}${target.assignedTo ? ` · Assigned: ${target.assignedTo}` : ""}`
      });

      return {
        complaint: enriched,
        auditEntry: audit,
        targetDriver: matchedDriver,
        areaCoords: area ? { lat: area.lat, lng: area.lng, street: area.street } : null,
        newlyAssigned: Boolean(didAssign)
      };
    });

    emitEvent("complaint:updated", complaint, ["admin"]);
    if (complaint.ward) {
      const { phone, ...publicComplaint } = complaint;
      emitEvent(
        "complaint:updated",
        { ...publicComplaint, phoneMasked: phone ? maskPhone(phone) : "" },
        [`ward:${complaint.ward}`]
      );
    }
    if (targetDriver) {
      const driverPayload = {
        ...complaint,
        lat: areaCoords?.lat ?? null,
        lng: areaCoords?.lng ?? null,
        street: areaCoords?.street || "",
        assignedAt: Date.now()
      };
      if (newlyAssigned) {
        emitEvent("driver:complaint_assigned", driverPayload, [`driver:${targetDriver.id}`]);
        await dispatchPushAlert(store.getState(), {
          type: "delay",
          ward: complaint.ward || "All Wards",
          areaId: complaint.areaId || null,
          title: `Urgent Return Pickup · ${complaint.id}`,
          body: `${complaint.issueType} at ${complaint.areaName || complaint.ward}${complaint.adminNote ? ` — ${complaint.adminNote}` : ""}`
        });
      } else {
        emitEvent("complaint:updated", driverPayload, [`driver:${targetDriver.id}`]);
      }
    }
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
    if (complaint.ward) {
      const { phone, ...publicComplaint } = complaint;
      emitEvent(
        "complaint:escalated",
        { ...publicComplaint, phoneMasked: phone ? maskPhone(phone) : "" },
        [`ward:${complaint.ward}`]
      );
    }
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

    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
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
    await delCachePrefix("cw:routes:");
    res.status(201).json({ ok: true, data: vehicle });
  })
);

router.patch(
  "/vehicles/:id",
  asyncHandler(async (req, res) => {
    const { vehicle, auditEntry } = store.mutate((state) => {
      const target = state.vehicles.find((v) => v.id === req.params.id);
      if (!target) throw new AppError(404, "Vehicle not found.", "NOT_FOUND");
      if (req.body?.reg != null) {
        const reg = requireString(req.body.reg, "Registration number", { min: 4, max: 32 }).toUpperCase();
        if (state.vehicles.some((v) => v.id !== target.id && v.reg.toUpperCase() === reg)) {
          throw new AppError(409, `Vehicle ${reg} already exists.`, "CONFLICT");
        }
        target.reg = reg;
      }
      if (req.body?.type != null) target.type = requireString(req.body.type, "Vehicle type", { min: 2, max: 80 });
      if (req.body?.status != null) {
        target.status = requireEnum(req.body.status, ["standby", "active", "maintenance", "breakdown"], "status");
      }
      if (req.body?.fuel != null) {
        const f = Number(req.body.fuel);
        if (Number.isFinite(f)) target.fuel = Math.max(0, Math.min(100, Math.round(f)));
      }
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Vehicle",
        target: target.reg,
        detail: `Updated vehicle (${target.type}, ${target.status}, Fuel ${target.fuel}%)`
      });
      return { vehicle: target, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.json({ ok: true, data: vehicle });
  })
);

router.delete(
  "/vehicles/:id",
  asyncHandler(async (req, res) => {
    const { deleted, auditEntry } = store.mutate((state) => {
      const idx = state.vehicles.findIndex((v) => v.id === req.params.id);
      if (idx === -1) throw new AppError(404, "Vehicle not found.", "NOT_FOUND");
      const [removed] = state.vehicles.splice(idx, 1);
      state.routes.forEach((r) => {
        if (r.vehicleId === removed.id) r.vehicleId = null;
      });
      state.drivers.forEach((d) => {
        if (d.vehicleId === removed.id) d.vehicleId = null;
      });
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Vehicle",
        target: removed.reg,
        detail: `Removed fleet vehicle ${removed.reg}`
      });
      return { deleted: removed, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.json({ ok: true, data: deleted });
  })
);

// Assign Vehicle From → To Path (links vehicle to route and sets origin/destination)
router.patch(
  "/vehicles/:id/assignment",
  asyncHandler(async (req, res) => {
    const origin = sanitizeEndpoint(req.body?.origin ?? req.body?.from);
    const destination = sanitizeEndpoint(req.body?.destination ?? req.body?.to);
    if (!origin?.name || !destination?.name) {
      throw new AppError(400, "Both 'From' (origin) and 'To' (destination) locations are required.", "VALIDATION_ERROR");
    }

    const requestedRouteId = optionalString(req.body?.routeId, 40) || null;
    const requestedDriverId = req.body?.driverId !== undefined ? optionalString(req.body?.driverId, 40) || null : undefined;
    const startScheduled = req.body?.startScheduled ? validateTimeHHMM(req.body.startScheduled) : undefined;
    const routeNameInput = optionalString(req.body?.routeName, 140);
    const wardInput = optionalString(req.body?.ward, 160);

    const { vehicle, route, auditEntry } = store.mutate((state) => {
      const veh = state.vehicles.find((v) => v.id === req.params.id);
      if (!veh) throw new AppError(404, "Vehicle not found.", "NOT_FOUND");

      let targetRoute = requestedRouteId
        ? state.routes.find((r) => r.id === requestedRouteId)
        : state.routes.find((r) => r.id === veh.assignedRouteId || r.vehicleId === veh.id);

      if (requestedRouteId && !targetRoute) {
        throw new AppError(404, "Selected route not found.", "NOT_FOUND");
      }

      if (!targetRoute) {
        const rId = `r${Date.now()}`;
        targetRoute = {
          id: rId,
          name: routeNameInput || `${veh.reg} · ${origin.name} → ${destination.name}`.slice(0, 140),
          ward: wardInput || origin.name.slice(0, 160),
          stateName: "",
          district: "",
          taluk: "",
          wardNumber: "",
          locality: "",
          vehicleId: veh.id,
          driverId: null,
          startScheduled: startScheduled || "07:00",
          origin,
          destination
        };
        state.routes.push(targetRoute);
        state.trips[rId] = {
          active: false,
          startedAt: null,
          endedAt: null,
          lastUpdated: null,
          progress: 0,
          delayMinutes: 0,
          delayReason: "",
          avgMinPerStop: 15,
          locationSharing: true,
          lastLat: null,
          lastLng: null,
          stopStatuses: {}
        };
      } else {
        targetRoute.origin = origin;
        targetRoute.destination = destination;
        if (startScheduled) targetRoute.startScheduled = startScheduled;
        if (routeNameInput) targetRoute.name = routeNameInput;
        if (wardInput) targetRoute.ward = wardInput;
      }

      // Sync vehicle ↔ route cleanly (avoid double-booking)
      if (veh.assignedRouteId && veh.assignedRouteId !== targetRoute.id) {
        const oldVehRoute = state.routes.find((r) => r.id === veh.assignedRouteId);
        if (oldVehRoute && oldVehRoute.vehicleId === veh.id) oldVehRoute.vehicleId = null;
      }
      if (targetRoute.vehicleId && targetRoute.vehicleId !== veh.id) {
        const prevVeh = state.vehicles.find((v) => v.id === targetRoute.vehicleId);
        if (prevVeh && prevVeh.assignedRouteId === targetRoute.id) prevVeh.assignedRouteId = null;
      }
      veh.assignedRouteId = targetRoute.id;
      if (veh.status === "standby") veh.status = "active";
      targetRoute.vehicleId = veh.id;

      // Sync driver if specified
      if (requestedDriverId !== undefined) {
        if (requestedDriverId && !state.drivers.some((d) => d.id === requestedDriverId)) {
          throw new AppError(404, "Selected driver not found.", "NOT_FOUND");
        }
        if (targetRoute.driverId && targetRoute.driverId !== requestedDriverId) {
          const oldD = state.drivers.find((d) => d.id === targetRoute.driverId);
          if (oldD && oldD.routeId === targetRoute.id) oldD.routeId = null;
        }
        targetRoute.driverId = requestedDriverId;
        if (requestedDriverId) {
          const newD = state.drivers.find((d) => d.id === requestedDriverId);
          if (newD) {
            if (newD.routeId && newD.routeId !== targetRoute.id) {
              const otherR = state.routes.find((r) => r.id === newD.routeId);
              if (otherR && otherR.driverId === newD.id) otherR.driverId = null;
            }
            newD.routeId = targetRoute.id;
            newD.vehicleId = veh.id;
          }
        }
      } else if (targetRoute.driverId) {
        const drv = state.drivers.find((d) => d.id === targetRoute.driverId);
        if (drv) {
          drv.vehicleId = veh.id;
          drv.origin = origin;
          drv.destination = destination;
        }
      }
      if (requestedDriverId) {
        const drv = state.drivers.find((d) => d.id === requestedDriverId);
        if (drv) {
          drv.origin = origin;
          drv.destination = destination;
        }
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Route",
        target: `${veh.reg} · ${targetRoute.name}`,
        detail: `Assigned path: ${origin.name} → ${destination.name}`
      });
      return { vehicle: veh, route: targetRoute, auditEntry: audit };
    });

    await delCachePrefix("cw:routes:");
    emitEvent("route:updated", route, ["admin", `route:${route.id}`, ...(route.ward ? [`ward:${route.ward}`] : [])]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: { vehicle, route } });
  })
);

// ── Drivers CRUD ──────────────────────────────────────────
router.get(
  "/drivers",
  asyncHandler(async (_req, res) => {
    const drivers = store.getState().drivers.map(({ pinHash: _ignored, ...d }) => d);
    res.json({ ok: true, data: drivers });
  })
);

router.post(
  "/drivers",
  asyncHandler(async (req, res) => {
    const code = requireString(req.body?.code, "Employee code", { min: 3, max: 24 }).toUpperCase();
    const name = requireString(req.body?.name, "Driver name", { min: 2, max: 100 });
    const phone = normalizePhone(req.body?.phone);
    const pin = requireString(req.body?.pin, "PIN", { min: 4, max: 8 });
    let vehicleId = optionalString(req.body?.vehicleId, 40) || null;
    let routeId = optionalString(req.body?.routeId, 40) || null;
    const newVehicleInput = req.body?.newVehicle && typeof req.body.newVehicle === "object" ? req.body.newVehicle : null;
    const newRouteInput = req.body?.newRoute && typeof req.body.newRoute === "object" ? req.body.newRoute : null;
    const driverOrigin = sanitizeEndpoint(req.body?.origin ?? newRouteInput?.origin);
    const driverDestination = sanitizeEndpoint(req.body?.destination ?? newRouteInput?.destination);

    const { driver, auditEntry } = store.mutate((state) => {
      if (state.drivers.some((d) => d.code.toUpperCase() === code)) {
        throw new AppError(409, `Driver code ${code} already exists.`, "CONFLICT");
      }

      if (!vehicleId && newVehicleInput?.reg) {
        const reg = requireString(newVehicleInput.reg, "Vehicle registration number", { min: 3, max: 32 }).toUpperCase();
        const existingVeh = state.vehicles.find((v) => v.reg.toUpperCase() === reg);
        if (existingVeh) {
          vehicleId = existingVeh.id;
        } else {
          const vId = `v${Date.now()}`;
          state.vehicles.push({
            id: vId,
            reg,
            type: optionalString(newVehicleInput.type, 80) || "Auto Tipper (1.5T)",
            status: ["standby", "active", "maintenance"].includes(newVehicleInput.status)
              ? newVehicleInput.status
              : "active",
            fuel: Number.isFinite(Number(newVehicleInput.fuel))
              ? Math.max(0, Math.min(100, Math.round(Number(newVehicleInput.fuel))))
              : 100,
            assignedRouteId: null,
            backupFor: null
          });
          vehicleId = vId;
        }
      }

      if (vehicleId && !state.vehicles.some((v) => v.id === vehicleId)) {
        throw new AppError(404, "Selected vehicle not found.", "NOT_FOUND");
      }

      const id = `d${Date.now()}`;

      if (!routeId && newRouteInput?.name) {
        const rName = requireString(newRouteInput.name, "Route name", { min: 2, max: 140 });
        const rWard = requireString(newRouteInput.ward || "General Area", "Area / Ward", { min: 2, max: 160 });
        const rStart = validateTimeHHMM(newRouteInput.startScheduled || "07:00");
        const rId = `r${Date.now()}`;
        state.routes.push({
          id: rId,
          name: rName,
          ward: rWard,
          stateName: optionalString(newRouteInput.stateName, 80),
          district: optionalString(newRouteInput.district, 80),
          taluk: optionalString(newRouteInput.taluk, 80),
          wardNumber: optionalString(newRouteInput.wardNumber, 40),
          locality: optionalString(newRouteInput.locality, 100),
          vehicleId,
          driverId: id,
          startScheduled: rStart,
          origin: driverOrigin,
          destination: driverDestination
        });
        state.trips[rId] = {
          active: false,
          startedAt: null,
          endedAt: null,
          lastUpdated: null,
          progress: 0,
          delayMinutes: 0,
          delayReason: "",
          avgMinPerStop: 15,
          locationSharing: true,
          lastLat: null,
          lastLng: null,
          stopStatuses: {}
        };
        routeId = rId;
      }

      if (routeId && !state.routes.some((r) => r.id === routeId)) {
        throw new AppError(404, "Selected route not found.", "NOT_FOUND");
      }

      const item = {
        id,
        code,
        pinHash: hashSecret(pin),
        name,
        phone,
        vehicleId,
        routeId,
        origin: driverOrigin,
        destination: driverDestination,
        onTimePct: 100,
        avgStopMin: 15,
        tripsThisWeek: 0,
        rating: 0,
        active: true
      };
      state.drivers.push(item);

      if (routeId) {
        const route = state.routes.find((r) => r.id === routeId);
        if (route) {
          if (route.driverId && route.driverId !== id) {
            const prevDrv = state.drivers.find((d) => d.id === route.driverId);
            if (prevDrv) prevDrv.routeId = null;
          }
          route.driverId = id;
          if (vehicleId) route.vehicleId = vehicleId;
          if (driverOrigin) route.origin = driverOrigin;
          if (driverDestination) route.destination = driverDestination;
        }
      }
      if (vehicleId && routeId) {
        const veh = state.vehicles.find((v) => v.id === vehicleId);
        if (veh) {
          veh.assignedRouteId = routeId;
          if (veh.status === "standby") veh.status = "active";
        }
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Driver",
        target: `${name} (${code})`,
        detail: `Added driver${routeId ? ` · assigned route ${routeId}` : ""}${vehicleId ? ` · vehicle ${vehicleId}` : ""}`
      });
      const { pinHash: _ignored, ...safe } = item;
      return { driver: safe, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.status(201).json({ ok: true, data: driver });
  })
);

router.patch(
  "/drivers/:id",
  asyncHandler(async (req, res) => {
    const { driver, syncedRoute, auditEntry } = store.mutate((state) => {
      const target = state.drivers.find((d) => d.id === req.params.id);
      if (!target) throw new AppError(404, "Driver not found.", "NOT_FOUND");

      if (req.body?.code != null) {
        const code = requireString(req.body.code, "Employee code", { min: 3, max: 24 }).toUpperCase();
        if (state.drivers.some((d) => d.id !== target.id && d.code.toUpperCase() === code)) {
          throw new AppError(409, `Driver code ${code} already exists.`, "CONFLICT");
        }
        target.code = code;
      }
      if (req.body?.name != null) target.name = requireString(req.body.name, "Driver name", { min: 2, max: 100 });
      if (req.body?.phone != null) target.phone = normalizePhone(req.body.phone);
      if (req.body?.pin && String(req.body.pin).trim().length > 0) {
        const pin = requireString(req.body.pin, "PIN", { min: 4, max: 8 });
        target.pinHash = hashSecret(pin);
      }
      if (req.body?.vehicleId !== undefined) {
        const vId = optionalString(req.body.vehicleId, 40) || null;
        if (vId && !state.vehicles.some((v) => v.id === vId)) {
          throw new AppError(404, "Selected vehicle not found.", "NOT_FOUND");
        }
        target.vehicleId = vId;
      }
      if (req.body?.routeId !== undefined) {
        const rId = optionalString(req.body.routeId, 40) || null;
        if (rId && !state.routes.some((r) => r.id === rId)) {
          throw new AppError(404, "Selected route not found.", "NOT_FOUND");
        }
        if (target.routeId && target.routeId !== rId) {
          const oldRoute = state.routes.find((r) => r.id === target.routeId);
          if (oldRoute && oldRoute.driverId === target.id) oldRoute.driverId = null;
        }
        target.routeId = rId;
        if (rId) {
          const nextRoute = state.routes.find((r) => r.id === rId);
          if (nextRoute) {
            if (nextRoute.driverId && nextRoute.driverId !== target.id) {
              const prevDrv = state.drivers.find((d) => d.id === nextRoute.driverId);
              if (prevDrv) prevDrv.routeId = null;
            }
            nextRoute.driverId = target.id;
            if (target.vehicleId) {
              nextRoute.vehicleId = target.vehicleId;
            }
          }
        }
      }
      if (req.body?.vehicleId !== undefined && target.routeId) {
        const activeRoute = state.routes.find((r) => r.id === target.routeId);
        if (activeRoute) {
          if (activeRoute.vehicleId && activeRoute.vehicleId !== target.vehicleId) {
            const oldVeh = state.vehicles.find((v) => v.id === activeRoute.vehicleId);
            if (oldVeh && oldVeh.assignedRouteId === activeRoute.id) oldVeh.assignedRouteId = null;
          }
          activeRoute.vehicleId = target.vehicleId;
          if (target.vehicleId) {
            const nextVeh = state.vehicles.find((v) => v.id === target.vehicleId);
            if (nextVeh) {
              if (nextVeh.assignedRouteId && nextVeh.assignedRouteId !== activeRoute.id) {
                const otherR = state.routes.find((r) => r.id === nextVeh.assignedRouteId);
                if (otherR) otherR.vehicleId = null;
              }
              nextVeh.assignedRouteId = activeRoute.id;
            }
          }
        }
      }
      if (req.body?.active != null) target.active = Boolean(req.body.active);
      let syncedRoute = null;
      if (req.body?.origin !== undefined) {
        target.origin = sanitizeEndpoint(req.body.origin);
      }
      if (req.body?.destination !== undefined) {
        target.destination = sanitizeEndpoint(req.body.destination);
      }
      if ((req.body?.origin !== undefined || req.body?.destination !== undefined) && target.routeId) {
        const activeRoute = state.routes.find((r) => r.id === target.routeId);
        if (activeRoute) {
          if (req.body?.origin !== undefined) activeRoute.origin = target.origin;
          if (req.body?.destination !== undefined) activeRoute.destination = target.destination;
          syncedRoute = activeRoute;
        }
      }

      const endPointNote =
        target.origin?.name || target.destination?.name
          ? ` · Path: ${target.origin?.name || "—"} → ${target.destination?.name || "—"}`
          : "";
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Driver",
        target: `${target.name} (${target.code})`,
        detail: `Updated driver profile / assignment${endPointNote}`
      });
      const { pinHash: _ignored, ...safe } = target;
      return { driver: safe, syncedRoute, auditEntry: audit };
    });

    if (syncedRoute) {
      emitEvent("route:updated", syncedRoute, ["admin", `route:${syncedRoute.id}`, ...(syncedRoute.ward ? [`ward:${syncedRoute.ward}`] : [])]);
    }
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.json({ ok: true, data: driver });
  })
);

router.delete(
  "/drivers/:id",
  asyncHandler(async (req, res) => {
    const { deleted, auditEntry } = store.mutate((state) => {
      const idx = state.drivers.findIndex((d) => d.id === req.params.id);
      if (idx === -1) throw new AppError(404, "Driver not found.", "NOT_FOUND");
      const [removed] = state.drivers.splice(idx, 1);
      state.routes.forEach((r) => {
        if (r.driverId === removed.id) r.driverId = null;
      });
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Driver",
        target: `${removed.name} (${removed.code})`,
        detail: "Removed driver account"
      });
      const { pinHash: _ignored, ...safe } = removed;
      return { deleted: safe, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.json({ ok: true, data: deleted });
  })
);

// ── Routes CRUD ───────────────────────────────────────────
router.get(
  "/routes",
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: store.getState().routes });
  })
);

router.post(
  "/routes",
  asyncHandler(async (req, res) => {
    const name = requireString(req.body?.name, "Route name", { min: 2, max: 140 });
    const ward = requireString(req.body?.ward, "Ward", { min: 2, max: 160 });
    const startScheduled = validateTimeHHMM(req.body?.startScheduled || "07:00");
    const vehicleId = optionalString(req.body?.vehicleId, 40) || null;
    const driverId = optionalString(req.body?.driverId, 40) || null;
    const initialStops = Array.isArray(req.body?.stops) ? req.body.stops : [];

    const { route, trip, createdStops, auditEntry } = store.mutate((state) => {
      if (vehicleId && !state.vehicles.some((v) => v.id === vehicleId)) {
        throw new AppError(404, "Selected vehicle not found.", "NOT_FOUND");
      }
      if (driverId && !state.drivers.some((d) => d.id === driverId)) {
        throw new AppError(404, "Selected driver not found.", "NOT_FOUND");
      }

      const id = `r${Date.now()}`;
      const newRoute = {
        id,
        name,
        ward,
        stateName: optionalString(req.body?.stateName, 80),
        district: optionalString(req.body?.district, 80),
        taluk: optionalString(req.body?.taluk, 80),
        wardNumber: optionalString(req.body?.wardNumber, 40),
        locality: optionalString(req.body?.locality, 100),
        vehicleId,
        driverId,
        startScheduled,
        origin: sanitizeEndpoint(req.body?.origin),
        destination: sanitizeEndpoint(req.body?.destination)
      };
      state.routes.push(newRoute);

      const newTrip = {
        active: false,
        startedAt: null,
        endedAt: null,
        lastUpdated: null,
        progress: 0,
        delayMinutes: 0,
        delayReason: "",
        avgMinPerStop: 15,
        locationSharing: true,
        lastLat: null,
        lastLng: null,
        stopStatuses: {}
      };

      const addedStops = [];
      initialStops.slice(0, 30).forEach((s, idx) => {
        const lat = Number(s?.lat);
        const lng = Number(s?.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const sId = `a${Date.now()}_${idx}`;
        const stopTime =
          s.scheduledTime && /^\d{2}:\d{2}$/.test(s.scheduledTime) ? s.scheduledTime : startScheduled;
        const stopArea = {
          id: sId,
          ward: optionalString(s.ward, 80) || ward,
          name: optionalString(s.name, 140) || `Stop ${idx + 1}`,
          street: optionalString(s.street, 180) || ward,
          households: Number.isFinite(Number(s.households)) ? Math.round(Number(s.households)) : 150,
          routeId: id,
          order: idx + 1,
          scheduledTime: stopTime,
          geofenceRadius: clampGeofenceRadius(s.geofenceRadius ?? 100),
          x: 120 + idx * 80,
          y: 120 + (idx % 2) * 80,
          lat,
          lng
        };
        state.areas.push(stopArea);
        state.weeklySchedule[sId] = defaultWeek(stopTime);
        newTrip.stopStatuses[sId] = {
          status: "pending",
          completedAt: null,
          note: "",
          autoCompleted: false,
          needsConfirmation: false
        };
        addedStops.push(stopArea);
      });

      state.trips[id] = newTrip;

      if (vehicleId) {
        const veh = state.vehicles.find((v) => v.id === vehicleId);
        if (veh) {
          if (veh.assignedRouteId && veh.assignedRouteId !== id) {
            const oldR = state.routes.find((r) => r.id === veh.assignedRouteId);
            if (oldR) oldR.vehicleId = null;
          }
          veh.assignedRouteId = id;
        }
      }
      if (driverId) {
        const drv = state.drivers.find((d) => d.id === driverId);
        if (drv) {
          if (drv.routeId && drv.routeId !== id) {
            const oldR = state.routes.find((r) => r.id === drv.routeId);
            if (oldR) oldR.driverId = null;
          }
          drv.routeId = id;
          if (vehicleId) drv.vehicleId = vehicleId;
        }
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Route",
        target: name,
        detail: `Created route in ${ward} (starts ${startScheduled}, ${addedStops.length} stop(s))`
      });
      return { route: newRoute, trip: newTrip, createdStops: addedStops, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.status(201).json({ ok: true, data: { ...route, trip, stops: createdStops } });
  })
);

router.patch(
  "/routes/:id",
  asyncHandler(async (req, res) => {
    const { route, auditEntry } = store.mutate((state) => {
      const target = state.routes.find((r) => r.id === req.params.id);
      if (!target) throw new AppError(404, "Route not found.", "NOT_FOUND");

      if (req.body?.name != null) target.name = requireString(req.body.name, "Route name", { min: 2, max: 140 });
      if (req.body?.ward != null) target.ward = requireString(req.body.ward, "Ward", { min: 2, max: 160 });
      if (req.body?.startScheduled != null) target.startScheduled = validateTimeHHMM(req.body.startScheduled);
      if (req.body?.origin !== undefined) target.origin = sanitizeEndpoint(req.body.origin);
      if (req.body?.destination !== undefined) target.destination = sanitizeEndpoint(req.body.destination);

      if (req.body?.vehicleId !== undefined) {
        const vId = optionalString(req.body.vehicleId, 40) || null;
        if (vId && !state.vehicles.some((v) => v.id === vId)) {
          throw new AppError(404, "Selected vehicle not found.", "NOT_FOUND");
        }
        if (target.vehicleId && target.vehicleId !== vId) {
          const oldV = state.vehicles.find((v) => v.id === target.vehicleId);
          if (oldV && oldV.assignedRouteId === target.id) oldV.assignedRouteId = null;
        }
        target.vehicleId = vId;
        if (vId) {
          const newV = state.vehicles.find((v) => v.id === vId);
          if (newV) {
            if (newV.assignedRouteId && newV.assignedRouteId !== target.id) {
              const otherR = state.routes.find((r) => r.id === newV.assignedRouteId);
              if (otherR) otherR.vehicleId = null;
            }
            newV.assignedRouteId = target.id;
          }
        }
      }

      if (req.body?.driverId !== undefined) {
        const dId = optionalString(req.body.driverId, 40) || null;
        if (dId && !state.drivers.some((d) => d.id === dId)) {
          throw new AppError(404, "Selected driver not found.", "NOT_FOUND");
        }
        if (target.driverId && target.driverId !== dId) {
          const oldD = state.drivers.find((d) => d.id === target.driverId);
          if (oldD && oldD.routeId === target.id) oldD.routeId = null;
        }
        target.driverId = dId;
        if (dId) {
          const newD = state.drivers.find((d) => d.id === dId);
          if (newD) {
            if (newD.routeId && newD.routeId !== target.id) {
              const otherR = state.routes.find((r) => r.id === newD.routeId);
              if (otherR) otherR.driverId = null;
            }
            newD.routeId = target.id;
            if (target.vehicleId) newD.vehicleId = target.vehicleId;
          }
        }
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Route",
        target: target.name,
        detail: `Updated route (${target.ward}, starts ${target.startScheduled})`
      });
      return { route: target, auditEntry: audit };
    });

    emitEvent("route:updated", route, ["admin", `route:${route.id}`, ...(route.ward ? [`ward:${route.ward}`] : [])]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    res.json({ ok: true, data: route });
  })
);

router.patch(
  "/routes/:routeId/reorder-stops",
  asyncHandler(async (req, res) => {
    const orderedIds = Array.isArray(req.body?.areaIds) ? req.body.areaIds.map(String) : null;
    if (!orderedIds || orderedIds.length === 0) {
      throw new AppError(400, "areaIds array is required.", "VALIDATION_ERROR");
    }

    const { stops, auditEntry, route } = store.mutate((state) => {
      const targetRoute = state.routes.find((r) => r.id === req.params.routeId);
      if (!targetRoute) throw new AppError(404, "Route not found.", "NOT_FOUND");

      const routeAreas = state.areas.filter((a) => a.routeId === targetRoute.id);
      const areaMap = new Map(routeAreas.map((a) => [a.id, a]));
      const seen = new Set();
      let order = 1;

      for (const id of orderedIds) {
        const a = areaMap.get(id);
        if (a && !seen.has(id)) {
          a.order = order++;
          seen.add(id);
        }
      }
      // Append any remaining stops not explicitly listed so nothing is dropped
      for (const a of routeAreas.sort((x, y) => x.order - y.order)) {
        if (!seen.has(a.id)) {
          a.order = order++;
        }
      }

      const sorted = getRouteStops(state.areas, targetRoute.id);
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Route",
        target: targetRoute.name,
        detail: `Reordered ${sorted.length} stop(s)`
      });
      return { stops: sorted, auditEntry: audit, route: targetRoute };
    });

    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: { routeId: route.id, stops } });
  })
);

router.delete(
  "/routes/:id",
  asyncHandler(async (req, res) => {
    const { deleted, auditEntry } = store.mutate((state) => {
      const idx = state.routes.findIndex((r) => r.id === req.params.id);
      if (idx === -1) throw new AppError(404, "Route not found.", "NOT_FOUND");
      const [removed] = state.routes.splice(idx, 1);
      delete state.trips[removed.id];
      state.vehicles.forEach((v) => {
        if (v.assignedRouteId === removed.id) v.assignedRouteId = null;
      });
      state.drivers.forEach((d) => {
        if (d.routeId === removed.id) d.routeId = null;
      });
      const removedAreaIds = new Set(
        state.areas.filter((a) => a.routeId === removed.id).map((a) => a.id)
      );
      state.areas = state.areas.filter((a) => a.routeId !== removed.id);
      for (const aId of removedAreaIds) delete state.weeklySchedule[aId];

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Route",
        target: removed.name,
        detail: `Deleted route and ${removedAreaIds.size} linked stop(s)`
      });
      return { deleted: removed, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
    res.json({ ok: true, data: deleted });
  })
);

// ── Admin Accounts (Senior Officer Only) ──────────────────
router.get(
  "/admins",
  ...requireSeniorOfficer,
  asyncHandler(async (_req, res) => {
    const admins = store.getState().adminAccounts.map(({ passwordHash: _ignored, ...a }) => a);
    res.json({ ok: true, data: admins });
  })
);

router.post(
  "/admins",
  ...requireSeniorOfficer,
  asyncHandler(async (req, res) => {
    const email = requireString(req.body?.email, "Email", { min: 5, max: 160 }).toLowerCase();
    const name = requireString(req.body?.name, "Name", { min: 2, max: 120 });
    const password = requireString(req.body?.password, "Password", { min: 6, max: 120 });
    const phone = req.body?.phone ? normalizePhone(req.body.phone) : null;
    const role = requireEnum(req.body?.role || "ward_admin", ["ward_admin", "senior_officer"], "role");
    const wardScope = requireString(req.body?.wardScope || "All Wards", "Ward scope", { min: 2, max: 160 });

    const { admin, auditEntry } = store.mutate((state) => {
      if (state.adminAccounts.some((a) => a.email.toLowerCase() === email)) {
        throw new AppError(409, `Admin account ${email} already exists.`, "CONFLICT");
      }
      if (phone && state.adminAccounts.some((a) => a.phone === phone)) {
        throw new AppError(409, `An admin account with that phone number already exists.`, "CONFLICT");
      }
      const item = {
        id: `adm${Date.now()}`,
        email,
        phone,
        passwordHash: hashSecret(password),
        name,
        role,
        roleLabel: role === "senior_officer" ? `Senior Officer · ${wardScope}` : `Ward Admin · ${wardScope}`,
        wardScope,
        active: true
      };
      state.adminAccounts.push(item);
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Auth",
        target: email,
        detail: `Created ${role} account for ${name} (${wardScope})`
      });
      const { passwordHash: _ignored, ...safe } = item;
      return { admin: safe, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.status(201).json({ ok: true, data: admin });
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
    const { report, auditEntry, rewardEntry } = store.mutate((state) => {
      const target = state.overflowReports.find((r) => r.id === req.params.id);
      if (!target) throw new AppError(404, "Overflow report not found.", "NOT_FOUND");
      target.status = status;

      // Auto-award +25 Green Points once when verified/resolved (anti-duplicate check)
      let reward = null;
      if (status === "Resolved" && target.reporterPhone) {
        if (!state.greenPoints) state.greenPoints = [];
        const alreadyAwarded = state.greenPoints.some(
          (g) => g.sourceType === "verified_report" && g.sourceId === target.id
        );
        if (!alreadyAwarded) {
          reward = {
            id: `GP-${Date.now().toString(36).toUpperCase()}`,
            phone: target.reporterPhone,
            sourceType: "verified_report",
            sourceId: target.id,
            points: 25,
            note: `Verified overflow report ${target.id}`,
            createdAt: Date.now()
          };
          state.greenPoints.unshift(reward);
        }
      }

      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Overflow",
        target: target.id,
        detail: `Updated overflow report status to ${status}${reward ? " (+25 Green Points awarded)" : ""}`
      });
      return { report: target, auditEntry: audit, rewardEntry: reward };
    });
    emitEvent("overflow:updated", report, ["admin"]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: report, rewarded: Boolean(rewardEntry) });
  })
);

// ── Areas, Schedules & Configurable Geofence Zones (40–300m) ──
router.post(
  "/areas",
  asyncHandler(async (req, res) => {
    const ward = requireString(req.body?.ward, "Ward", { min: 2, max: 160 });
    const name = requireString(req.body?.name, "Locality name", { min: 2, max: 140 });
    const street = requireString(req.body?.street, "Street", { min: 2, max: 180 });
    const routeId = requireString(req.body?.routeId, "routeId", { min: 1, max: 40 });
    const scheduledTime = validateTimeHHMM(req.body?.scheduledTime);
    const geofenceRadius = clampGeofenceRadius(req.body?.geofenceRadius ?? 100);
    const coords =
      req.body?.lat != null && req.body?.lng != null
        ? validateLatLng(req.body.lat, req.body.lng)
        : { lat: 20.5937, lng: 78.9629 };

    const { area, auditEntry } = store.mutate((state) => {
      const route = state.routes.find((r) => r.id === routeId);
      if (!route) throw new AppError(404, "Route not found.", "NOT_FOUND");

      const id = `a${Date.now()}`;
      const newArea = {
        id,
        ward,
        stateName: optionalString(req.body?.stateName, 80),
        district: optionalString(req.body?.district, 80),
        taluk: optionalString(req.body?.taluk, 80),
        wardNumber: optionalString(req.body?.wardNumber, 40),
        locality: optionalString(req.body?.locality, 100),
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
        if (!state.trips[routeId].stopStatuses) state.trips[routeId].stopStatuses = {};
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

    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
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

      if (req.body?.ward != null) target.ward = requireString(req.body.ward, "Ward", { min: 2, max: 160 });
      if (req.body?.name != null) target.name = requireString(req.body.name, "Locality name", { min: 2, max: 140 });
      if (req.body?.street != null) target.street = requireString(req.body.street, "Street", { min: 2, max: 180 });
      if (req.body?.households != null) {
        const hh = Number(req.body.households);
        if (Number.isFinite(hh) && hh >= 0) target.households = Math.round(hh);
      }
      if (req.body?.lat != null && req.body?.lng != null) {
        const coords = validateLatLng(req.body.lat, req.body.lng);
        target.lat = coords.lat;
        target.lng = coords.lng;
      }
      if (req.body?.routeId != null && req.body.routeId !== target.routeId) {
        const nextRoute = state.routes.find((r) => r.id === req.body.routeId);
        if (!nextRoute) throw new AppError(404, "Target route not found.", "NOT_FOUND");
        const oldTrip = state.trips[target.routeId];
        if (oldTrip?.stopStatuses) delete oldTrip.stopStatuses[target.id];
        target.routeId = nextRoute.id;
        target.order = getRouteStops(state.areas, nextRoute.id).length + 1;
        if (state.trips[nextRoute.id]) {
          if (!state.trips[nextRoute.id].stopStatuses) state.trips[nextRoute.id].stopStatuses = {};
          state.trips[nextRoute.id].stopStatuses[target.id] = {
            status: "pending",
            completedAt: null,
            note: "",
            autoCompleted: false,
            needsConfirmation: false
          };
        }
      }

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
        detail: `Updated area (${target.scheduledTime}, ${target.geofenceRadius}m geofence)`
      });
      return { area: target, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
    res.json({ ok: true, data: area });
  })
);

router.delete(
  "/areas/:areaId",
  asyncHandler(async (req, res) => {
    const { deleted, auditEntry } = store.mutate((state) => {
      const idx = state.areas.findIndex((a) => a.id === req.params.areaId);
      if (idx === -1) throw new AppError(404, "Area not found.", "NOT_FOUND");
      const [removed] = state.areas.splice(idx, 1);
      delete state.weeklySchedule[removed.id];
      const trip = state.trips[removed.routeId];
      if (trip?.stopStatuses) delete trip.stopStatuses[removed.id];
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Schedule",
        target: `${removed.ward} · ${removed.name}`,
        detail: `Deleted collection area ${removed.name}`
      });
      return { deleted: removed, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    await delCachePrefix("cw:routes:");
    await delCachePrefix("cw:areas:");
    res.json({ ok: true, data: deleted });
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
    const ward = requireString(req.body?.ward, "Ward", { min: 2, max: 160 });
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

    emitEvent("notice:updated", notice, ["admin", `ward:${notice.ward}`]);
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

    emitEvent("notice:deleted", { id: deleted.id, ward: deleted.ward }, ["admin", `ward:${deleted.ward}`]);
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

router.get(
  "/exports/monthly-report.csv",
  asyncHandler(async (_req, res) => {
    const csv = buildMonthlyWardReportCsv(store.getState(), Date.now());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="cleanward-monthly-ward-report-${todayISO()}.csv"`);
    res.send(csv);
  })
);

// ── Bulk Waste Pickups Management ─────────────────────────
router.get(
  "/bulk-pickups",
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: store.getState().bulkPickups || [] });
  })
);

router.patch(
  "/bulk-pickups/:id",
  asyncHandler(async (req, res) => {
    const status = requireEnum(
      req.body?.status,
      ["Open", "Scheduled", "Completed", "Rejected"],
      "status"
    );
    const adminNote = req.body?.adminNote != null ? optionalString(req.body.adminNote, 400) : undefined;
    const { booking, auditEntry } = store.mutate((state) => {
      const target = (state.bulkPickups || []).find((b) => b.id === req.params.id);
      if (!target) throw new AppError(404, "Bulk pickup booking not found.", "NOT_FOUND");
      target.status = status;
      if (adminNote !== undefined) target.adminNote = adminNote;
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "BulkPickup",
        target: target.id,
        detail: `Updated bulk pickup status to ${status}`
      });
      return { booking: target, auditEntry: audit };
    });
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.json({ ok: true, data: booking });
  })
);

// ── Green Points Management ───────────────────────────────
router.get(
  "/green-points",
  asyncHandler(async (_req, res) => {
    res.json({ ok: true, data: store.getState().greenPoints || [] });
  })
);

router.post(
  "/green-points/award",
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const points = Number(req.body?.points);
    if (!Number.isInteger(points) || points < 1 || points > 500) {
      throw new AppError(400, "Points must be an integer between 1 and 500.", "VALIDATION_ERROR");
    }
    const sourceType = requireEnum(
      req.body?.sourceType || "cleanliness_drive",
      ["verified_report", "cleanliness_drive", "segregation", "adjustment"],
      "sourceType"
    );
    const note = optionalString(req.body?.note, 200) || "Awarded by Ward Admin";
    const sourceId = optionalString(req.body?.sourceId, 64) || null;

    const { entry, auditEntry } = store.mutate((state) => {
      if (!state.greenPoints) state.greenPoints = [];
      if (sourceId && state.greenPoints.some((g) => g.sourceType === sourceType && g.sourceId === sourceId)) {
        throw new AppError(409, "Points already awarded for this source ID.", "DUPLICATE_REWARD");
      }
      const item = {
        id: `GP-${Date.now().toString(36).toUpperCase()}`,
        phone,
        sourceType,
        sourceId,
        points,
        note,
        awardedBy: req.user.email,
        createdAt: Date.now()
      };
      state.greenPoints.unshift(item);
      const audit = appendAudit(state, {
        actor: req.user.email,
        role: req.user.role,
        category: "Rewards",
        target: `****${phone.slice(-4)}`,
        detail: `Awarded +${points} Green Points (${sourceType}): ${note}`
      });
      return { entry: item, auditEntry: audit };
    });

    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.status(201).json({ ok: true, data: entry });
  })
);

export default router;
