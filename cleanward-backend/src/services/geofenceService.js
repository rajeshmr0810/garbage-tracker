import { getDistanceMeters, getRouteStops } from "./etaService.js";
import { appendAudit } from "./auditService.js";

/**
 * Evaluates whether a live GPS ping falls inside any pending stop's geofence radius (40m–300m).
 * If geofenceAutoComplete is enabled, marks matching stop(s) as completed with
 * `autoCompleted: true, needsConfirmation: true` so the driver can Confirm Done or Correct.
 */
export function evaluateGeofence(state, routeId, lat, lng, nowMs = Date.now()) {
  if (!state.settings?.geofenceAutoComplete) return [];
  const trip = state.trips[routeId];
  if (!trip || !trip.active) return [];

  const stops = getRouteStops(state.areas, routeId);
  const triggered = [];

  for (const stop of stops) {
    const current = trip.stopStatuses?.[stop.id] || { status: "pending" };
    if (current.status !== "pending") continue;

    const radius = stop.geofenceRadius || 100;
    const distanceMeters = getDistanceMeters(lat, lng, stop.lat, stop.lng);

    if (distanceMeters <= radius) {
      trip.stopStatuses[stop.id] = {
        status: "completed",
        completedAt: nowMs,
        note: `Auto-marked inside ${radius}m geofence (${Math.round(distanceMeters)}m from stop center)`,
        autoCompleted: true,
        needsConfirmation: true
      };
      const completedCount = stops.filter(
        (s) => trip.stopStatuses?.[s.id]?.status === "completed"
      ).length;
      trip.progress = stops.length ? Number((completedCount / stops.length).toFixed(3)) : 0;

      const auditEntry = appendAudit(state, {
        actor: "Geofence Engine",
        role: "system",
        category: "Route",
        target: `${routeId} · ${stop.name}`,
        detail: `Auto-completed stop inside ${radius}m geofence (distance ${Math.round(distanceMeters)}m; awaiting driver confirm)`
      });

      triggered.push({
        stopId: stop.id,
        stopName: stop.name,
        ward: stop.ward,
        routeId,
        radiusMeters: radius,
        distanceMeters: Math.round(distanceMeters),
        completedAt: nowMs,
        auditEntry
      });
    }
  }

  return triggered;
}
