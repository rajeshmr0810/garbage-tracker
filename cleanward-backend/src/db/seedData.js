import { env } from "../config/env.js";
import { hashSecret } from "../utils/crypto.js";

export function defaultWeek(timeStr) {
  return [
    { day: "Mon", type: "Wet + Dry", time: timeStr, status: "Scheduled" },
    { day: "Tue", type: "Wet Waste", time: timeStr, status: "Scheduled" },
    { day: "Wed", type: "Wet + Dry", time: timeStr, status: "Scheduled" },
    { day: "Thu", type: "Wet Waste", time: timeStr, status: "Scheduled" },
    { day: "Fri", type: "Wet + Dry", time: timeStr, status: "Scheduled" },
    { day: "Sat", type: "Wet + Reject", time: timeStr, status: "Scheduled" },
    { day: "Sun", type: "Holiday", time: "—", status: "Cancelled" }
  ];
}

/**
 * Clean production-ready initial database state.
 * Contains ONLY the bootstrap admin accounts so an administrator can sign in
 * and add real vehicles, drivers, routes, collection areas, and notices.
 * Zero demo/sample operational records are pre-populated.
 */
export function buildSeedDatabase() {
  const now = Date.now();

  return {
    meta: {
      version: 2,
      seededAt: now
    },
    settings: {
      geofenceAutoComplete: true,
      autoAssignComplaints: true,
      pingIntervalSec: env.pingIntervalSec,
      staleThresholdSec: env.staleThresholdSec,
      slaHours: env.slaHours
    },
    adminAccounts: [
      {
        id: "adm1",
        email: "admin@ward14.gov.in",
        passwordHash: hashSecret("cleanward2026"),
        name: "Ward Admin",
        role: "ward_admin",
        roleLabel: "Ward Admin",
        wardScope: "All Wards",
        active: true
      },
      {
        id: "adm2",
        email: "officer@municipal.gov.in",
        passwordHash: hashSecret("cleanward2026"),
        name: "Senior Officer",
        role: "senior_officer",
        roleLabel: "Senior Officer · All Wards",
        wardScope: "All Wards",
        active: true
      }
    ],
    areas: [],
    vehicles: [],
    drivers: [],
    routes: [],
    trips: {},
    gpsPings: [],
    weeklySchedule: {},
    notices: [],
    complaints: [],
    pickupConfirmations: [],
    overflowReports: [],
    ratings: [],
    vehicleIssues: [],
    backupLogs: [],
    pushSubscriptions: [],
    otpChallenges: {},
    resetChallenges: {},
    resetTokens: {},
    syncEvents: {},
    bulkPickups: [],
    greenPoints: [],
    roadBlocks: [],
    pilotChecklist: [
      { id: "q1", question: "Which ward will run the pilot?", checked: false },
      { id: "q2", question: "Has the municipality agreed to run the system?", checked: false },
      { id: "q3", question: "Do all drivers have smartphones, and who pays for mobile data?", checked: false },
      { id: "q4", question: "Are the data retention periods acceptable under local rules?", checked: false }
    ],
    auditLog: []
  };
}
