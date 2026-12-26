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
        area?.ward || "",
        area?.name || "",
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
