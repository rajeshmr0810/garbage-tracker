import { makeUniqueId } from "../utils/crypto.js";

const MAX_AUDIT_ENTRIES = 500;

export function appendAudit(state, { actor, role, category, target, detail }) {
  const entry = {
    id: makeUniqueId("AUD"),
    at: Date.now(),
    actor: actor || "System",
    role: role || "system",
    category: category || "System",
    target: target || "—",
    detail: String(detail || "")
  };
  if (!Array.isArray(state.auditLog)) state.auditLog = [];
  state.auditLog.unshift(entry);
  if (state.auditLog.length > MAX_AUDIT_ENTRIES) {
    state.auditLog = state.auditLog.slice(0, MAX_AUDIT_ENTRIES);
  }
  return entry;
}

export function queryAuditLog(auditLog = [], { category, role, search, limit = 100 } = {}) {
  const q = String(search || "").trim().toLowerCase();
  return auditLog
    .filter((entry) => {
      if (category && category !== "All" && entry.category !== category) return false;
      if (role && role !== "All" && entry.role !== role) return false;
      if (
        q &&
        !`${entry.actor} ${entry.target} ${entry.detail} ${entry.category}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    })
    .slice(0, Math.min(500, Math.max(1, Number(limit) || 100)));
}
