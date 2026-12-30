import { Router } from "express";
import { store } from "../db/store.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { nextCodeId } from "../utils/crypto.js";
import {
  optionalString,
  requireEnum,
  requireString,
  validateIntRange,
  validateLatLng
} from "../utils/validate.js";
import { requireDriver } from "../middleware/auth.js";
import { getRouteStops } from "../services/etaService.js";
import { evaluateGeofence } from "../services/geofenceService.js";
import { appendAudit } from "../services/auditService.js";
import { dispatchPushAlert } from "../services/pushService.js";
import { saveDataUrlImage } from "../services/uploadService.js";
import { enrichComplaintWithSla } from "../services/slaService.js";
import { maskPhone } from "../utils/crypto.js";
import { delCachePrefix } from "../cache/redisClient.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();

// All driver endpoints require a valid, active driver JWT
router.use(...requireDriver);

function ensureTripForRoute(state, route) {
  if (!route) return null;
  if (!state.trips) state.trips = {};
  if (!state.trips[route.id]) {
    state.trips[route.id] = {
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
  }
  const trip = state.trips[route.id];
  if (!trip.stopStatuses || typeof trip.stopStatuses !== "object") {
    trip.stopStatuses = {};
  }
  return trip;
}

function getDriverContext(state, driverId, { createTrip = false } = {}) {
  const driver = state.drivers.find((d) => d.id === driverId && d.active !== false);
  if (!driver) throw new AppError(401, "Driver record not found or inactive.", "INVALID_TOKEN");
  const route =
    state.routes.find((r) => r.driverId === driver.id) ||
    state.routes.find((r) => r.id === driver.routeId) ||
    null;
  const vehicle = route
    ? state.vehicles.find((v) => v.id === route.vehicleId) || null
    : state.vehicles.find((v) => v.id === driver.vehicleId) || null;
  const trip = route
    ? createTrip
      ? ensureTripForRoute(state, route)
      : state.trips?.[route.id] || null
    : null;
  return { driver, route, vehicle, trip };
}

function getDriverAssignedComplaints(state, driver) {
  if (!driver) return [];
  const dName = String(driver.name || "").toLowerCase();
  const dCode = String(driver.code || "").toLowerCase();
  const matched = (state.complaints || []).filter((c) => {
    if (c.assignedDriverId === driver.id) return true;
    const assigned = String(c.assignedTo || "").toLowerCase();
    if (!assigned) return false;
    if (dName && assigned.includes(dName)) return true;
    if (dCode && assigned.includes(dCode)) return true;
    return false;
  });

  return matched
    .sort((a, b) => {
      const aActive = a.status === "Assigned" || a.status === "Open";
      const bActive = b.status === "Assigned" || b.status === "Open";
      if (aActive !== bActive) return aActive ? -1 : 1;
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    })
    .map((c) => {
      const area = c.areaId ? state.areas.find((a) => a.id === c.areaId) : null;
      return {
        ...enrichComplaintWithSla(c),
        lat: area?.lat ?? null,
        lng: area?.lng ?? null,
        street: area?.street || ""
      };
    });
}

// ── Assigned Route, Stops & Current Trip ──────────────────
router.get(
  "/me/route",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { driver, route, vehicle, trip } = getDriverContext(state, req.user.sub);
    const { pinHash: _ignored, ...rawDriver } = driver;
    const safeDriver = {
      ...rawDriver,
      origin: rawDriver.origin || route?.origin || null,
      destination: rawDriver.destination || route?.destination || null
    };
    const stops = route ? getRouteStops(state.areas, route.id) : [];

    res.json({
      ok: true,
      data: {
        driver: safeDriver,
        route,
        vehicle,
        trip: trip
          ? { ...trip, stopStatuses: trip.stopStatuses || {} }
          : route
          ? {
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
            }
          : null,
        stops,
        geofenceAutoComplete: state.settings.geofenceAutoComplete,
        vehicleIssues: state.vehicleIssues.filter((vi) => vi.driverId === driver.id),
        assignedComplaints: getDriverAssignedComplaints(state, driver)
      }
    });
  })
);

// ── Assigned Return-Pickup Complaints for Driver ──────────
router.get(
  "/complaints",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { driver } = getDriverContext(state, req.user.sub);
    res.json({ ok: true, data: getDriverAssignedComplaints(state, driver) });
  })
);

router.patch(
  "/complaints/:id/resolve",
  asyncHandler(async (req, res) => {
    const note = optionalString(req.body?.note, 400);
    const { complaint, auditEntry } = store.mutate((state) => {
      const { driver } = getDriverContext(state, req.user.sub);
      const target = state.complaints.find((c) => c.id === req.params.id);
      if (!target) throw new AppError(404, "Complaint not found.", "NOT_FOUND");

      const assigned = String(target.assignedTo || "").toLowerCase();
      const owns =
        target.assignedDriverId === driver.id ||
        (driver.name && assigned.includes(driver.name.toLowerCase())) ||
        (driver.code && assigned.includes(driver.code.toLowerCase()));
      if (!owns) {
        throw new AppError(403, "This complaint is not assigned to you.", "FORBIDDEN");
      }

      target.status = "Resolved";
      target.adminNote = note
        ? `Cleared by ${driver.name}: ${note}`
        : `Return pickup completed and cleared by ${driver.name} (${driver.code}).`;
      target.updatedAt = Date.now();

      const audit = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Complaint",
        target: target.id,
        detail: `Resolved assigned return pickup (${target.areaName || target.ward})${note ? `: ${note}` : ""}`
      });

      const area = target.areaId ? state.areas.find((a) => a.id === target.areaId) : null;
      return {
        complaint: {
          ...enrichComplaintWithSla(target),
          lat: area?.lat ?? null,
          lng: area?.lng ?? null,
          street: area?.street || ""
        },
        auditEntry: audit
      };
    });

    emitEvent("complaint:updated", complaint, ["admin"]);
    if (complaint.ward) {
      const { phone, ...publicCmp } = complaint;
      emitEvent("complaint:updated", { ...publicCmp, phoneMasked: phone ? maskPhone(phone) : "" }, [`ward:${complaint.ward}`]);
    }
    emitEvent("audit:entry", auditEntry, ["admin"]);

    res.json({ ok: true, data: complaint });
  })
);

// ── Start / Stop / Reset Trip ─────────────────────────────
router.post(
  "/trip/start",
  asyncHandler(async (req, res) => {
    const result = store.mutate((state) => {
      const { driver, route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!route || !trip) throw new AppError(400, "No route assigned to this driver.", "NO_ROUTE");

      const now = Date.now();
      trip.active = true;
      trip.startedAt = now;
      trip.endedAt = null;
      trip.lastUpdated = now;
      trip.locationSharing = true;

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Route",
        target: route.name,
        detail: "Started live collection trip"
      });
      return { route, trip, auditEntry };
    });

    await delCachePrefix("cw:routes:");
    emitEvent("trip:status", { routeId: result.route.id, trip: result.trip }, [
      "admin",
      `route:${result.route.id}`,
      `ward:${result.route.ward}`
    ]);
    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    res.json({ ok: true, data: result.trip });
  })
);

router.post(
  "/trip/stop",
  asyncHandler(async (req, res) => {
    const result = store.mutate((state) => {
      const { driver, route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!route || !trip) throw new AppError(400, "No route assigned to this driver.", "NO_ROUTE");

      const now = Date.now();
      trip.active = false;
      trip.endedAt = now;
      trip.lastUpdated = now;
      trip.locationSharing = false;

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Route",
        target: route.name,
        detail: "Ended collection trip (location sharing paused)"
      });
      return { route, trip, auditEntry };
    });

    await delCachePrefix("cw:routes:");
    emitEvent("trip:status", { routeId: result.route.id, trip: result.trip }, [
      "admin",
      `route:${result.route.id}`,
      `ward:${result.route.ward}`
    ]);
    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    res.json({ ok: true, data: result.trip });
  })
);

router.post(
  "/trip/reset",
  asyncHandler(async (req, res) => {
    const result = store.mutate((state) => {
      const { driver, route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!route || !trip) throw new AppError(400, "No route assigned to this driver.", "NO_ROUTE");

      const stops = getRouteStops(state.areas, route.id);
      const resetStatuses = {};
      for (const s of stops) {
        resetStatuses[s.id] = {
          status: "pending",
          completedAt: null,
          note: "",
          autoCompleted: false,
          needsConfirmation: false
        };
      }
      trip.stopStatuses = resetStatuses;
      trip.delayMinutes = 0;
      trip.delayReason = "";
      trip.progress = 0;
      trip.lastUpdated = Date.now();

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Route",
        target: route.name,
        detail: `Reset all ${stops.length} stop(s) back to pending`
      });
      return { route, trip, auditEntry };
    });

    await delCachePrefix("cw:routes:");
    emitEvent("trip:status", { routeId: result.route.id, trip: result.trip }, [
      "admin",
      `route:${result.route.id}`,
      `ward:${result.route.ward}`
    ]);
    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    res.json({ ok: true, data: result.trip });
  })
);

// ── Toggle Location Sharing (Privacy Control) ─────────────
router.patch(
  "/trip/location-sharing",
  asyncHandler(async (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const { route, trip } = store.mutate((state) => {
      const ctx = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!ctx.route || !ctx.trip) throw new AppError(400, "No route assigned.", "NO_ROUTE");
      ctx.trip.locationSharing = enabled;
      ctx.trip.lastUpdated = Date.now();
      return { route: ctx.route, trip: ctx.trip };
    });
    await delCachePrefix("cw:routes:");
    emitEvent("trip:status", { routeId: route.id, trip }, [
      "admin",
      `route:${route.id}`,
      `ward:${route.ward}`
    ]);
    res.json({ ok: true, data: trip });
  })
);

// ── Live GPS Ping + Server-Side Geofence Auto-Complete ────
router.post(
  "/trip/location",
  asyncHandler(async (req, res) => {
    const { lat, lng } = validateLatLng(req.body?.lat, req.body?.lng);
    const speedKmh = req.body?.speedKmh != null && Number.isFinite(Number(req.body.speedKmh))
      ? Number(req.body.speedKmh)
      : null;
    const accuracyM = req.body?.accuracyM != null && Number.isFinite(Number(req.body.accuracyM))
      ? Number(req.body.accuracyM)
      : null;
    const now = Date.now();

    const { route, trip, triggered } = store.mutate((state) => {
      const ctx = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!ctx.route || !ctx.trip) throw new AppError(400, "No route assigned.", "NO_ROUTE");
      if (!ctx.trip.active) {
        throw new AppError(400, "Trip must be started before sending live GPS pings.", "TRIP_INACTIVE");
      }

      ctx.trip.lastLat = lat;
      ctx.trip.lastLng = lng;
      ctx.trip.lastUpdated = now;
      ctx.trip.locationSharing = true;
      const routeStops = getRouteStops(state.areas, ctx.route.id);
      if (routeStops.length > 0) {
        const completedCount = routeStops.filter(
          (s) => ctx.trip.stopStatuses?.[s.id]?.status === "completed"
        ).length;
        ctx.trip.progress = Number((completedCount / routeStops.length).toFixed(3));
      }

      state.gpsPings.push({
        routeId: ctx.route.id,
        driverId: ctx.driver.id,
        lat,
        lng,
        speedKmh,
        accuracyM,
        recordedAt: now
      });
      if (state.gpsPings.length > 2000) {
        state.gpsPings = state.gpsPings.slice(-2000);
      }

      const autoStops = evaluateGeofence(state, ctx.route.id, lat, lng, now);
      return { route: ctx.route, trip: ctx.trip, triggered: autoStops };
    });

    await delCachePrefix("cw:routes:");
    emitEvent(
      "trip:location",
      {
        routeId: route.id,
        active: true,
        locationSharing: true,
        lat,
        lng,
        lastUpdated: now,
        progress: trip.progress
      },
      ["admin", `route:${route.id}`, `ward:${route.ward}`]
    );

    for (const hit of triggered) {
      emitEvent("geofence:triggered", hit, ["admin", `route:${route.id}`, `ward:${hit.ward}`]);
      emitEvent("audit:entry", hit.auditEntry, ["admin"]);
      await dispatchPushAlert(store.getState(), {
        type: "arrival",
        ward: hit.ward,
        areaId: hit.stopId,
        title: `Collection reached ${hit.stopName}`,
        body: `Truck entered the ${hit.radiusMeters}m geofence zone.`
      });
    }

    res.json({
      ok: true,
      data: {
        routeId: route.id,
        lastLat: lat,
        lastLng: lng,
        lastUpdated: now,
        geofenceTriggered: triggered.map(({ auditEntry: _a, ...rest }) => rest)
      }
    });
  })
);

// ── Simulate Geofence Entry (Demo Helper) ─────────────────
router.post(
  "/trip/simulate-geofence",
  asyncHandler(async (req, res) => {
    const result = store.mutate((state) => {
      const { route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!route || !trip) throw new AppError(400, "No route assigned.", "NO_ROUTE");
      if (!state.settings?.geofenceAutoComplete) {
        throw new AppError(400, "Geofence auto-complete is currently disabled by Admin.", "GEOFENCE_DISABLED");
      }
      const stops = getRouteStops(state.areas, route.id);
      const nextPending = stops.find(
        (s) => (trip.stopStatuses?.[s.id]?.status || "pending") === "pending"
      );
      if (!nextPending) {
        throw new AppError(400, "No pending stops remaining on this route.", "NO_PENDING_STOPS");
      }

      const now = Date.now();
      trip.active = true;
      trip.lastLat = nextPending.lat;
      trip.lastLng = nextPending.lng;
      trip.lastUpdated = now;
      const triggered = evaluateGeofence(state, route.id, nextPending.lat, nextPending.lng, now);
      return {
        route,
        trip,
        nextPending,
        triggered,
        stopState: trip.stopStatuses[nextPending.id]
      };
    });

    await delCachePrefix("cw:routes:");
    for (const hit of result.triggered) {
      emitEvent("geofence:triggered", hit, ["admin", `route:${result.route.id}`, `ward:${hit.ward}`]);
      emitEvent("stop:updated", {
        routeId: result.route.id,
        areaId: hit.stopId,
        stopState: result.trip.stopStatuses[hit.stopId]
      }, ["admin", `route:${result.route.id}`, `ward:${hit.ward}`]);
      emitEvent("audit:entry", hit.auditEntry, ["admin"]);
    }

    res.json({
      ok: true,
      data: {
        triggered: result.triggered.map(({ auditEntry: _a, ...rest }) => rest),
        trip: result.trip
      }
    });
  })
);

// ── Stop Status Updates (Done / Confirm Geofence / Delay / Undo) ──
router.patch(
  "/stops/:areaId",
  asyncHandler(async (req, res) => {
    const areaId = req.params.areaId;
    const action = requireEnum(
      req.body?.action,
      ["complete", "confirm_geofence", "delay", "undo"],
      "action"
    );
    const note = optionalString(req.body?.note, 400);
    const delayMinutes =
      req.body?.delayMinutes != null
        ? validateIntRange(req.body.delayMinutes, 1, 240, "delayMinutes")
        : 15;
    const delayReason = optionalString(req.body?.delayReason, 200) || "Traffic congestion";
    const proofPhotoUrl = req.body?.proofPhoto ? saveDataUrlImage(req.body.proofPhoto, "proof") : null;
    const qrCode = optionalString(req.body?.qrCode, 120);

    const result = store.mutate((state) => {
      const { driver, route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!route || !trip) throw new AppError(400, "No route assigned.", "NO_ROUTE");
      const stop = state.areas.find((a) => a.id === areaId && a.routeId === route.id);
      if (!stop) throw new AppError(404, "Stop not found on your assigned route.", "NOT_FOUND");

      const now = Date.now();
      let detail = "";

      if (action === "complete") {
        trip.stopStatuses[stop.id] = {
          status: "completed",
          completedAt: now,
          note,
          autoCompleted: false,
          needsConfirmation: false,
          proofPhoto: proofPhotoUrl || trip.stopStatuses[stop.id]?.proofPhoto || null,
          qrCode: qrCode || trip.stopStatuses[stop.id]?.qrCode || null
        };
        const routeStops = getRouteStops(state.areas, route.id);
        const completedCount = routeStops.filter(
          (s) => trip.stopStatuses?.[s.id]?.status === "completed"
        ).length;
        trip.progress = routeStops.length ? Number((completedCount / routeStops.length).toFixed(3)) : 0;
        trip.lastUpdated = now;
        detail = qrCode
          ? `Marked completed with QR proof (${qrCode})`
          : proofPhotoUrl
          ? "Marked completed with photo proof"
          : "Manually marked stop completed";
      } else if (action === "confirm_geofence") {
        const cur = trip.stopStatuses[stop.id] || { status: "completed", completedAt: now };
        trip.stopStatuses[stop.id] = {
          ...cur,
          status: "completed",
          completedAt: cur.completedAt || now,
          note: "Confirmed by driver after geofence trigger",
          needsConfirmation: false,
          proofPhoto: proofPhotoUrl || cur.proofPhoto || null,
          qrCode: qrCode || cur.qrCode || null
        };
        trip.lastUpdated = now;
        detail = "Confirmed geofence auto-complete";
      } else if (action === "delay") {
        trip.delayMinutes = delayMinutes;
        trip.delayReason = delayReason;
        trip.lastUpdated = now;
        trip.stopStatuses[stop.id] = {
          status: "delayed",
          completedAt: null,
          note: note || `${delayReason} (+${delayMinutes}m)`,
          autoCompleted: false,
          needsConfirmation: false
        };
        detail = `Marked delayed (+${delayMinutes}m): ${delayReason}`;
      } else if (action === "undo") {
        trip.stopStatuses[stop.id] = {
          status: "pending",
          completedAt: null,
          note: "",
          autoCompleted: false,
          needsConfirmation: false
        };
        trip.lastUpdated = now;
        detail = note || "Driver corrected stop back to pending";
      }

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Route",
        target: stop.name,
        detail
      });

      return { route, stop, stopState: trip.stopStatuses[stop.id], auditEntry, trip };
    });

    await delCachePrefix("cw:routes:");
    emitEvent(
      "stop:updated",
      { routeId: result.route.id, areaId: result.stop.id, stopState: result.stopState },
      ["admin", `route:${result.route.id}`, `ward:${result.stop.ward}`]
    );
    emitEvent(
      "trip:status",
      { routeId: result.route.id, trip: result.trip },
      ["admin", `route:${result.route.id}`, `ward:${result.stop.ward}`]
    );
    emitEvent("audit:entry", result.auditEntry, ["admin"]);

    if (action === "delay") {
      await dispatchPushAlert(store.getState(), {
        type: "delay",
        ward: result.stop.ward,
        areaId: result.stop.id,
        title: `Delay alert · ${result.stop.name}`,
        body: `Running ~${delayMinutes} min late (${delayReason}).`
      });
    }

    res.json({
      ok: true,
      data: {
        stopId: result.stop.id,
        stopState: result.stopState,
        trip: result.trip
      }
    });
  })
);

// ── Idempotent Offline Sync Queue Batch Endpoint ──────────
router.post(
  "/sync",
  asyncHandler(async (req, res) => {
    const events = Array.isArray(req.body?.events) ? req.body.events : null;
    if (!events || events.length === 0) {
      throw new AppError(400, "events array is required and must be non-empty.", "VALIDATION_ERROR");
    }

    const summary = store.mutate((state) => {
      const { driver, route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!route || !trip) throw new AppError(400, "No route assigned.", "NO_ROUTE");
      if (!state.syncEvents) state.syncEvents = {};

      const validStopIds = new Set(getRouteStops(state.areas, route.id).map((s) => s.id));
      const applied = [];
      const skipped = [];
      const updatedStopIds = new Set();

      for (const evt of events.slice(0, 100)) {
        const key = String(evt?.idempotencyKey || evt?.id || "").trim();
        if (!key) continue;
        if (state.syncEvents[key]) {
          skipped.push(key);
          continue;
        }

        const now = Number.isFinite(Number(evt.createdAt)) ? Number(evt.createdAt) : Date.now();
        if (evt.type === "trip_start") {
          trip.active = true;
          trip.startedAt = now;
          trip.endedAt = null;
          trip.locationSharing = true;
          trip.lastUpdated = Math.max(trip.lastUpdated || 0, now);
        } else if (evt.type === "trip_stop") {
          trip.active = false;
          trip.endedAt = now;
          trip.locationSharing = false;
          trip.lastUpdated = Math.max(trip.lastUpdated || 0, now);
        } else if (evt.type === "trip_reset") {
          const resetStatuses = {};
          for (const stopId of validStopIds) {
            resetStatuses[stopId] = {
              status: "pending",
              completedAt: null,
              note: "",
              autoCompleted: false,
              needsConfirmation: false
            };
            updatedStopIds.add(stopId);
          }
          trip.stopStatuses = resetStatuses;
          trip.delayMinutes = 0;
          trip.delayReason = "";
          trip.progress = 0;
          trip.lastUpdated = Math.max(trip.lastUpdated || 0, now);
        } else if (evt.type === "stop_status" && evt.areaId && validStopIds.has(evt.areaId)) {
          if (evt.status === "completed") {
            trip.stopStatuses[evt.areaId] = {
              status: "completed",
              completedAt: now,
              note: optionalString(evt.note, 300),
              autoCompleted: false,
              needsConfirmation: false
            };
            updatedStopIds.add(evt.areaId);
          } else if (evt.status === "delayed") {
            trip.stopStatuses[evt.areaId] = {
              status: "delayed",
              completedAt: null,
              note: optionalString(evt.note, 300) || "Delayed (synced offline)",
              autoCompleted: false,
              needsConfirmation: false
            };
            if (evt.delayMinutes != null) {
              const dm = Number(evt.delayMinutes);
              if (Number.isInteger(dm) && dm >= 1 && dm <= 240) trip.delayMinutes = dm;
            }
            if (evt.delayReason) {
              trip.delayReason = optionalString(evt.delayReason, 200);
            }
            updatedStopIds.add(evt.areaId);
          } else if (evt.status === "pending") {
            trip.stopStatuses[evt.areaId] = {
              status: "pending",
              completedAt: null,
              note: "",
              autoCompleted: false,
              needsConfirmation: false
            };
            updatedStopIds.add(evt.areaId);
          }
          trip.lastUpdated = Math.max(trip.lastUpdated || 0, now);
        } else if (evt.type === "location" && evt.lat != null && evt.lng != null) {
          const nLat = Number(evt.lat);
          const nLng = Number(evt.lng);
          if (Number.isFinite(nLat) && nLat >= -90 && nLat <= 90 && Number.isFinite(nLng) && nLng >= -180 && nLng <= 180) {
            trip.lastLat = nLat;
            trip.lastLng = nLng;
            trip.lastUpdated = Math.max(trip.lastUpdated || 0, now);
          } else {
            skipped.push(key);
            continue;
          }
        } else {
          skipped.push(key);
          continue;
        }

        state.syncEvents[key] = {
          driverId: driver.id,
          type: evt.type || "generic",
          appliedAt: Date.now()
        };
        applied.push(key);
      }

      let auditEntry = null;
      if (applied.length > 0) {
        auditEntry = appendAudit(state, {
          actor: `${driver.name} (${driver.code})`,
          role: "driver",
          category: "Sync",
          target: route.name,
          detail: `Synced ${applied.length} offline queued update(s) (${skipped.length} skipped)`
        });
      }

      return { applied, skipped, route, trip, updatedStopIds: Array.from(updatedStopIds), auditEntry };
    });

    if (summary.applied.length > 0) {
      await delCachePrefix("cw:routes:");
      emitEvent("trip:status", { routeId: summary.route.id, trip: summary.trip }, [
        "admin",
        `route:${summary.route.id}`,
        `ward:${summary.route.ward}`
      ]);
      for (const stopId of summary.updatedStopIds) {
        emitEvent("stop:updated", {
          routeId: summary.route.id,
          areaId: stopId,
          stopState: summary.trip.stopStatuses[stopId]
        }, ["admin", `route:${summary.route.id}`, `ward:${summary.route.ward}`]);
      }
      if (summary.auditEntry) emitEvent("audit:entry", summary.auditEntry, ["admin"]);
    }

    res.json({
      ok: true,
      data: {
        applied: summary.applied,
        skipped: summary.skipped,
        trip: summary.trip
      }
    });
  })
);

// ── Vehicle Health & Breakdown Reports (Phase 2) ──────────
router.post(
  "/vehicle-issues",
  asyncHandler(async (req, res) => {
    const category = requireEnum(
      req.body?.category,
      [
        "Breakdown",
        "Maintenance needed",
        "Fuel issue",
        "Low fuel",
        "Tire / brake problem",
        "Tyre / brake issue",
        "Other"
      ],
      "category"
    );
    const severity = requireEnum(req.body?.severity, ["Low", "Medium", "High"], "severity");
    const description = requireString(req.body?.description, "Description", { min: 4, max: 600 });

    const result = store.mutate((state) => {
      const { driver, route, vehicle } = getDriverContext(state, req.user.sub);
      const id = nextCodeId(state.vehicleIssues, "VH", 113);
      const now = Date.now();

      const issue = {
        id,
        vehicleId: vehicle?.id || "",
        driverId: driver.id,
        routeId: route?.id || "",
        category,
        severity,
        description,
        status: "Open",
        createdAt: now,
        resolvedAt: null
      };
      state.vehicleIssues.unshift(issue);

      let notice = null;
      if (category === "Breakdown" && vehicle) {
        vehicle.status = "breakdown";
        notice = {
          id: `n-${now}`,
          type: "alert",
          ward: route?.ward || "All Wards",
          title: `Service Alert · Breakdown (${vehicle.reg})`,
          message: "Backup vehicle assignment in progress.",
          active: true,
          createdBy: driver.code,
          createdAt: now
        };
        state.notices.unshift(notice);
      }

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Vehicle",
        target: vehicle?.reg || id,
        detail: `Reported ${category} (${severity}): ${description}`
      });

      return { issue, notice, auditEntry };
    });

    await delCachePrefix("cw:routes:");
    emitEvent("vehicle:issue_created", result.issue, ["admin"]);
    if (result.notice) {
      emitEvent("notice:published", result.notice, ["admin", `ward:${result.notice.ward}`]);
    }
    emitEvent("audit:entry", result.auditEntry, ["admin"]);

    res.status(201).json({ ok: true, data: result.issue });
  })
);

// ── Blocked Road Reports ─────────────────────────────────
router.post(
  "/road-blocks",
  asyncHandler(async (req, res) => {
    const reason = requireString(req.body?.reason, "Reason", { min: 4, max: 400 });
    const severity = requireEnum(req.body?.severity || "Medium", ["Low", "Medium", "High"], "severity");
    const areaId = optionalString(req.body?.areaId, 40) || null;
    const photoUrl = req.body?.photo ? saveDataUrlImage(req.body.photo, "blk") : null;

    const result = store.mutate((state) => {
      const { driver, route, trip } = getDriverContext(state, req.user.sub, { createTrip: true });
      if (!state.roadBlocks) state.roadBlocks = [];
      const stop = areaId
        ? state.areas.find((a) => a.id === areaId && a.routeId === route?.id)
        : null;
      const now = Date.now();
      const id = nextCodeId(state.roadBlocks, "RB", 101);

      const block = {
        id,
        routeId: route?.id || null,
        areaId: stop?.id || null,
        driverId: driver.id,
        reason,
        severity,
        photo: photoUrl,
        status: "Open",
        createdAt: now
      };
      state.roadBlocks.unshift(block);

      if (stop && trip && stop.routeId === route?.id) {
        trip.delayMinutes = Math.max(trip.delayMinutes || 0, 15);
        trip.delayReason = `Road blocked: ${reason}`;
        trip.lastUpdated = now;
        trip.stopStatuses[stop.id] = {
          status: "delayed",
          completedAt: null,
          note: `Blocked road: ${reason}`,
          autoCompleted: false,
          needsConfirmation: false
        };
      }

      const notice = {
        id: `n-rb-${now}`,
        type: "alert",
        ward: stop?.ward || route?.ward || "All Wards",
        title: `Road Blocked · ${stop?.name || route?.name || "Collection Route"}`,
        message: `${reason}. Pickup may be delayed on this stretch.`,
        active: true,
        createdBy: driver.code,
        createdAt: now
      };
      state.notices.unshift(notice);

      const auditEntry = appendAudit(state, {
        actor: `${driver.name} (${driver.code})`,
        role: "driver",
        category: "Route",
        target: stop?.name || route?.name || id,
        detail: `Reported blocked road (${severity}): ${reason}`
      });

      return { block, notice, auditEntry, stop, route, trip };
    });

    await delCachePrefix("cw:routes:");
    emitEvent("notice:published", result.notice, ["admin", `ward:${result.notice.ward}`]);
    if (result.stop && result.route && result.trip) {
      emitEvent("stop:updated", {
        routeId: result.route.id,
        areaId: result.stop.id,
        stopState: result.trip.stopStatuses[result.stop.id]
      }, ["admin", `route:${result.route.id}`, `ward:${result.stop.ward}`]);
    }
    emitEvent("audit:entry", result.auditEntry, ["admin"]);
    res.status(201).json({ ok: true, data: result.block });
  })
);

export default router;
