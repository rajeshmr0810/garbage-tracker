import { Router } from "express";
import { store } from "../db/store.js";
import { env } from "../config/env.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import {
  getRouteStops,
  getTruckCoords,
  isTripStale,
  predictArrival
} from "../services/etaService.js";
import { openApiSpec } from "../docs/openapi.js";
import { getLiveStatus } from "../realtime/liveTracker.js";
import { getCacheJson, getRedisStatus, setCacheJson } from "../cache/redisClient.js";
import { getOtpDeliveryStatus } from "../services/otpDelivery.js";
import { searchWasteGuide } from "../data/wasteGuide.js";

const router = Router();

// ── Health & Runtime Config ───────────────────────────────
router.get("/health", (_req, res) => {
  const state = store.getState();
  const dbStatus = store.getStatus();
  const redisStatus = getRedisStatus();
  res.json({
    ok: true,
    service: "cleanward-backend",
    version: "2.0.0",
    prdVersion: "Version 2 (Dec 26, 2026)",
    dbClient: dbStatus.activeBackend,
    postgresConnected: dbStatus.postgresConnected,
    redisConnected: redisStatus.connected,
    otpDelivery: getOtpDeliveryStatus(),
    uptimeSec: Math.round(process.uptime()),
    counts: {
      areas: state.areas.length,
      routes: state.routes.length,
      vehicles: state.vehicles.length,
      activeTrips: state.routes.filter((r) => state.trips[r.id]?.active).length
    }
  });
});

router.get("/db/status", (_req, res) => {
  res.json({
    ok: true,
    data: store.getStatus()
  });
});

router.get("/cache/status", (_req, res) => {
  res.json({
    ok: true,
    data: getRedisStatus()
  });
});

router.get("/config", (_req, res) => {
  const state = store.getState();
  res.json({
    ok: true,
    data: {
      pingIntervalSec: state.settings.pingIntervalSec,
      staleThresholdSec: state.settings.staleThresholdSec,
      slaHours: state.settings.slaHours,
      geofenceAutoComplete: state.settings.geofenceAutoComplete,
      minGeofenceMeters: env.minGeofenceMeters,
      maxGeofenceMeters: env.maxGeofenceMeters,
      vapidPublicKey: env.vapidPublicKey || null,
      wards: Array.from(new Set(state.areas.map((a) => a.ward)))
    }
  });
});

router.get("/docs", (_req, res) => {
  res.json(openApiSpec);
});

router.get("/live/status", (_req, res) => {
  res.json({
    ok: true,
    data: getLiveStatus()
  });
});

router.get("/waste-guide", (req, res) => {
  const q = String(req.query?.q || "");
  res.json({
    ok: true,
    data: searchWasteGuide(q)
  });
});

// ── Areas & Weekly Schedules (Public, No Login Required) ─
router.get(
  "/areas",
  asyncHandler(async (req, res) => {
    const { ward, routeId, q } = req.query;
    const cacheKey = `cw:areas:${ward || ""}:${routeId || ""}:${q || ""}`;
    const cached = await getCacheJson(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    const state = store.getState();
    const search = String(q || "").trim().toLowerCase();

    const areas = state.areas
      .filter((a) => {
        if (ward && ward !== "All Wards" && a.ward !== ward) return false;
        if (routeId && a.routeId !== routeId) return false;
        if (search && !`${a.name} ${a.street} ${a.ward}`.toLowerCase().includes(search)) {
          return false;
        }
        return true;
      })
      .map((a) => ({
        ...a,
        route: state.routes.find((r) => r.id === a.routeId) || null
      }));

    const payload = { ok: true, data: areas };
    await setCacheJson(cacheKey, payload);
    res.json(payload);
  })
);

router.get(
  "/areas/:areaId/schedule",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const area = state.areas.find((a) => a.id === req.params.areaId);
    if (!area) throw new AppError(404, "Area not found.", "NOT_FOUND");
    res.json({
      ok: true,
      data: {
        area,
        weeklySchedule: state.weeklySchedule[area.id] || []
      }
    });
  })
);

// ── Live ETA Prediction & Route Map State ─────────────────
router.get(
  "/areas/:areaId/eta",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const area = state.areas.find((a) => a.id === req.params.areaId);
    if (!area) throw new AppError(404, "Area not found.", "NOT_FOUND");

    const nowMs = Date.now();
    const route = state.routes.find((r) => r.id === area.routeId) || null;
    const vehicle = route ? state.vehicles.find((v) => v.id === route.vehicleId) || null : null;
    const trip = route ? state.trips[route.id] || null : null;
    const eta = predictArrival(state, area, nowMs);

    res.json({
      ok: true,
      data: {
        area,
        route,
        vehicle,
        trip: trip
          ? {
              active: trip.active,
              lastUpdated: trip.lastUpdated,
              stale: isTripStale(trip, nowMs),
              delayMinutes: trip.delayMinutes,
              delayReason: trip.delayReason,
              lastLat: trip.lastLat,
              lastLng: trip.lastLng
            }
          : null,
        truckCoords: route ? getTruckCoords(state.areas, state.trips, route.id) : null,
        eta,
        serverTimeMs: nowMs
      }
    });
  })
);

router.get(
  "/routes",
  asyncHandler(async (req, res) => {
    const { ward } = req.query;
    const cacheKey = `cw:routes:${ward || ""}`;
    const cached = await getCacheJson(cacheKey);
    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    const state = store.getState();
    const nowMs = Date.now();

    const routes = state.routes
      .filter((r) => !ward || ward === "All Wards" || r.ward === ward)
      .map((r) => {
        const trip = state.trips[r.id] || null;
        const stops = getRouteStops(state.areas, r.id);
        const vehicle = state.vehicles.find((v) => v.id === r.vehicleId) || null;
        return {
          ...r,
          vehicle,
          stops,
          truckCoords: getTruckCoords(state.areas, state.trips, r.id),
          trip: trip
            ? {
                ...trip,
                stale: isTripStale(trip, nowMs)
              }
            : null
        };
      });

    const payload = { ok: true, data: routes, serverTimeMs: nowMs };
    await setCacheJson(cacheKey, payload, 15);
    res.json(payload);
  })
);

// ── Active Public Notices ─────────────────────────────────
router.get(
  "/notices",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { ward } = req.query;
    const notices = state.notices.filter((n) => {
      if (!n.active) return false;
      if (ward && ward !== "All Wards" && n.ward !== "All Wards" && n.ward !== ward) return false;
      return true;
    });
    res.json({ ok: true, data: notices });
  })
);

export default router;
