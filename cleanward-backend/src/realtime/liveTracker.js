import { env } from "../config/env.js";
import { store } from "../db/store.js";
import { getRouteStops, isTripStale } from "../services/etaService.js";
import { evaluateGeofence } from "../services/geofenceService.js";
import { dispatchPushAlert } from "../services/pushService.js";
import { delCachePrefix } from "../cache/redisClient.js";
import { emitEvent, getIO } from "./socket.js";

let tickTimer = null;
const liveMetrics = {
  startedAt: null,
  lastTickAt: null,
  tickCount: 0,
  lastStaleAlerts: []
};

const warnedStaleRoutes = new Set();

/**
 * Computes one live step toward the next pending stop only when LIVE_SIMULATION=true.
 * Disabled by default so trucks move solely from real driver GPS pings.
 */
function interpolateTowardNextStop(trip, stops) {
  const nextPending = stops.find(
    (s) => (trip.stopStatuses?.[s.id]?.status || "pending") === "pending"
  );
  if (!nextPending) return null;

  const curLat = Number.isFinite(Number(trip.lastLat)) ? Number(trip.lastLat) : Number(stops[0]?.lat);
  const curLng = Number.isFinite(Number(trip.lastLng)) ? Number(trip.lastLng) : Number(stops[0]?.lng);
  if (!Number.isFinite(curLat) || !Number.isFinite(curLng)) return null;
  const step = 0.25;
  return {
    lat: Number((curLat + (nextPending.lat - curLat) * step).toFixed(6)),
    lng: Number((curLng + (nextPending.lng - curLng) * step).toFixed(6))
  };
}

export async function runLiveTick() {
  const now = Date.now();
  liveMetrics.lastTickAt = now;
  liveMetrics.tickCount += 1;

  const simulateMovement = process.env.LIVE_SIMULATION === "true";
  const staleRoutes = [];
  const locationEvents = [];
  const geofenceHits = [];

  const state = store.getState();
  for (const route of state.routes) {
    const trip = state.trips[route.id];
    if (!trip || !trip.active) {
      warnedStaleRoutes.delete(route.id);
      continue;
    }

    // PRD Risk handling: "Driver forgets to share location → Admin alert; show fixed schedule instead"
    if (isTripStale(trip, now, state.settings?.staleThresholdSec)) {
      staleRoutes.push({
        routeId: route.id,
        routeName: route.name,
        ward: route.ward,
        lastUpdated: trip.lastUpdated,
        locationSharing: Boolean(trip.locationSharing)
      });
      continue;
    }

    warnedStaleRoutes.delete(route.id);
    if (!simulateMovement || !trip.locationSharing) continue;

    const stops = getRouteStops(state.areas, route.id);
    const nextCoord = interpolateTowardNextStop(trip, stops);
    if (!nextCoord) continue;

    trip.lastLat = nextCoord.lat;
    trip.lastLng = nextCoord.lng;
    trip.lastUpdated = now;
    trip.progress = Math.min(0.92, Number(((trip.progress || 0) + 0.06).toFixed(3)));

    state.gpsPings.push({
      routeId: route.id,
      driverId: route.driverId,
      lat: nextCoord.lat,
      lng: nextCoord.lng,
      speedKmh: 16,
      accuracyM: 12,
      source: "live-server",
      recordedAt: now
    });
    if (state.gpsPings.length > 2000) {
      state.gpsPings = state.gpsPings.slice(-2000);
    }

    locationEvents.push({
      routeId: route.id,
      ward: route.ward,
      active: true,
      locationSharing: true,
      lat: nextCoord.lat,
      lng: nextCoord.lng,
      progress: trip.progress,
      lastUpdated: now,
      serverTimeMs: now
    });

    const hits = evaluateGeofence(state, route.id, nextCoord.lat, nextCoord.lng, now);
    if (hits.length) {
      geofenceHits.push(...hits);
    }
  }

  // Only rewrite DB when simulated movement or geofence hits actually mutated state
  if (locationEvents.length || geofenceHits.length) {
    store.persist();
  }

  liveMetrics.lastStaleAlerts = staleRoutes;

  // Broadcast live locations to residents, drivers, and admins
  if (locationEvents.length || geofenceHits.length) {
    await delCachePrefix("cw:routes:");
  }
  for (const evt of locationEvents) {
    emitEvent(
      "trip:location",
      evt,
      ["admin", `route:${evt.routeId}`, `ward:${evt.ward}`]
    );
  }

  // Broadcast server-side geofence hits + arrival push alerts
  for (const hit of geofenceHits) {
    emitEvent("geofence:triggered", hit, ["admin", `route:${hit.routeId}`, `ward:${hit.ward}`]);
    emitEvent("audit:entry", hit.auditEntry, ["admin"]);
    await dispatchPushAlert(store.getState(), {
      type: "arrival",
      ward: hit.ward,
      areaId: hit.stopId,
      title: `Collection reached ${hit.stopName}`,
      body: `Truck entered the ${hit.radiusMeters}m geofence zone.`
    });
  }

  // Alert admins once per newly stale route so they don't get spammed every 30s
  for (const stale of staleRoutes) {
    if (!warnedStaleRoutes.has(stale.routeId)) {
      warnedStaleRoutes.add(stale.routeId);
      emitEvent("trip:stale", stale, ["admin", `ward:${stale.ward}`]);
    }
  }

  // Heartbeat so connected browsers know the live server is healthy
  emitEvent("server:heartbeat", {
    serverTimeMs: now,
    tickCount: liveMetrics.tickCount,
    intervalSec: env.pingIntervalSec,
    activeTrips: store.getState().routes.filter((r) => store.getState().trips[r.id]?.active).length,
    staleTrips: staleRoutes.length
  });
}

export function startLiveTracker() {
  if (tickTimer || process.env.LIVE_TICK_ENABLED === "false" || process.env.NODE_ENV === "test") {
    return;
  }
  const intervalMs = Math.max(2, env.pingIntervalSec) * 1000;
  liveMetrics.startedAt = Date.now();
  tickTimer = setInterval(() => {
    runLiveTick().catch((err) => {
      console.error("[liveTracker] tick error:", err);
    });
  }, intervalMs);
  tickTimer.unref();
}

export function stopLiveTracker() {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

export function getLiveStatus() {
  const io = getIO();
  const state = store.getState();
  const nowMs = Date.now();
  const activeRoutes = state.routes.filter((r) => state.trips[r.id]?.active);
  const staleRoutes = activeRoutes
    .filter((r) => isTripStale(state.trips[r.id], nowMs))
    .map((r) => ({
      routeId: r.id,
      routeName: r.name,
      ward: r.ward,
      lastUpdated: state.trips[r.id]?.lastUpdated || null
    }));

  return {
    running: Boolean(tickTimer),
    simulationEnabled: process.env.LIVE_SIMULATION === "true",
    intervalSec: env.pingIntervalSec,
    staleThresholdSec: env.staleThresholdSec,
    connectedClients: io ? io.engine.clientsCount : 0,
    startedAt: liveMetrics.startedAt,
    lastTickAt: liveMetrics.lastTickAt,
    tickCount: liveMetrics.tickCount,
    activeTrips: activeRoutes.length,
    staleTrips: staleRoutes.length,
    staleRoutes,
    serverTimeMs: nowMs
  };
}
