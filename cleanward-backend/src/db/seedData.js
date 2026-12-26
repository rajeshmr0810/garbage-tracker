import { env } from "../config/env.js";
import { daysAgoISO, hashSecret, todayISO } from "../utils/crypto.js";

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

export function buildSeedDatabase() {
  const now = Date.now();
  const minAgo = (m) => now - m * 60000;
  const hrAgo = (h) => now - h * 3600000;
  const secAgo = (s) => now - s * 1000;

  return {
    meta: {
      version: 2,
      seededAt: now
    },
    settings: {
      geofenceAutoComplete: true,
      pingIntervalSec: env.pingIntervalSec,
      staleThresholdSec: env.staleThresholdSec,
      slaHours: env.slaHours
    },
    adminAccounts: [
      {
        id: "adm1",
        email: "admin@ward14.gov.in",
        passwordHash: hashSecret("cleanward2026"),
        name: "Anita Rao",
        role: "ward_admin",
        roleLabel: "Ward Admin · Ward 14",
        wardScope: "Ward 14",
        active: true
      },
      {
        id: "adm2",
        email: "officer@municipal.gov.in",
        passwordHash: hashSecret("cleanward2026"),
        name: "Vikram Deshmukh",
        role: "senior_officer",
        roleLabel: "Senior Officer · All Wards",
        wardScope: "All Wards",
        active: true
      }
    ],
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
      { id: "d1", code: "DRV-104", pinHash: hashSecret("1234"), name: "Rajesh K.", phone: "9845011223", vehicleId: "v1", routeId: "r1", onTimePct: 94, avgStopMin: 14, tripsThisWeek: 6, rating: 4.6, active: true },
      { id: "d2", code: "DRV-118", pinHash: hashSecret("1234"), name: "Suresh M.", phone: "9845044556", vehicleId: "v2", routeId: "r2", onTimePct: 86, avgStopMin: 17, tripsThisWeek: 5, rating: 4.2, active: true },
      { id: "d3", code: "DRV-132", pinHash: hashSecret("1234"), name: "Mahesh N.", phone: "9845077889", vehicleId: "v3", routeId: null, onTimePct: 91, avgStopMin: 15, tripsThisWeek: 4, rating: 4.5, active: true }
    ],
    routes: [
      { id: "r1", name: "Route 14-A · Jayanagar East", ward: "Ward 14", vehicleId: "v1", driverId: "d1", startScheduled: "07:00" },
      { id: "r2", name: "Route 15-B · Basavanagudi", ward: "Ward 15", vehicleId: "v2", driverId: "d2", startScheduled: "07:10" }
    ],
    trips: {
      r1: {
        active: true,
        startedAt: minAgo(38),
        endedAt: null,
        lastUpdated: secAgo(18),
        progress: 0.34,
        delayMinutes: 8,
        delayReason: "Morning traffic near South End Circle",
        avgMinPerStop: 15,
        locationSharing: true,
        lastLat: 12.9319,
        lastLng: 77.5835,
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
        endedAt: null,
        lastUpdated: secAgo(165),
        progress: 0.35,
        delayMinutes: 14,
        delayReason: "",
        avgMinPerStop: 18,
        locationSharing: true,
        lastLat: 12.9421,
        lastLng: 77.5698,
        stopStatuses: {
          a7: { status: "completed", completedAt: minAgo(31), note: "", autoCompleted: false, needsConfirmation: false },
          a8: { status: "delayed", completedAt: null, note: "Road repair blocking turn", autoCompleted: false, needsConfirmation: false },
          a9: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false }
        }
      }
    },
    gpsPings: [],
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
        createdBy: "admin@ward14.gov.in",
        createdAt: minAgo(14)
      },
      {
        id: "n2",
        type: "holiday",
        ward: "All Wards",
        title: "Holiday Schedule · Republic Day (Jan 26)",
        message: "Regular doorstep pickup is paused on Jan 26. Wet & dry waste collection will resume on Jan 27 at regular morning timings.",
        active: true,
        createdBy: "officer@municipal.gov.in",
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
        slaHours: env.slaHours,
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
        slaHours: env.slaHours,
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
        slaHours: env.slaHours,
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
        slaHours: env.slaHours,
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
        slaHours: env.slaHours,
        escalated: false,
        createdAt: minAgo(32),
        updatedAt: minAgo(32)
      }
    ],
    pickupConfirmations: [
      { id: "PC-101", areaId: "a1", date: todayISO(), answer: "yes", driverStatus: "completed", mismatch: false, createdAt: minAgo(21) },
      { id: "PC-102", areaId: "a2", date: todayISO(), answer: "no", driverStatus: "completed", mismatch: true, createdAt: minAgo(6) },
      { id: "PC-103", areaId: "a7", date: todayISO(), answer: "yes", driverStatus: "completed", mismatch: false, createdAt: minAgo(18) }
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
        createdAt: minAgo(95),
        resolvedAt: null
      }
    ],
    backupLogs: [],
    pushSubscriptions: [],
    otpChallenges: {},
    syncEvents: {},
    pilotChecklist: [
      { id: "q1", question: "Which ward will run the pilot?", checked: false },
      { id: "q2", question: "Has the municipality agreed to run the system?", checked: false },
      { id: "q3", question: "Do all drivers have smartphones, and who pays for mobile data?", checked: false },
      { id: "q4", question: "Are the data retention periods acceptable under local rules?", checked: false }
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
    ]
  };
}
