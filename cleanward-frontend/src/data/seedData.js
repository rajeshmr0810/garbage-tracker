export const STORAGE_KEY = "cleanward_react_state_v2";
export const DEMO_OTP = "482910";
export const PING_INTERVAL_SEC = 30;
export const STALE_THRESHOLD_SEC = 120;
export const SLA_HOURS = 48;

export const ADMIN_ACCOUNTS = [
  {
    email: "admin@ward14.gov.in",
    password: "cleanward2026",
    name: "Anita Rao",
    role: "ward_admin",
    roleLabel: "Ward Admin · Ward 14",
    wardScope: "Ward 14"
  },
  {
    email: "officer@municipal.gov.in",
    password: "cleanward2026",
    name: "Vikram Deshmukh",
    role: "senior_officer",
    roleLabel: "Senior Officer · All Wards",
    wardScope: "All Wards"
  }
];

export function getAdminRoleLabel(role) {
  return role === "senior_officer" ? "Senior Officer" : "Ward Admin";
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function daysAgoISO(n) {
  return new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
}

export function nextCodeId(items, prefix, fallbackStart) {
  const maxNum = (items || []).reduce((max, item) => {
    const match = String(item.id || "").match(/(\d+)$/);
    const n = match ? Number(match[1]) : 0;
    return n > max ? n : max;
  }, fallbackStart - 1);
  return `${prefix}-${maxNum + 1}`;
}

export function defaultWeek(timeStr) {
  return [
    { day: "Mon", type: "Wet + Dry", time: timeStr, status: "Completed" },
    { day: "Tue", type: "Wet Waste", time: timeStr, status: "Completed" },
    { day: "Wed", type: "Wet + Dry", time: timeStr, status: "Completed" },
    { day: "Thu", type: "Wet Waste", time: timeStr, status: "Completed" },
    { day: "Fri", type: "Wet + Dry", time: timeStr, status: "Today" },
    { day: "Sat", type: "Wet + Reject", time: timeStr, status: "Scheduled" },
    { day: "Sun", type: "Holiday", time: "—", status: "Cancelled" }
  ];
}

export function appendAudit(prev, { actor, role, category, target, detail }) {
  const entry = {
    id: `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    at: Date.now(),
    actor: actor || prev.session?.adminEmail || "System",
    role: role || prev.session?.adminRole || "system",
    category,
    target,
    detail
  };
  return [entry, ...(prev.auditLog || [])].slice(0, 120);
}

export function buildDefaultState() {
  const now = Date.now();
  const minAgo = (m) => now - m * 60000;
  const hrAgo = (h) => now - h * 3600000;
  const secAgo = (s) => now - s * 1000;

  return {
    role: "resident",
    residentTab: "today",
    driverTab: "route",
    adminTab: "monitor",
    selectedAreaId: "a3",
    simulatedOffline: false,
    autoLive: true,
    geofenceAutoComplete: true,
    pushPrefs: {
      enabled: false,
      arrival: true,
      delay: true,
      holiday: true
    },
    session: {
      residentPhone: null,
      driverId: null,
      adminEmail: null,
      adminName: null,
      adminRole: null,
      adminWard: null
    },
    areas: [
      { id: "a1", ward: "Ward 14", name: "Madhavan Park North", street: "1st Main, 4th Cross", households: 185, routeId: "r1", order: 1, scheduledTime: "07:10", geofenceRadius: 90, x: 120, y: 120, lat: 12.9362, lng: 77.5831 },
      { id: "a2", ward: "Ward 14", name: "South End Circle", street: "Diagonal Rd & 9th Cross", households: 240, routeId: "r1", order: 2, scheduledTime: "07:25", geofenceRadius: 110, x: 255, y: 105, lat: 12.9348, lng: 77.5802 },
      { id: "a3", ward: "Ward 14", name: "Jayanagar East Block 3", street: "11th Main & Elephant Rock Rd", households: 310, routeId: "r1", order: 3, scheduledTime: "07:45", geofenceRadius: 100, x: 375, y: 165, lat: 12.9301, lng: 77.5855 },
      { id: "a4", ward: "Ward 14", name: "Tilak Nagar Market", street: "28th Cross & Market Lane", households: 270, routeId: "r1", order: 4, scheduledTime: "08:05", geofenceRadius: 120, x: 495, y: 125, lat: 12.9275, lng: 77.5908 },
      { id: "a5", ward: "Ward 14", name: "Ashoka Pillar Layout", street: "2nd Block East End", households: 210, routeId: "r1", order: 5, scheduledTime: "08:25", geofenceRadius: 95, x: 560, y: 245, lat: 12.9252, lng: 77.5869 },
      { id: "a6", ward: "Ward 14", name: "Byrasandra Tank Rd", street: "6th Cross Lake Side", households: 165, routeId: "r1", order: 6, scheduledTime: "08:45", geofenceRadius: 85, x: 410, y: 290, lat: 12.9228, lng: 77.5822 },
      { id: "a7", ward: "Ward 15", name: "Basavanagudi DVG Rd", street: "DVG Rd & Gandhi Bazaar", households: 290, routeId: "r2", order: 1, scheduledTime: "07:15", geofenceRadius: 100, x: 115, y: 255, lat: 12.9412, lng: 77.5718 },
      { id: "a8", ward: "Ward 15", name: "Bugle Rock Enclave", street: "Bull Temple Rd", households: 205, routeId: "r2", order: 2, scheduledTime: "07:40", geofenceRadius: 125, x: 225, y: 295, lat: 12.9429, lng: 77.5684 },
      { id: "a9", ward: "Ward 15", name: "NR Colony West", street: "5th Main & Park View", households: 230, routeId: "r2", order: 3, scheduledTime: "08:05", geofenceRadius: 95, x: 300, y: 225, lat: 12.9384, lng: 77.5661 }
    ],
    vehicles: [
      { id: "v1", reg: "KA-01-G-4021", type: "Compactor (3.5T)", status: "active", fuel: 74, assignedRouteId: "r1", backupFor: null },
      { id: "v2", reg: "KA-01-G-4058", type: "Auto Tipper (1.5T)", status: "active", fuel: 58, assignedRouteId: "r2", backupFor: null },
      { id: "v3", reg: "KA-01-G-4099", type: "Standby Compactor", status: "standby", fuel: 92, assignedRouteId: null, backupFor: null },
      { id: "v4", reg: "KA-01-G-4112", type: "Standby Tipper", status: "standby", fuel: 85, assignedRouteId: null, backupFor: null }
    ],
    drivers: [
      { id: "d1", code: "DRV-104", pin: "1234", name: "Rajesh K.", phone: "9845011223", vehicleId: "v1", routeId: "r1", onTimePct: 94, avgStopMin: 14, tripsThisWeek: 6, rating: 4.6 },
      { id: "d2", code: "DRV-118", pin: "1234", name: "Suresh M.", phone: "9845044556", vehicleId: "v2", routeId: "r2", onTimePct: 86, avgStopMin: 17, tripsThisWeek: 5, rating: 4.2 },
      { id: "d3", code: "DRV-132", pin: "1234", name: "Mahesh N.", phone: "9845077889", vehicleId: "v3", routeId: null, onTimePct: 91, avgStopMin: 15, tripsThisWeek: 4, rating: 4.5 }
    ],
    routes: [
      { id: "r1", name: "Route 14-A · Jayanagar East", ward: "Ward 14", vehicleId: "v1", driverId: "d1", startScheduled: "07:00" },
      { id: "r2", name: "Route 15-B · Basavanagudi", ward: "Ward 15", vehicleId: "v2", driverId: "d2", startScheduled: "07:10" }
    ],
    trips: {
      r1: {
        active: true,
        startedAt: minAgo(38),
        lastUpdated: secAgo(18),
        progress: 0.34,
        delayMinutes: 8,
        delayReason: "Morning traffic near South End Circle",
        avgMinPerStop: 15,
        locationSharing: true,
        stopStatuses: {
          a1: { status: "completed", completedAt: minAgo(28), note: "", autoCompleted: false, needsConfirmation: false },
          a2: { status: "completed", completedAt: minAgo(11), note: "", autoCompleted: true, needsConfirmation: true },
          a3: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false },
          a4: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false },
          a5: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false },
          a6: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false }
        }
      },
      r2: {
        active: true,
        startedAt: minAgo(45),
        lastUpdated: secAgo(165),
        progress: 0.35,
        delayMinutes: 14,
        delayReason: "",
        avgMinPerStop: 18,
        locationSharing: true,
        stopStatuses: {
          a7: { status: "completed", completedAt: minAgo(31), note: "", autoCompleted: false, needsConfirmation: false },
          a8: { status: "delayed", completedAt: null, note: "Road repair blocking turn", autoCompleted: false, needsConfirmation: false },
          a9: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false }
        }
      }
    },
    weeklySchedule: {
      a1: defaultWeek("07:10"),
      a2: defaultWeek("07:25"),
      a3: defaultWeek("07:45"),
      a4: defaultWeek("08:05"),
      a5: defaultWeek("08:25"),
      a6: defaultWeek("08:45"),
      a7: defaultWeek("07:15"),
      a8: defaultWeek("07:40"),
      a9: defaultWeek("08:05")
    },
    notices: [
      {
        id: "n1",
        type: "delay",
        ward: "Ward 14",
        title: "Minor Delay (+8 min) on Route 14-A",
        message: "Slow traffic near South End Circle signal. Vehicle KA-01-G-4021 is active and moving towards Block 3.",
        active: true,
        createdAt: minAgo(14)
      },
      {
        id: "n2",
        type: "holiday",
        ward: "All Wards",
        title: "Holiday Schedule · Republic Day (Jan 26)",
        message: "Regular doorstep pickup is paused on Jan 26. Wet & dry waste collection will resume on Jan 27 at regular morning timings.",
        active: true,
        createdAt: minAgo(1440)
      }
    ],
    complaints: [
      {
        id: "CMP-2035",
        areaId: "a4",
        phone: "9880112244",
        date: daysAgoISO(2),
        issueType: "Missed pickup",
        description: "Back lane behind vegetable market was skipped for two mornings.",
        photo: null,
        status: "Open",
        assignedTo: "",
        adminNote: "",
        rejectReason: "",
        slaHours: SLA_HOURS,
        escalated: false,
        createdAt: hrAgo(53),
        updatedAt: hrAgo(53)
      },
      {
        id: "CMP-2040",
        areaId: "a8",
        phone: "9945066778",
        date: daysAgoISO(1),
        issueType: "Incomplete collection",
        description: "Wet waste bins cleared, dry waste sacks left outside gate #14.",
        photo: null,
        status: "Assigned",
        assignedTo: "Suresh M. (KA-01-G-4058)",
        adminNote: "Queued for afternoon pickup team.",
        rejectReason: "",
        slaHours: SLA_HOURS,
        escalated: false,
        createdAt: hrAgo(44),
        updatedAt: hrAgo(12)
      },
      {
        id: "CMP-2041",
        areaId: "a3",
        phone: "9845098765",
        date: todayISO(),
        issueType: "Missed pickup",
        description: "Vehicle skipped the corner lane near 11th Main house #42.",
        photo: null,
        status: "Assigned",
        assignedTo: "Rajesh K. (KA-01-G-4021)",
        adminNote: "Driver instructed to swing back on return loop before 9:30 AM.",
        rejectReason: "",
        slaHours: SLA_HOURS,
        escalated: false,
        createdAt: minAgo(110),
        updatedAt: minAgo(45)
      },
      {
        id: "CMP-2038",
        areaId: "a4",
        phone: "9900112233",
        date: daysAgoISO(1),
        issueType: "Incomplete collection",
        description: "Dry waste bags left behind outside shop row.",
        photo: null,
        status: "Resolved",
        assignedTo: "Rajesh K. (KA-01-G-4021)",
        adminNote: "Cleared by afternoon sweep team. Confirmed with resident.",
        rejectReason: "",
        slaHours: SLA_HOURS,
        escalated: false,
        createdAt: hrAgo(28),
        updatedAt: hrAgo(14)
      },
      {
        id: "CMP-2042",
        areaId: "a8",
        phone: "9740123456",
        date: todayISO(),
        issueType: "Delayed arrival",
        description: "Truck has not arrived 45 mins past scheduled window.",
        photo: null,
        status: "Open",
        assignedTo: "",
        adminNote: "",
        rejectReason: "",
        slaHours: SLA_HOURS,
        escalated: false,
        createdAt: minAgo(32),
        updatedAt: minAgo(32)
      }
    ],
    pickupConfirmations: [
      {
        id: "PC-101",
        areaId: "a1",
        date: todayISO(),
        answer: "yes",
        driverStatus: "completed",
        mismatch: false,
        createdAt: minAgo(21)
      },
      {
        id: "PC-102",
        areaId: "a2",
        date: todayISO(),
        answer: "no",
        driverStatus: "completed",
        mismatch: true,
        createdAt: minAgo(6)
      },
      {
        id: "PC-103",
        areaId: "a7",
        date: todayISO(),
        answer: "yes",
        driverStatus: "completed",
        mismatch: false,
        createdAt: minAgo(18)
      }
    ],
    overflowReports: [
      {
        id: "OVF-309",
        areaId: "a4",
        category: "Overflowing bin",
        severity: "High",
        description: "Public bin near vegetable lane overflowing since morning.",
        lat: 12.9278,
        lng: 77.5906,
        photo: null,
        status: "Open",
        confirmations: 4,
        createdAt: minAgo(68)
      },
      {
        id: "OVF-306",
        areaId: "a6",
        category: "Roadside dumping",
        severity: "Medium",
        description: "Mixed debris dumped beside lake walking entrance.",
        lat: 12.9231,
        lng: 77.5819,
        photo: null,
        status: "Assigned",
        confirmations: 2,
        createdAt: minAgo(410)
      }
    ],
    ratings: [
      { id: "rt1", areaId: "a3", stars: 4, flags: ["On time"], comment: "Good segregation check today.", createdAt: minAgo(1400) },
      { id: "rt2", areaId: "a1", stars: 5, flags: ["On time", "Polite crew"], comment: "Very consistent this week.", createdAt: minAgo(1320) },
      { id: "rt3", areaId: "a8", stars: 2, flags: ["Missed", "Incomplete pickup"], comment: "Skipped inner cross road.", createdAt: minAgo(900) },
      { id: "rt4", areaId: "a4", stars: 4, flags: ["On time"], comment: "", createdAt: minAgo(750) }
    ],
    vehicleIssues: [
      {
        id: "VH-112",
        vehicleId: "v2",
        driverId: "d2",
        routeId: "r2",
        category: "Maintenance needed",
        severity: "Medium",
        description: "Rear hydraulic tipper latch sticks intermittently.",
        status: "Open",
        createdAt: minAgo(95)
      }
    ],
    auditLog: [
      {
        id: "AUD-INIT-3",
        at: minAgo(14),
        actor: "admin@ward14.gov.in",
        role: "ward_admin",
        category: "Notice",
        target: "n1 · Ward 14",
        detail: "Published delay advisory (+8 min) on Route 14-A"
      },
      {
        id: "AUD-INIT-2",
        at: minAgo(45),
        actor: "admin@ward14.gov.in",
        role: "ward_admin",
        category: "Complaint",
        target: "CMP-2041",
        detail: "Assigned to Rajesh K. (KA-01-G-4021) — return loop pickup"
      },
      {
        id: "AUD-INIT-1",
        at: hrAgo(12),
        actor: "officer@municipal.gov.in",
        role: "senior_officer",
        category: "Schedule",
        target: "Ward 14 · Route 14-A",
        detail: "Approved geofence auto-complete radii (85m–120m per street)"
      }
    ],
    offlineQueue: [],
    backupLogs: []
  };
}

export function fmtClock(ts) {
  return ts ? new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
}

export function fmtClockSec(ts) {
  return ts ? new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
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

export function fmtDuration(ms) {
  const abs = Math.abs(ms);
  const totalMin = Math.floor(abs / 60000);
  const hr = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  if (hr >= 24) {
    const days = Math.floor(hr / 24);
    return `${days}d ${hr % 24}h`;
  }
  if (hr > 0) return `${hr}h ${min}m`;
  return `${Math.max(1, min)}m`;
}

export function getComplaintSla(complaint, nowMs = Date.now()) {
  const hours = complaint.slaHours || SLA_HOURS;
  const dueAt = (complaint.createdAt || nowMs) + hours * 3600000;
  const isClosed = complaint.status === "Resolved" || complaint.status === "Rejected";

  if (isClosed) {
    const closedAt = complaint.updatedAt || nowMs;
    const met = closedAt <= dueAt;
    return {
      dueAt,
      remainingMs: dueAt - closedAt,
      overdue: false,
      urgent: false,
      met,
      closed: true,
      label: met ? "SLA Met" : "SLA Breached"
    };
  }

  const remainingMs = dueAt - nowMs;
  const overdue = remainingMs < 0;
  const urgent = !overdue && remainingMs <= 6 * 3600000;
  return {
    dueAt,
    remainingMs,
    overdue,
    urgent,
    met: false,
    closed: false,
    label: overdue ? `Overdue ${fmtDuration(remainingMs)}` : `${fmtDuration(remainingMs)} left`
  };
}

export function sortComplaintsBySla(complaints, nowMs = Date.now()) {
  return [...complaints].sort((a, b) => {
    const sa = getComplaintSla(a, nowMs);
    const sb = getComplaintSla(b, nowMs);
    if (sa.closed !== sb.closed) return sa.closed ? 1 : -1;
    if (sa.overdue !== sb.overdue) return sa.overdue ? -1 : 1;
    if (!sa.closed && !sb.closed) return sa.remainingMs - sb.remainingMs;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

export function isTripStale(trip, nowMs = Date.now()) {
  if (!trip || !trip.active) return false;
  if (!trip.locationSharing) return true;
  return (nowMs - trip.lastUpdated) / 1000 > STALE_THRESHOLD_SEC;
}

export function getRouteStops(areas, routeId) {
  return areas.filter((a) => a.routeId === routeId).sort((a, b) => a.order - b.order);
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
      sub: stopState.autoCompleted && stopState.needsConfirmation
        ? `Geofence detected truck passing ${area.name} (awaiting driver confirm).`
        : `Service completed for ${area.name}.`,
      stopsAway: 0,
      confidence: stopState.autoCompleted && stopState.needsConfirmation ? "Geofence Auto-Complete" : "Verified by driver",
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
      window: `${area.scheduledTime} AM`,
      sub: "Trip has not started yet. Showing fixed municipal schedule.",
      stopsAway: idx + 1,
      confidence: "Fixed Schedule",
      pct,
      completedCount,
      totalStops: stops.length,
      delayReason: ""
    };
  }
  if (isTripStale(trip, nowMs)) {
    return {
      state: "stale",
      label: "Fixed Schedule Fallback",
      window: `${area.scheduledTime} AM (est.)`,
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
    confidence: "Live GPS + Route Order",
    pct,
    completedCount,
    totalStops: stops.length,
    delayReason: trip.delayReason || stopState.note || ""
  };
}

export function compressImageFile(file) {
  return new Promise((resolve) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 540 / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = () => resolve(reader.result);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
