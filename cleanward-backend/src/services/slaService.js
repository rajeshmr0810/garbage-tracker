import { env } from "../config/env.js";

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
  const hours = complaint.slaHours || env.slaHours;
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

export function enrichComplaintWithSla(complaint, nowMs = Date.now()) {
  return {
    ...complaint,
    sla: getComplaintSla(complaint, nowMs)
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

export function computeSlaSummary(complaints, nowMs = Date.now()) {
  let open = 0;
  let assigned = 0;
  let resolved = 0;
  let rejected = 0;
  let overdue = 0;
  let urgent = 0;
  let metClosed = 0;
  let escalated = 0;

  for (const c of complaints) {
    const sla = getComplaintSla(c, nowMs);
    if (c.status === "Open") open++;
    if (c.status === "Assigned") assigned++;
    if (c.status === "Resolved") resolved++;
    if (c.status === "Rejected") rejected++;
    if (c.escalated) escalated++;
    if (sla.overdue) overdue++;
    if (sla.urgent) urgent++;
    if (sla.closed && sla.met) metClosed++;
  }

  const total = complaints.length;
  const closedTotal = resolved + rejected;
  return {
    total,
    open,
    assigned,
    resolved,
    rejected,
    overdue,
    urgent,
    escalated,
    resolutionRatePct: total ? Math.round((resolved / total) * 100) : 100,
    slaCompliancePct: closedTotal ? Math.round((metClosed / closedTotal) * 100) : 100
  };
}
