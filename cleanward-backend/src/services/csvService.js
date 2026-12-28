import { getComplaintSla, sortComplaintsBySla } from "./slaService.js";

/**
 * Neutralize spreadsheet formula injection (=, +, -, @) while quoting per RFC 4180.
 */
function csvCell(value) {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function toCsv(rows) {
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export function buildComplaintsCsv(state, nowMs = Date.now()) {
  const rows = [
    ["ComplaintID", "Ward", "Area", "Date", "IssueType", "Status", "SLA", "Escalated", "AssignedTo", "AdminNote"],
    ...sortComplaintsBySla(state.complaints, nowMs).map((c) => {
      const area = state.areas.find((a) => a.id === c.areaId);
      return [
        c.id,
        area?.ward || c.ward || "",
        area?.name || c.areaName || "",
        c.date,
        c.issueType,
        c.status,
        getComplaintSla(c, nowMs).label,
        c.escalated ? "Yes" : "No",
        c.assignedTo || "",
        c.adminNote || ""
      ];
    })
  ];
  return toCsv(rows);
}

export function buildAuditCsv(state) {
  const rows = [
    ["AuditID", "TimestampISO", "Actor", "Role", "Category", "Target", "Detail"],
    ...(state.auditLog || []).map((entry) => [
      entry.id,
      new Date(entry.at).toISOString(),
      entry.actor,
      entry.role,
      entry.category,
      entry.target,
      entry.detail
    ])
  ];
  return toCsv(rows);
}

export function buildOverflowCsv(state) {
  const rows = [
    ["ReportID", "Ward", "Area", "Category", "Severity", "Status", "Confirmations", "Lat", "Lng", "CreatedAtISO"],
    ...(state.overflowReports || []).map((r) => {
      const area = state.areas.find((a) => a.id === r.areaId);
      return [
        r.id,
        area?.ward || "",
        area?.name || "",
        r.category,
        r.severity,
        r.status,
        r.confirmations,
        r.lat,
        r.lng,
        new Date(r.createdAt).toISOString()
      ];
    })
  ];
  return toCsv(rows);
}

export function buildMonthlyWardReportCsv(state, nowMs = Date.now()) {
  const wards = Array.from(new Set([
    ...state.areas.map((a) => a.ward),
    ...state.routes.map((r) => r.ward)
  ])).filter(Boolean);

  const rows = [
    ["Ward", "Areas", "Routes", "ComplaintsTotal", "ComplaintsResolved", "OverdueSLA", "OverflowReports", "BulkPickups", "AvgRating", "GeneratedAtISO"],
    ...wards.map((ward) => {
      const wardAreaIds = new Set(state.areas.filter((a) => a.ward === ward).map((a) => a.id));
      const wardRoutes = state.routes.filter((r) => r.ward === ward);
      const cmps = state.complaints.filter((c) => wardAreaIds.has(c.areaId) || c.ward === ward);
      const resolved = cmps.filter((c) => c.status === "Resolved").length;
      const overdue = cmps.filter((c) => getComplaintSla(c, nowMs).overdue).length;
      const ovfs = (state.overflowReports || []).filter((o) => wardAreaIds.has(o.areaId));
      const bulks = (state.bulkPickups || []).filter((b) => wardAreaIds.has(b.areaId));
      const ratings = (state.ratings || []).filter((r) => wardAreaIds.has(r.areaId));
      const avgRating = ratings.length
        ? (ratings.reduce((sum, r) => sum + Number(r.stars || 0), 0) / ratings.length).toFixed(2)
        : "—";
      return [
        ward,
        wardAreaIds.size,
        wardRoutes.length,
        cmps.length,
        resolved,
        overdue,
        ovfs.length,
        bulks.length,
        avgRating,
        new Date(nowMs).toISOString()
      ];
    })
  ];
  return toCsv(rows);
}
