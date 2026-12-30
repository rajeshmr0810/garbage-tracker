const API_BASE = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");

const TOKEN_KEYS = {
  resident: "cleanward_token_resident",
  driver: "cleanward_token_driver",
  admin: "cleanward_token_admin"
};

export function getToken(role) {
  try {
    return localStorage.getItem(TOKEN_KEYS[role]) || null;
  } catch {
    return null;
  }
}

export function setToken(role, token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEYS[role], token);
    } else {
      localStorage.removeItem(TOKEN_KEYS[role]);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearToken(role) {
  setToken(role, null);
}

export class ApiError extends Error {
  constructor(message, status, code, data) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiFetch(path, options = {}) {
  const { method = "GET", body, tokenRole, headers = {}, signal } = options;
  const reqHeaders = { ...headers };

  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders["Content-Type"] = "application/json";
  }

  if (tokenRole) {
    const token = getToken(tokenRole);
    if (token) {
      reqHeaders.Authorization = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: reqHeaders,
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
        ? body
        : JSON.stringify(body),
    signal
  });

  let payload = null;
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    payload = await res.json().catch(() => null);
  }

  if (!res.ok || (payload && payload.ok === false)) {
    const msg =
      payload?.error?.message ||
      payload?.message ||
      `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, payload?.error?.code, payload);
  }

  return payload;
}

export async function downloadCsvFromApi(path, filename, tokenRole = "admin") {
  const headers = {};
  const token = getToken(tokenRole);
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    throw new ApiError(`Export failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const publicApi = {
  health: () => apiFetch("/health"),
  config: () => apiFetch("/config"),
  areas: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/areas${qs ? `?${qs}` : ""}`);
  },
  areaSchedule: (areaId) => apiFetch(`/areas/${encodeURIComponent(areaId)}/schedule`),
  areaEta: (areaId) => apiFetch(`/areas/${encodeURIComponent(areaId)}/eta`),
  routes: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/routes${qs ? `?${qs}` : ""}`);
  },
  wasteGuide: (q = "") =>
    apiFetch(`/waste-guide${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  notices: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/notices${qs ? `?${qs}` : ""}`);
  }
};

export const authApi = {
  sendResidentOtp: (phone) =>
    apiFetch("/auth/resident/send-otp", { method: "POST", body: { phone } }),
  verifyResidentOtp: (phone, otp) =>
    apiFetch("/auth/resident/verify-otp", { method: "POST", body: { phone, otp } }),
  driverLogin: (code, pin) =>
    apiFetch("/auth/driver/login", { method: "POST", body: { code, pin } }),
  adminLogin: (email, password) =>
    apiFetch("/auth/admin/login", { method: "POST", body: { email, password } }),
  adminForgotPassword: (identifier) =>
    apiFetch("/auth/admin/forgot-password", { method: "POST", body: { identifier } }),
  adminVerifyResetOtp: (identifier, otp) =>
    apiFetch("/auth/admin/verify-reset-otp", { method: "POST", body: { identifier, otp } }),
  adminResetPassword: (payload) =>
    apiFetch("/auth/admin/reset-password", {
      method: "POST",
      body: payload
    }),
  driverForgotPin: (identifier) =>
    apiFetch("/auth/driver/forgot-pin", { method: "POST", body: { identifier } }),
  driverVerifyResetOtp: (identifier, otp) =>
    apiFetch("/auth/driver/verify-reset-otp", { method: "POST", body: { identifier, otp } }),
  driverResetPin: (payload) =>
    apiFetch("/auth/driver/reset-pin", {
      method: "POST",
      body: payload
    }),
  updateAdminProfile: (data) =>
    apiFetch("/auth/admin/profile", { method: "PATCH", body: data, tokenRole: "admin" }),
  updateDriverProfile: (data) =>
    apiFetch("/auth/driver/profile", { method: "PATCH", body: data, tokenRole: "driver" }),
  me: (tokenRole) => apiFetch("/auth/me", { tokenRole }),
  logout: () => apiFetch("/auth/logout", { method: "POST" })
};

export const residentApi = {
  getComplaints: (phone = "") =>
    apiFetch(`/resident/complaints${phone ? `?phone=${encodeURIComponent(phone)}` : ""}`, { tokenRole: "resident" }),
  createComplaint: (data) =>
    apiFetch("/resident/complaints", { method: "POST", body: data, tokenRole: "resident" }),
  getPickupConfirmations: () => apiFetch("/resident/pickup-confirmations"),
  submitPickupConfirmation: (data) =>
    apiFetch("/resident/pickup-confirmations", { method: "POST", body: data }),
  subscribePush: (data) =>
    apiFetch("/resident/push/subscribe", { method: "POST", body: data }),
  testPush: (areaId) =>
    apiFetch("/resident/push/test", { method: "POST", body: { areaId } }),
  getOverflowReports: () => apiFetch("/resident/overflow-reports"),
  createOverflowReport: (data) =>
    apiFetch("/resident/overflow-reports", { method: "POST", body: data }),
  confirmOverflowReport: (id) =>
    apiFetch(`/resident/overflow-reports/${encodeURIComponent(id)}/confirm`, { method: "POST" }),
  getRatings: () => apiFetch("/resident/ratings"),
  createRating: (data) =>
    apiFetch("/resident/ratings", { method: "POST", body: data }),
  getBulkPickups: () => apiFetch("/resident/bulk-pickups"),
  createBulkPickup: (data) =>
    apiFetch("/resident/bulk-pickups", { method: "POST", body: data }),
  getGreenPoints: (phone = "") =>
    apiFetch(`/resident/green-points${phone ? `?phone=${encodeURIComponent(phone)}` : ""}`)
};

export const driverApi = {
  getMyRoute: () => apiFetch("/driver/me/route", { tokenRole: "driver" }),
  startTrip: () => apiFetch("/driver/trip/start", { method: "POST", tokenRole: "driver" }),
  stopTrip: () => apiFetch("/driver/trip/stop", { method: "POST", tokenRole: "driver" }),
  resetTrip: () => apiFetch("/driver/trip/reset", { method: "POST", tokenRole: "driver" }),
  setLocationSharing: (enabled) =>
    apiFetch("/driver/trip/location-sharing", {
      method: "PATCH",
      body: { enabled },
      tokenRole: "driver"
    }),
  pingLocation: (data) =>
    apiFetch("/driver/trip/location", { method: "POST", body: data, tokenRole: "driver" }),
  simulateGeofence: () =>
    apiFetch("/driver/trip/simulate-geofence", { method: "POST", tokenRole: "driver" }),
  updateStop: (areaId, data) =>
    apiFetch(`/driver/stops/${encodeURIComponent(areaId)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "driver"
    }),
  syncQueue: (events) =>
    apiFetch("/driver/sync", { method: "POST", body: { events }, tokenRole: "driver" }),
  createVehicleIssue: (data) =>
    apiFetch("/driver/vehicle-issues", { method: "POST", body: data, tokenRole: "driver" }),
  reportRoadBlock: (data) =>
    apiFetch("/driver/road-blocks", { method: "POST", body: data, tokenRole: "driver" }),
  getAssignedComplaints: () =>
    apiFetch("/driver/complaints", { tokenRole: "driver" }),
  resolveComplaint: (id, note = "") =>
    apiFetch(`/driver/complaints/${encodeURIComponent(id)}/resolve`, {
      method: "PATCH",
      body: { note },
      tokenRole: "driver"
    })
};

export const adminApi = {
  getMonitor: () => apiFetch("/admin/monitor", { tokenRole: "admin" }),
  getComplaints: (status) => {
    const qs = status && status !== "All" ? `?status=${encodeURIComponent(status)}` : "";
    return apiFetch(`/admin/complaints${qs}`, { tokenRole: "admin" });
  },
  updateComplaint: (id, data) =>
    apiFetch(`/admin/complaints/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  escalateComplaint: (id) =>
    apiFetch(`/admin/complaints/${encodeURIComponent(id)}/escalate`, {
      method: "POST",
      tokenRole: "admin"
    }),
  assignBackup: (routeId, data) =>
    apiFetch(`/admin/routes/${encodeURIComponent(routeId)}/backup`, {
      method: "POST",
      body: data,
      tokenRole: "admin"
    }),
  getVehicles: () => apiFetch("/admin/vehicles", { tokenRole: "admin" }),
  createVehicle: (data) =>
    apiFetch("/admin/vehicles", { method: "POST", body: data, tokenRole: "admin" }),
  updateVehicle: (id, data) =>
    apiFetch(`/admin/vehicles/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  deleteVehicle: (id) =>
    apiFetch(`/admin/vehicles/${encodeURIComponent(id)}`, {
      method: "DELETE",
      tokenRole: "admin"
    }),
  assignVehicleTrip: (vehicleId, data) =>
    apiFetch(`/admin/vehicles/${encodeURIComponent(vehicleId)}/assignment`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  getDrivers: () => apiFetch("/admin/drivers", { tokenRole: "admin" }),
  createDriver: (data) =>
    apiFetch("/admin/drivers", { method: "POST", body: data, tokenRole: "admin" }),
  updateDriver: (id, data) =>
    apiFetch(`/admin/drivers/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  deleteDriver: (id) =>
    apiFetch(`/admin/drivers/${encodeURIComponent(id)}`, {
      method: "DELETE",
      tokenRole: "admin"
    }),
  getRoutes: () => apiFetch("/admin/routes", { tokenRole: "admin" }),
  createRoute: (data) =>
    apiFetch("/admin/routes", { method: "POST", body: data, tokenRole: "admin" }),
  updateRoute: (id, data) =>
    apiFetch(`/admin/routes/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  deleteRoute: (id) =>
    apiFetch(`/admin/routes/${encodeURIComponent(id)}`, {
      method: "DELETE",
      tokenRole: "admin"
    }),
  reorderRouteStops: (routeId, areaIds) =>
    apiFetch(`/admin/routes/${encodeURIComponent(routeId)}/reorder-stops`, {
      method: "PATCH",
      body: { areaIds },
      tokenRole: "admin"
    }),
  getAdmins: () => apiFetch("/admin/admins", { tokenRole: "admin" }),
  createAdmin: (data) =>
    apiFetch("/admin/admins", { method: "POST", body: data, tokenRole: "admin" }),
  resolveVehicleIssue: (id) =>
    apiFetch(`/admin/vehicle-issues/${encodeURIComponent(id)}/resolve`, {
      method: "PATCH",
      tokenRole: "admin"
    }),
  updateOverflowReport: (id, status) =>
    apiFetch(`/admin/overflow-reports/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { status },
      tokenRole: "admin"
    }),
  createArea: (data) =>
    apiFetch("/admin/areas", { method: "POST", body: data, tokenRole: "admin" }),
  updateArea: (areaId, data) =>
    apiFetch(`/admin/areas/${encodeURIComponent(areaId)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  deleteArea: (areaId) =>
    apiFetch(`/admin/areas/${encodeURIComponent(areaId)}`, {
      method: "DELETE",
      tokenRole: "admin"
    }),
  setGeofenceSetting: (geofenceAutoComplete) =>
    apiFetch("/admin/settings/geofence", {
      method: "PATCH",
      body: { geofenceAutoComplete },
      tokenRole: "admin"
    }),
  getNotices: () => apiFetch("/admin/notices", { tokenRole: "admin" }),
  createNotice: (data) =>
    apiFetch("/admin/notices", { method: "POST", body: data, tokenRole: "admin" }),
  updateNotice: (id, data) =>
    apiFetch(`/admin/notices/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  deleteNotice: (id) =>
    apiFetch(`/admin/notices/${encodeURIComponent(id)}`, {
      method: "DELETE",
      tokenRole: "admin"
    }),
  getAnalytics: () => apiFetch("/admin/analytics", { tokenRole: "admin" }),
  getAuditLog: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiFetch(`/admin/audit-log${qs ? `?${qs}` : ""}`, { tokenRole: "admin" });
  },
  getPilotChecklist: () => apiFetch("/admin/pilot-checklist", { tokenRole: "admin" }),
  updatePilotChecklist: (id, checked) =>
    apiFetch(`/admin/pilot-checklist/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { checked },
      tokenRole: "admin"
    }),
  downloadComplaintsCsv: (filename) =>
    downloadCsvFromApi("/admin/exports/complaints.csv", filename, "admin"),
  downloadAuditCsv: (filename) =>
    downloadCsvFromApi("/admin/exports/audit-log.csv", filename, "admin"),
  downloadOverflowCsv: (filename) =>
    downloadCsvFromApi("/admin/exports/overflow.csv", filename, "admin"),
  downloadMonthlyReportCsv: (filename) =>
    downloadCsvFromApi("/admin/exports/monthly-report.csv", filename, "admin"),
  getBulkPickups: () => apiFetch("/admin/bulk-pickups", { tokenRole: "admin" }),
  updateBulkPickup: (id, data) =>
    apiFetch(`/admin/bulk-pickups/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: data,
      tokenRole: "admin"
    }),
  getGreenPoints: () => apiFetch("/admin/green-points", { tokenRole: "admin" }),
  awardGreenPoints: (data) =>
    apiFetch("/admin/green-points/award", {
      method: "POST",
      body: data,
      tokenRole: "admin"
    })
};

export const aiApi = {
  status: () => apiFetch("/ai/status"),
  classifyComplaint: (data) =>
    apiFetch("/ai/classify-complaint", { method: "POST", body: data }),
  wasteChat: (question) =>
    apiFetch("/ai/waste-chat", { method: "POST", body: { question } }),
  driverBriefing: () =>
    apiFetch("/ai/driver/briefing", { tokenRole: "driver" }),
  driverOptimizeRoute: (coords = null) =>
    apiFetch("/ai/driver/optimize-route", {
      method: "POST",
      body: coords || {},
      tokenRole: "driver"
    }),
  driverSuggestDelay: (note) =>
    apiFetch("/ai/driver/suggest-delay", {
      method: "POST",
      body: { note },
      tokenRole: "driver"
    }),
  adminInsights: () =>
    apiFetch("/ai/admin/insights", { tokenRole: "admin" }),
  setAutoAssignSetting: (autoAssignComplaints) =>
    apiFetch("/ai/admin/settings", {
      method: "PATCH",
      body: { autoAssignComplaints },
      tokenRole: "admin"
    }),
  autoAssignComplaints: () =>
    apiFetch("/ai/admin/auto-assign-complaints", {
      method: "POST",
      tokenRole: "admin"
    }),
  optimizeRoute: (routeId) =>
    apiFetch(`/ai/admin/optimize-route/${encodeURIComponent(routeId)}`, {
      method: "POST",
      tokenRole: "admin"
    }),
  draftNotice: (data) =>
    apiFetch("/ai/admin/draft-notice", {
      method: "POST",
      body: data,
      tokenRole: "admin"
    }),
  draftComplaintReply: (data) =>
    apiFetch("/ai/admin/draft-complaint-reply", {
      method: "POST",
      body: data,
      tokenRole: "admin"
    })
};
