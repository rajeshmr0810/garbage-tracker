import { env } from "../config/env.js";

export function fmtClock(ts) {
  return ts ? new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
}

export function fmtTime12(hhmm) {
  if (!hhmm || hhmm === "—") return "—";
  const m = String(hhmm).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(hhmm);
  const h24 = Number(m[1]);
  const min = m[2];
  if (!Number.isFinite(h24) || h24 < 0 || h24 > 23) return String(hhmm);
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${min} ${period}`;
}

export function fmtAgo(ts, nowMs = Date.now()) {
  if (!ts) return "never";
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return hr < 24 ? `${hr}h ago` : `${Math.floor(hr / 24)}d ago`;
}

export function getDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getRouteStops(areas, routeId) {
  return areas.filter((a) => a.routeId === routeId).sort((a, b) => a.order - b.order);
}

export function isTripStale(trip, nowMs = Date.now(), thresholdSec = env.staleThresholdSec) {
  if (!trip || !trip.active) return false;
  if (!trip.locationSharing) return true;
  return (nowMs - trip.lastUpdated) / 1000 > thresholdSec;
}

export function getTruckCoords(areas, trips, routeId) {
  const stops = getRouteStops(areas, routeId);
  const trip = trips[routeId];
  if (!stops.length) return { x: 100, y: 100, currentIdx: 0 };
  if (stops.length === 1) return { x: stops[0].x, y: stops[0].y, currentIdx: 0 };
  const firstIncomplete = stops.findIndex(
    (s) => (trip?.stopStatuses?.[s.id]?.status || "pending") !== "completed"
  );
  if (firstIncomplete === -1) {
    const last = stops[stops.length - 1];
    return { x: last.x, y: last.y, currentIdx: stops.length - 1 };
  }
  const rawSeg = Math.max(0, firstIncomplete - 0.55 + ((trip?.progress || 0) % 0.45));
  const clamped = Math.min(stops.length - 1, Math.max(0, rawSeg));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(stops.length - 1, i0 + 1);
  const frac = clamped - i0;
  return {
    x: Math.round(stops[i0].x + (stops[i1].x - stops[i0].x) * frac),
    y: Math.round(stops[i0].y + (stops[i1].y - stops[i0].y) * frac),
    currentIdx: firstIncomplete
  };
}

export function predictArrival(state, area, nowMs = Date.now()) {
  const route = state.routes.find((r) => r.id === area.routeId);
  const trip = state.trips[area.routeId];
  const stops = getRouteStops(state.areas, area.routeId);
  const idx = stops.findIndex((s) => s.id === area.id);
  const stopState = trip?.stopStatuses?.[area.id] || { status: "pending" };
  const completedCount = stops.filter(
    (s) => trip?.stopStatuses?.[s.id]?.status === "completed"
  ).length;
  const pct = stops.length ? Math.round((completedCount / stops.length) * 100) : 0;

  if (stopState.status === "completed") {
    return {
      state: "completed",
      label: "Completed Today",
      window: `Picked up ${fmtClock(stopState.completedAt)}`,
      sub:
        stopState.autoCompleted && stopState.needsConfirmation
          ? `Geofence detected truck passing ${area.name} (awaiting driver confirm).`
          : `Service completed for ${area.name}.`,
      stopsAway: 0,
      confidence:
        stopState.autoCompleted && stopState.needsConfirmation
          ? "Geofence Auto-Complete"
          : "Verified by driver",
      pct,
      completedCount,
      totalStops: stops.length,
      delayReason: ""
    };
  }

  if (!trip || !trip.active) {
    return {
      state: "scheduled",
      label: "Scheduled Window",
      window: fmtTime12(area.scheduledTime),
      sub: "Trip has not started yet. Showing fixed municipal schedule.",
      stopsAway: idx + 1,
      confidence: "Fixed Schedule",
      pct,
      completedCount,
      totalStops: stops.length,
      delayReason: ""
    };
  }

  if (isTripStale(trip, nowMs, state.settings?.staleThresholdSec || env.staleThresholdSec)) {
    return {
      state: "stale",
      label: "Fixed Schedule Fallback",
      window: `${fmtTime12(area.scheduledTime)} (est.)`,
      sub: `Vehicle location hasn't updated since ${fmtAgo(trip.lastUpdated, nowMs)}. Showing timetable fallback.`,
      stopsAway: Math.max(0, idx - completedCount + 1),
      confidence: "Location Stale · Fallback",
      pct,
      completedCount,
      totalStops: stops.length,
      delayReason: ""
    };
  }

  const firstIncomplete = stops.findIndex(
    (s) => (trip.stopStatuses[s.id]?.status || "pending") !== "completed"
  );
  const stopsAway = Math.max(0, idx - Math.max(0, firstIncomplete));
  const legRemaining = Math.max(4, Math.round((1 - (trip.progress % 0.6)) * 10));
  const delayExtra =
    stopState.status === "delayed"
      ? trip.delayMinutes || 15
      : Math.round((trip.delayMinutes || 0) * 0.6);
  const etaMin = Math.max(3, stopsAway * (trip.avgMinPerStop || 15) + legRemaining + delayExtra);
  const isDelayed = (trip.delayMinutes || 0) >= 8 || stopState.status === "delayed";

  return {
    state: isDelayed ? "delayed" : "live",
    label: isDelayed ? "Delayed · Live Estimate" : "Arriving Soon · Live Estimate",
    window: `${fmtClock(nowMs + Math.max(1, etaMin - 4) * 60000)} – ${fmtClock(nowMs + (etaMin + 8) * 60000)}`,
    sub:
      stopsAway === 0
        ? `Vehicle is heading to your street next (~${etaMin} min away).`
        : `${stopsAway} stop${stopsAway > 1 ? "s" : ""} ahead (~${etaMin} min away) on ${route?.name || "route"}.`,
    stopsAway,
    etaMinutes: etaMin,
    confidence: "Live GPS + Route Order",
    pct,
    completedCount,
    totalStops: stops.length,
    delayReason: trip.delayReason || stopState.note || ""
  };
}
