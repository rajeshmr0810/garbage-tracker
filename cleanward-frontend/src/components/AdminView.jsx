import React, { useEffect, useState } from "react";
import {
  AlertIcon, ChartIcon, ClipboardIcon, DownloadIcon, EditIcon, LockIcon, LogoutIcon,
  MegaphoneIcon, PlusIcon, SettingsIcon, ShieldIcon, SwapIcon, ThumbDownIcon,
  TrashIcon, TruckIcon, WifiOffIcon
} from "./Icons.jsx";
import Modal from "./Modal.jsx";
import WardMap from "./WardMap.jsx";
import LocationPickerMap from "./LocationPickerMap.jsx";
import IndiaLocationSelector from "./IndiaLocationSelector.jsx";
import { formatHierarchyWard } from "../data/indiaLocations.js";
import {
  appendAudit, defaultWeek, fmtAgo, fmtClock, fmtClockSec,
  getAdminRoleLabel, getComplaintSla, getRouteStops, isTripStale,
  sortComplaintsBySla, todayISO
} from "../data/seedData.js";
import { adminApi, aiApi, authApi, clearToken, getToken, setToken } from "../lib/api.js";
import { t } from "../data/i18n.js";

export default function AdminView({
  state,
  setState,
  nowMs,
  lang = "en",
  onRefresh,
  backendConnected,
  onRefreshAdmin,
  addToast
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState("login"); // "login" | "forgot" | "verify_otp" | "reset"
  const [resetIdentifier, setResetIdentifier] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [devResetOtp, setDevResetOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [complaintFilter, setComplaintFilter] = useState("All");
  const [auditFilter, setAuditFilter] = useState("All");
  const [driverSearch, setDriverSearch] = useState("");
  const [driverWardFilter, setDriverWardFilter] = useState("All");
  const [viewingDriver, setViewingDriver] = useState(null);
  const [managingComplaint, setManagingComplaint] = useState(null);
  const [editingArea, setEditingArea] = useState(null);
  const [editingDriver, setEditingDriver] = useState(null);
  const [editingRoute, setEditingRoute] = useState(null);
  const [editingVehicle, setEditingVehicle] = useState(null);
  const [assigningPath, setAssigningPath] = useState(null); // { vehicleId, routeId, driverId, startScheduled, fromName, fromLat, fromLng, toName, toLat, toLng, pickTarget: "from"|"to"|null }
  const [backupRouteId, setBackupRouteId] = useState(null);
  const [backupVehicleId, setBackupVehicleId] = useState("");
  const [backupReason, setBackupReason] = useState("Vehicle breakdown — backup dispatched");
  const [showAreaModal, setShowAreaModal] = useState(false);
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const [showDriverModal, setShowDriverModal] = useState(false);
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [showNoticeModal, setShowNoticeModal] = useState(false);

  const [newArea, setNewArea] = useState({
    ward: "",
    stateName: "",
    district: "",
    taluk: "",
    wardNumber: "",
    locality: "",
    name: "",
    street: "",
    routeId: "",
    scheduledTime: "07:30",
    geofenceRadius: 100,
    households: 150,
    lat: "",
    lng: ""
  });
  const [areaMapFocus, setAreaMapFocus] = useState(null);
  const [routeMapFocus, setRouteMapFocus] = useState(null);
  const [newVeh, setNewVeh] = useState({ reg: "", type: "Auto Tipper (1.5T)", status: "standby", fuel: 100 });
  const [newDriver, setNewDriver] = useState({
    code: "",
    name: "",
    phone: "",
    pin: "",
    areaFilter: "",
    vehicleMode: "existing",
    vehicleId: "",
    newVehicleReg: "",
    newVehicleType: "Auto Tipper (1.5T)",
    newVehicleFuel: 100,
    routeMode: "existing",
    routeId: "",
    newRouteName: "",
    newRouteWard: "",
    newRouteStart: "07:00",
    stateName: "",
    district: "",
    taluk: "",
    wardNumber: "",
    locality: "",
    originName: "",
    destinationName: "",
    destinationLat: "",
    destinationLng: ""
  });
  const [newRoute, setNewRoute] = useState({
    name: "",
    ward: "",
    stateName: "",
    district: "",
    taluk: "",
    wardNumber: "",
    locality: "",
    startScheduled: "07:00",
    vehicleId: "",
    newVehicleReg: "",
    driverId: "",
    stops: []
  });
  const [addStopAfterRoute, setAddStopAfterRoute] = useState(true);
  const [newNotice, setNewNotice] = useState({ type: "delay", ward: "All Wards", title: "", message: "" });
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: "", email: "", phone: "", currentPassword: "", newPassword: "" });
  const [bulkPickups, setBulkPickups] = useState([]);
  const [greenLog, setGreenLog] = useState([]);
  const [awardForm, setAwardForm] = useState({ phone: "", points: 25, sourceType: "cleanliness_drive", note: "" });
  const [aiInsights, setAiInsights] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);

  const loadAiInsights = async () => {
    if (!backendConnected || !getToken("admin")) return;
    try {
      const res = await aiApi.adminInsights();
      setAiInsights(res.data || null);
    } catch {
      // silent
    }
  };

  useEffect(() => {
    if (!backendConnected || !state.session.adminEmail || !getToken("admin")) return;
    adminApi.getBulkPickups().then((r) => setBulkPickups(r.data || [])).catch(() => {});
    adminApi.getGreenPoints().then((r) => setGreenLog(r.data || [])).catch(() => {});
    loadAiInsights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendConnected, state.session.adminEmail, state.adminTab]);

  const signInAccount = async (acctEmail, acctPassword) => {
    if (!backendConnected) {
      addToast("Backend server is offline. Start the server to sign in.", "warning");
      return;
    }
    try {
      const res = await authApi.adminLogin(acctEmail.trim(), acctPassword);
      setToken("admin", res.data.token);
      const adm = res.data.admin;
      setState((p) => ({
        ...p,
        session: {
          ...p.session,
          adminEmail: adm.email,
          adminName: adm.name,
          adminRole: adm.role,
          adminWard: adm.wardScope
        }
      }));
      if (onRefreshAdmin) await onRefreshAdmin();
      addToast(`Signed in as ${adm.name} (${getAdminRoleLabel(adm.role)}).`, "success");
    } catch (err) {
      addToast(err.message || "Invalid email or password.", "danger");
    }
  };

  if (!state.session.adminEmail || (backendConnected && !getToken("admin"))) {
    const handleAdminLogin = (e) => {
      e.preventDefault();
      signInAccount(email, password);
    };

    const handleRequestReset = async (e) => {
      e.preventDefault();
      const id = resetIdentifier.trim();
      if (id.length < 5) {
        addToast("Enter your official email or 10-digit phone number.", "warning");
        return;
      }
      setResetBusy(true);
      try {
        const res = await authApi.adminForgotPassword(id);
        setResetCode("");
        setResetToken("");
        setDevResetOtp(res.data?.devOtp || "");
        addToast(res.message || "OTP sent if account exists.", "success");
        setAuthMode("verify_otp");
      } catch (err) {
        addToast(err.message || "Could not send OTP.", "danger");
      } finally {
        setResetBusy(false);
      }
    };

    const handleVerifyResetOtp = async (e) => {
      e.preventDefault();
      if (resetCode.trim().length < 4) {
        addToast("Enter the 6-digit OTP code.", "warning");
        return;
      }
      setResetBusy(true);
      try {
        const res = await authApi.adminVerifyResetOtp(resetIdentifier.trim(), resetCode.trim());
        setResetToken(res.data?.resetToken || "");
        addToast("OTP verified! Now set your new password.", "success");
        setAuthMode("reset");
      } catch (err) {
        addToast(err.message || "Invalid or expired OTP.", "danger");
      } finally {
        setResetBusy(false);
      }
    };

    const handleConfirmReset = async (e) => {
      e.preventDefault();
      if (!resetToken) {
        addToast("Please verify your OTP first.", "warning");
        setAuthMode("verify_otp");
        return;
      }
      if (newPassword.length < 6) {
        addToast("New password must be at least 6 characters.", "warning");
        return;
      }
      if (newPassword !== confirmNewPassword) {
        addToast("Passwords do not match.", "warning");
        return;
      }
      setResetBusy(true);
      try {
        const res = await authApi.adminResetPassword({
          resetToken,
          newPassword
        });
        addToast(res.message || "Password updated! Sign in now.", "success");
        setResetCode("");
        setResetToken("");
        setNewPassword("");
        setConfirmNewPassword("");
        setPassword("");
        setAuthMode("login");
      } catch (err) {
        addToast(err.message || "Reset session expired. Please verify OTP again.", "danger");
        if (err.status === 401) setAuthMode("forgot");
      } finally {
        setResetBusy(false);
      }
    };

    return (
      <div className="auth-card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="brand-mark"><ShieldIcon /></div>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>
              {authMode === "login"
                ? "Admin Command Login"
                : authMode === "forgot"
                ? "Forgot Password"
                : authMode === "verify_otp"
                ? "Verify OTP"
                : "Set New Password"}
            </h2>
            <div className="help">
              {authMode === "login"
                ? "Sign in with your Ward Admin or Senior Officer account"
                : authMode === "forgot"
                ? "Step 1 of 3 · Enter your registered email or phone number"
                : authMode === "verify_otp"
                ? "Step 2 of 3 · Enter the 6-digit OTP to verify your identity"
                : "Step 3 of 3 · OTP verified — choose your new password"}
            </div>
          </div>
        </div>

        {authMode === "login" && (
          <form className="stack-sm" onSubmit={handleAdminLogin}>
            <div className="field">
              <label>Official Email</label>
              <input type="email" className="input" placeholder="you@municipality.gov.in" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label>Password</label>
              <input type="password" className="input" placeholder="Enter password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <div style={{ textAlign: "right", marginTop: -4 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setResetIdentifier(email);
                  setAuthMode("forgot");
                }}
              >
                Forgot password?
              </button>
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block">Enter Admin Dashboard</button>
          </form>
        )}

        {authMode === "forgot" && (
          <form className="stack-sm" onSubmit={handleRequestReset}>
            <div className="field">
              <label>Registered Email or Phone Number</label>
              <input
                type="text"
                className="input"
                placeholder="admin@municipality.gov.in or 9876543210"
                value={resetIdentifier}
                onChange={(e) => setResetIdentifier(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={resetBusy}>
              {resetBusy ? "Sending OTP…" : "Send OTP"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-block"
              onClick={() => setAuthMode("login")}
            >
              Back to Sign In
            </button>
          </form>
        )}

        {authMode === "verify_otp" && (
          <form className="stack-sm" onSubmit={handleVerifyResetOtp}>
            {devResetOtp ? (
              <div className="notice success" style={{ padding: "10px 12px" }}>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0 }}>
                    <strong>Dev Mode OTP:</strong>{" "}
                    <code className="tabular" style={{ fontSize: 16, fontWeight: 800 }}>{devResetOtp}</code>
                  </p>
                  <p className="help" style={{ margin: "4px 0 0" }}>
                    No email/SMS provider is configured yet, so OTP is displayed here in dev mode.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setResetCode(devResetOtp)}
                >
                  Auto-fill
                </button>
              </div>
            ) : (
              <div className="notice success" style={{ padding: "8px 12px" }}>
                <p>If <strong>{resetIdentifier}</strong> matches an active admin account, a 6-digit OTP was generated.</p>
              </div>
            )}
            <div className="field">
              <label>6-Digit OTP</label>
              <input
                type="text"
                maxLength={6}
                className="input tabular"
                placeholder="Enter 6-digit OTP"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={resetBusy}>
              {resetBusy ? "Verifying…" : "Verify OTP"}
            </button>
            <div className="between">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAuthMode("forgot")}>
                Resend OTP
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAuthMode("login")}>
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        {authMode === "reset" && (
          <form className="stack-sm" onSubmit={handleConfirmReset}>
            <div className="notice success" style={{ padding: "8px 12px" }}>
              <p><strong>OTP Verified!</strong> Enter your new password below.</p>
            </div>
            <div className="field">
              <label>New Password (min 6 chars)</label>
              <input
                type="password"
                minLength={6}
                className="input"
                placeholder="Enter new password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Confirm New Password</label>
              <input
                type="password"
                minLength={6}
                className="input"
                placeholder="Re-enter new password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={resetBusy}>
              {resetBusy ? "Updating…" : "Save New Password"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm btn-block" onClick={() => setAuthMode("login")}>
              Cancel
            </button>
          </form>
        )}

        <p className="help" style={{ marginTop: 14, textAlign: "center" }}>
          Protected role-based access for Ward Admins & Senior Officers.
        </p>
      </div>
    );
  }

  const isSenior = state.session.adminRole === "senior_officer";
  const roleLabel = getAdminRoleLabel(state.session.adminRole);
  const wardOptions = [
    "All Wards",
    ...Array.from(
      new Set([
        ...state.areas.map((a) => a.ward),
        ...state.routes.map((r) => r.ward)
      ].filter(Boolean))
    )
  ];

  const overdueComplaints = state.complaints.filter((c) => getComplaintSla(c, nowMs).overdue);
  const openComplaints = state.complaints.filter((c) => c.status === "Open").length;
  const openAlerts = state.vehicleIssues.filter((v) => v.status === "Open").length;
  const mismatches = (state.pickupConfirmations || []).filter((pc) => pc.mismatch);

  const driverSearchHaystack = (d) => {
    const r = state.routes.find((x) => x.id === d.routeId);
    const v = state.vehicles.find((x) => x.id === d.vehicleId);
    return [
      d.name,
      d.code,
      d.phone,
      v?.reg,
      v?.type,
      r?.name,
      r?.ward,
      r?.stateName,
      r?.district,
      r?.taluk,
      r?.wardNumber,
      r?.locality
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  };

  const filteredDriversList = state.drivers.filter((d) => {
    const q = driverSearch.trim().toLowerCase();
    if (driverWardFilter !== "All") {
      const r = state.routes.find((x) => x.id === d.routeId);
      const wardLabel = r?.ward || "";
      if (wardLabel !== driverWardFilter) return false;
    }
    if (q && !driverSearchHaystack(d).includes(q)) return false;
    return true;
  });

  const driverWardOptions = Array.from(
    new Set(state.routes.map((r) => r.ward).filter(Boolean))
  ).sort();

  const navItems = [
    { id: "monitor", label: "Live Monitor", icon: <TruckIcon /> },
    { id: "drivers", label: "Drivers", icon: <PlusIcon />, count: state.drivers.length },
    { id: "complaints", label: "Complaints & SLA", icon: <AlertIcon />, count: overdueComplaints.length || openComplaints },
    { id: "routes", label: "Routes & Backup", icon: <SwapIcon />, count: openAlerts },
    { id: "setup", label: "Setup & Areas", icon: <SettingsIcon /> },
    { id: "notices", label: "Notices", icon: <MegaphoneIcon /> },
    { id: "analytics", label: "Analytics", icon: <ChartIcon /> },
    { id: "audit", label: "Audit Log", icon: <ClipboardIcon /> }
  ];

  const openBackup = (routeId) => {
    const r = state.routes.find((x) => x.id === routeId);
    const firstCand = state.vehicles.find((v) => v.id !== r?.vehicleId);
    setBackupRouteId(routeId);
    setBackupVehicleId(firstCand?.id || "");
  };

  const openVehiclePathModal = ({ vehicleId = "", routeId = "" } = {}) => {
    const routeObj = routeId
      ? state.routes.find((x) => x.id === routeId)
      : vehicleId
      ? state.routes.find((x) => x.vehicleId === vehicleId)
      : state.routes[0] || null;
    const resolvedVehId = vehicleId || routeObj?.vehicleId || state.vehicles[0]?.id || "";
    setAssigningPath({
      vehicleId: resolvedVehId,
      routeId: routeObj?.id || "",
      driverId: routeObj?.driverId || "",
      startScheduled: String(routeObj?.startScheduled || "07:00").slice(0, 5),
      fromName: routeObj?.origin?.name || "",
      fromLat: routeObj?.origin?.lat ?? "",
      fromLng: routeObj?.origin?.lng ?? "",
      toName: routeObj?.destination?.name || "",
      toLat: routeObj?.destination?.lat ?? "",
      toLng: routeObj?.destination?.lng ?? "",
      pickTarget: "from"
    });
  };

  const confirmBackup = async (e) => {
    e.preventDefault();
    if (backendConnected && getToken("admin")) {
      try {
        await adminApi.assignBackup(backupRouteId, {
          vehicleId: backupVehicleId,
          reason: backupReason
        });
        if (onRefreshAdmin) await onRefreshAdmin();
        setBackupRouteId(null);
        addToast("Backup vehicle assigned & recorded in audit log!", "success");
      } catch (err) {
        addToast(err.message || "Backup assignment failed.", "danger");
      }
      return;
    }
    setState((prev) => {
      const r = prev.routes.find((x) => x.id === backupRouteId);
      const oldV = prev.vehicles.find((v) => v.id === r?.vehicleId);
      const newV = prev.vehicles.find((v) => v.id === backupVehicleId);
      if (!r || !newV) return prev;
      return {
        ...prev,
        routes: prev.routes.map((x) => (x.id === r.id ? { ...x, vehicleId: newV.id } : x)),
        vehicles: prev.vehicles.map((v) => {
          if (v.id === oldV?.id) return { ...v, assignedRouteId: null, status: v.status === "breakdown" ? "breakdown" : "maintenance" };
          if (v.id === newV.id) return { ...v, assignedRouteId: r.id, status: "active", backupFor: oldV?.reg || "primary" };
          return v;
        }),
        drivers: prev.drivers.map((d) => (d.id === r.driverId ? { ...d, vehicleId: newV.id } : d)),
        backupLogs: [{ at: Date.now(), text: `${r.name}: ${oldV?.reg || "—"} → ${newV.reg} (${backupReason})` }, ...prev.backupLogs],
        notices: [
          { id: `n-${Date.now()}`, type: "delay", ward: r.ward, title: `Backup Vehicle Assigned on ${r.name}`, message: `Now served by ${newV.reg}. ${backupReason}.`, active: true, createdAt: Date.now() },
          ...prev.notices
        ],
        auditLog: appendAudit(prev, {
          category: "Route",
          target: r.name,
          detail: `Reassigned vehicle ${oldV?.reg || "—"} → ${newV.reg} (${backupReason})`
        })
      };
    });
    setBackupRouteId(null);
    addToast("Backup vehicle assigned & recorded in audit log!", "success");
  };

  const escalateComplaint = async (complaint) => {
    if (!isSenior) {
      addToast("Only a Senior Officer can escalate overdue complaints.", "warning");
      return;
    }
    if (backendConnected && getToken("admin")) {
      try {
        const res = await adminApi.escalateComplaint(complaint.id);
        setState((prev) => ({
          ...prev,
          complaints: prev.complaints.map((c) => (c.id === complaint.id ? res.data : c))
        }));
        addToast(`${complaint.id} escalated for priority action.`, "warning");
      } catch (err) {
        addToast(err.message || "Could not escalate complaint.", "danger");
      }
      return;
    }
    setState((prev) => ({
      ...prev,
      complaints: prev.complaints.map((c) =>
        c.id === complaint.id
          ? {
              ...c,
              escalated: true,
              adminNote: c.adminNote
                ? `${c.adminNote} · [Escalated by Senior Officer]`
                : "Escalated by Senior Officer for immediate priority clearing.",
              updatedAt: Date.now()
            }
          : c
      ),
      auditLog: appendAudit(prev, {
        category: "Complaint",
        target: complaint.id,
        detail: "Escalated overdue SLA complaint to priority dispatch"
      })
    }));
    addToast(`${complaint.id} escalated for priority action.`, "warning");
  };

  const downloadCsv = (filename, rows) => {
    const blob = new Blob(
      [rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n")],
      { type: "text/csv;charset=utf-8;" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = async () => {
    const filename = `cleanward-report-${todayISO()}.csv`;
    if (backendConnected && getToken("admin")) {
      try {
        await adminApi.downloadComplaintsCsv(filename);
        addToast("Ward complaints & SLA CSV exported.", "success");
        return;
      } catch {
        // fallback below
      }
    }
    const rows = [
      ["ComplaintID", "Area", "Date", "IssueType", "Status", "SLA", "Escalated", "AssignedTo"],
      ...sortComplaintsBySla(state.complaints, nowMs).map((c) => [
        c.id,
        state.areas.find((a) => a.id === c.areaId)?.name || c.areaName || c.ward || "",
        c.date,
        c.issueType,
        c.status,
        getComplaintSla(c, nowMs).label,
        c.escalated ? "Yes" : "No",
        c.assignedTo || ""
      ])
    ];
    downloadCsv(filename, rows);
    addToast("Ward complaints & SLA CSV exported.", "success");
  };

  const exportAuditCsv = async () => {
    const filename = `cleanward-audit-log-${todayISO()}.csv`;
    if (backendConnected && getToken("admin")) {
      try {
        await adminApi.downloadAuditCsv(filename);
        addToast("Audit log CSV exported.", "success");
        return;
      } catch {
        // fallback below
      }
    }
    const rows = [
      ["AuditID", "Timestamp", "Actor", "Role", "Category", "Target", "Detail"],
      ...(state.auditLog || []).map((l) => [
        l.id,
        new Date(l.at).toISOString(),
        l.actor,
        l.role,
        l.category,
        l.target,
        l.detail
      ])
    ];
    downloadCsv(filename, rows);
    addToast("Audit log CSV exported.", "success");
  };

  const activeTrips = state.routes.filter((r) => state.trips[r.id]?.active).length;
  const completedStops = state.routes.reduce((acc, r) => acc + Object.values(state.trips[r.id]?.stopStatuses || {}).filter((x) => x.status === "completed").length, 0);
  const delayedStops = state.routes.reduce((acc, r) => acc + Object.values(state.trips[r.id]?.stopStatuses || {}).filter((x) => x.status === "delayed").length, 0);
  const activeComplaints = state.complaints.filter((c) => c.status === "Open" || c.status === "Assigned").length;
  const breakdownVehicles = state.vehicles.filter((v) => v.status === "breakdown");
  const staleRoutes = state.routes.filter((r) => isTripStale(state.trips[r.id], nowMs));

  const filteredComplaints = sortComplaintsBySla(
    state.complaints.filter((c) => {
      if (complaintFilter === "All") return true;
      if (complaintFilter === "Overdue") return getComplaintSla(c, nowMs).overdue;
      return c.status === complaintFilter;
    }),
    nowMs
  );

  const filteredAudit = (state.auditLog || []).filter(
    (entry) => auditFilter === "All" || entry.category === auditFilter
  );

  const resCount = state.complaints.filter((c) => c.status === "Resolved").length;
  const resRate = state.complaints.length ? Math.round((resCount / state.complaints.length) * 100) : 100;
  const totalConfirmations = (state.pickupConfirmations || []).length;
  const yesConfirmations = (state.pickupConfirmations || []).filter((p) => p.answer === "yes").length;

  return (
    <div className="admin-layout">
      <aside className="admin-nav">
        <div style={{ padding: "8px 10px 10px", borderBottom: "1px solid var(--border)", marginBottom: 6 }}>
          <div className="row-wrap" style={{ marginBottom: 3 }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, color: "var(--primary)" }}>MUNICIPAL ADMIN</span>
            <span className={`badge ${isSenior ? "blue" : "green"}`} style={{ fontSize: 10, padding: "1px 6px" }}>
              {roleLabel}
            </span>
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>{state.session.adminName || "Admin"}</div>
          <div className="help">{state.session.adminEmail}</div>
        </div>
        {navItems.map((i) => (
          <button key={i.id} className={`admin-nav-btn ${state.adminTab === i.id ? "active" : ""}`} onClick={() => setState((p) => ({ ...p, adminTab: i.id }))}>
            <span className="admin-nav-left">{i.icon}<span>{i.label}</span></span>
            {i.count > 0 ? (
              <span className={`badge ${i.id === "complaints" && overdueComplaints.length > 0 ? "red" : "amber"}`} style={{ fontSize: 10.5, padding: "1px 6px" }}>
                {i.count}
              </span>
            ) : i.phase ? (
              <span className="phase-tag">{i.phase}</span>
            ) : null}
          </button>
        ))}
        <div className="divider" style={{ margin: "8px 0" }} />
        <button
          className="admin-nav-btn"
          onClick={() => {
            clearToken("admin");
            setAuthMode("login");
            setEmail("");
            setPassword("");
            setState((p) => ({
              ...p,
              session: { ...p.session, adminEmail: null, adminName: null, adminRole: null, adminWard: null }
            }));
            addToast("Signed out — sign in with another Admin account.", "success");
          }}
        >
          <span className="admin-nav-left"><SwapIcon /><span>Switch Account</span></span>
        </button>
        <button
          className="admin-nav-btn"
          onClick={() => {
            setProfileForm({
              name: state.session.adminName || "",
              email: state.session.adminEmail || "",
              phone: "",
              currentPassword: "",
              newPassword: ""
            });
            setShowProfileModal(true);
          }}
        >
          <span className="admin-nav-left"><EditIcon /><span>{t(lang, "editProfile")}</span></span>
        </button>
        <button
          className="admin-nav-btn"
          onClick={() => {
            clearToken("admin");
            setState((p) => ({
              ...p,
              session: { ...p.session, adminEmail: null, adminName: null, adminRole: null, adminWard: null }
            }));
          }}
        >
          <span className="admin-nav-left"><LogoutIcon /><span>Sign Out</span></span>
        </button>
      </aside>

      <div className="stack">
        {state.adminTab === "monitor" && (
          <>
            <div className="card compact">
              <div className="row-wrap" style={{ gap: 10 }}>
                <div style={{ flex: "1 1 280px", position: "relative" }}>
                  <input
                    type="search"
                    className="input"
                    placeholder="Quick search driver by name, code, phone, vehicle no., route, district, taluk or ward…"
                    value={driverSearch}
                    onChange={(e) => setDriverSearch(e.target.value)}
                  />
                  {driverSearch.trim().length > 0 && (
                    <div className="picker-results" style={{ zIndex: 40 }}>
                      {filteredDriversList.length === 0 ? (
                        <div className="picker-result-item" style={{ cursor: "default" }}>
                          <span>No matching drivers for “{driverSearch}”</span>
                        </div>
                      ) : (
                        filteredDriversList.slice(0, 8).map((d) => {
                          const r = state.routes.find((x) => x.id === d.routeId);
                          const v = state.vehicles.find((x) => x.id === d.vehicleId);
                          return (
                            <button
                              key={d.id}
                              type="button"
                              className="picker-result-item"
                              onClick={() => setViewingDriver(d)}
                            >
                              <strong>{d.name} · {d.code} · {d.phone}</strong>
                              <span>
                                {v?.reg || "No vehicle"} · {r ? `${r.name} (${r.ward})` : "Unassigned route"}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setState((p) => ({ ...p, adminTab: "drivers" }))}
                >
                  All Drivers ({state.drivers.length})
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowDriverModal(true)}
                >
                  <PlusIcon /> Add Driver
                </button>
              </div>
            </div>

            <div className="grid-4">
              <div className="kpi"><div className="kpi-label">Active Trips</div><div className="kpi-val tabular">{activeTrips} / {state.routes.length}</div><div className="kpi-foot"><span className="badge green">Continuous live GPS</span></div></div>
              <div className="kpi"><div className="kpi-label">Stops Cleared</div><div className="kpi-val tabular">{completedStops} / {state.areas.length}</div><div className="kpi-foot">{Math.round((completedStops / Math.max(1, state.areas.length)) * 100)}% complete</div></div>
              <div className="kpi"><div className="kpi-label">Open / Overdue SLA</div><div className="kpi-val tabular" style={{ color: overdueComplaints.length > 0 ? "var(--danger)" : activeComplaints > 0 ? "var(--amber)" : "var(--live)" }}>{activeComplaints} <span style={{ fontSize: 15, fontWeight: 700 }}>({overdueComplaints.length} overdue)</span></div><div className="kpi-foot">Target: 85% closed in 48h</div></div>
              <div className="kpi"><div className="kpi-label">Delayed / Stale Alerts</div><div className="kpi-val tabular" style={{ color: delayedStops + staleRoutes.length > 0 ? "var(--danger)" : "var(--live)" }}>{delayedStops + staleRoutes.length}</div><div className="kpi-foot">{staleRoutes.length} stale · {delayedStops} delayed</div></div>
            </div>

            {backendConnected && aiInsights && (
              <div className="card compact" style={{ background: "var(--surface-muted)" }}>
                <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 14.5 }}>✨ AI Command Center</strong>
                    <span
                      className={`badge tabular ${
                        aiInsights.healthScore >= 85
                          ? "green"
                          : aiInsights.healthScore >= 60
                          ? "amber"
                          : "red"
                      }`}
                    >
                      Health {aiInsights.healthScore}/100 · {aiInsights.healthLabel}
                    </span>
                  </div>
                  <div className="row-wrap" style={{ gap: 10 }}>
                    <label className="switch green" title="Automatically assign new complaints to the best matching driver">
                      <input
                        type="checkbox"
                        checked={Boolean(aiInsights.autoAssignEnabled)}
                        onChange={async (e) => {
                          const enabled = e.target.checked;
                          try {
                            await aiApi.setAutoAssignSetting(enabled);
                            setAiInsights((prev) => (prev ? { ...prev, autoAssignEnabled: enabled } : prev));
                            addToast(`AI complaint auto-assign turned ${enabled ? "ON" : "OFF"}.`, "success");
                          } catch (err) {
                            addToast(err.message || "Could not update AI setting.", "danger");
                          }
                        }}
                      />
                      <span className="switch-track" />
                      <span style={{ fontSize: 12.5 }}>Auto-Assign Complaints</span>
                    </label>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={loadAiInsights}>
                      Scan Again
                    </button>
                  </div>
                </div>
                <p className="help" style={{ margin: "6px 0 8px" }}>{aiInsights.summary}</p>
                {aiInsights.anomalies?.length > 0 && (
                  <div className="row-wrap" style={{ gap: 6, marginBottom: 8 }}>
                    {aiInsights.anomalies.map((an) => (
                      <span key={an.id} className={`badge ${an.severity === "high" ? "red" : "amber"}`} title={an.detail}>
                        {an.title}
                      </span>
                    ))}
                  </div>
                )}
                {aiInsights.recommendations?.length > 0 && (
                  <div className="row-wrap" style={{ gap: 6 }}>
                    {aiInsights.recommendations.map((rec, idx) => (
                      <button
                        key={`${rec.action}-${idx}`}
                        type="button"
                        disabled={aiBusy}
                        className={`btn btn-sm ${
                          rec.tone === "danger"
                            ? "btn-danger-soft"
                            : rec.tone === "amber"
                            ? "btn-amber"
                            : rec.tone === "primary"
                            ? "btn-primary"
                            : "btn-secondary"
                        }`}
                        onClick={async () => {
                          if (rec.action === "auto_assign_complaints") {
                            setAiBusy(true);
                            try {
                              const res = await aiApi.autoAssignComplaints();
                              if (onRefreshAdmin) await onRefreshAdmin();
                              await loadAiInsights();
                              addToast(
                                res.data?.assignedCount
                                  ? `AI auto-assigned ${res.data.assignedCount} complaint(s)!`
                                  : "No unassigned open complaints found.",
                                "success"
                              );
                            } catch (err) {
                              addToast(err.message || "Auto-assign failed.", "danger");
                            } finally {
                              setAiBusy(false);
                            }
                          } else if (rec.action === "escalate_overdue") {
                            setComplaintFilter("Overdue");
                            setState((p) => ({ ...p, adminTab: "complaints" }));
                          } else if (rec.action === "draft_delay_notice") {
                            setAiBusy(true);
                            try {
                              const res = await aiApi.draftNotice({
                                type: "delay",
                                ward: rec.ward || "All Wards",
                                routeId: rec.routeId || ""
                              });
                              setNewNotice({
                                type: "delay",
                                ward: rec.ward || "All Wards",
                                title: res.data?.title || "",
                                message: res.data?.message || ""
                              });
                              setShowNoticeModal(true);
                              addToast("AI drafted a delay notice — review & publish!", "success");
                            } catch (err) {
                              addToast(err.message || "Draft failed.", "danger");
                            } finally {
                              setAiBusy(false);
                            }
                          } else if (rec.action === "optimize_route" && rec.routeId) {
                            setAiBusy(true);
                            try {
                              const res = await aiApi.optimizeRoute(rec.routeId);
                              if (onRefreshAdmin) await onRefreshAdmin();
                              await loadAiInsights();
                              addToast(
                                res.data?.changed
                                  ? `Optimized ${res.data.routeName} — saved ~${res.data.savedKm} km (~${res.data.savedMinutes} min)!`
                                  : `${res.data.routeName} is already optimal.`,
                                "success"
                              );
                            } catch (err) {
                              addToast(err.message || "Optimization failed.", "danger");
                            } finally {
                              setAiBusy(false);
                            }
                          }
                        }}
                      >
                        ✨ {rec.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {mismatches.length > 0 && (
              <div className="notice alert">
                <div><ThumbDownIcon /></div>
                <div style={{ flex: 1 }}>
                  <strong>Pickup Verification Mismatch ({mismatches.length})</strong>
                  <p>
                    Resident reported <em>Missed</em> where driver marked <em>Done</em>:{" "}
                    {mismatches.map((m) => state.areas.find((a) => a.id === m.areaId)?.name || m.areaId).join(", ")}.
                  </p>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setState((p) => ({ ...p, adminTab: "analytics" }))}>Inspect</button>
              </div>
            )}

            {overdueComplaints.length > 0 && (
              <div className="notice">
                <div><AlertIcon /></div>
                <div style={{ flex: 1 }}>
                  <strong>{overdueComplaints.length} Complaint{overdueComplaints.length > 1 ? "s" : ""} Past 48h SLA</strong>
                  <p>Overdue items are pinned to the top of Complaints & SLA.</p>
                </div>
                <button className="btn btn-amber btn-sm" onClick={() => { setComplaintFilter("Overdue"); setState((p) => ({ ...p, adminTab: "complaints" })); }}>
                  Review Overdue
                </button>
              </div>
            )}

            {breakdownVehicles.length > 0 && (
              <div className="notice alert">
                <div><AlertIcon /></div>
                <div style={{ flex: 1 }}>
                  <strong>Breakdown Alert: {breakdownVehicles.map((v) => v.reg).join(", ")}</strong>
                  <p>Reassign the affected route to a standby vehicle immediately.</p>
                </div>
                <button className="btn btn-danger btn-sm" onClick={() => setState((p) => ({ ...p, adminTab: "routes" }))}>Assign Backup</button>
              </div>
            )}

            {staleRoutes.map((r) => (
              <div key={r.id} className="notice">
                <div><WifiOffIcon /></div>
                <div style={{ flex: 1 }}>
                  <strong>Stale Location · {r.name}</strong>
                  <p>Last ping {fmtAgo(state.trips[r.id].lastUpdated, nowMs)}. Residents see fixed schedule fallback.</p>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setState((p) => ({ ...p, trips: { ...p.trips, [r.id]: { ...p.trips[r.id], lastUpdated: Date.now() } } }));
                    addToast("Driver ping received.", "success");
                  }}
                >
                  Ping Driver
                </button>
              </div>
            ))}

            <div className="grid-asymmetric">
              <WardMap state={state} showOverflow showGeofences sizeClass="tall" title="All Wards — Fleet, Geofences & Overflow Reports" nowMs={nowMs} onRefresh={onRefresh} />
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Live Trip Status</h3>
                    <p className="card-sub">Monitor late routes, add new routes & assign backups</p>
                  </div>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={state.vehicles.length === 0}
                      onClick={() => openVehiclePathModal()}
                      title={state.vehicles.length === 0 ? "Add a vehicle first" : "Assign where a vehicle goes (From → To)"}
                    >
                      From → To
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setShowRouteModal(true)}
                    >
                      <PlusIcon /> Add Route
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={state.routes.length === 0}
                      onClick={() => {
                        const first = state.routes[0];
                        setNewArea((a) => ({ ...a, ward: first?.ward || a.ward, routeId: first?.id || a.routeId }));
                        setShowAreaModal(true);
                      }}
                    >
                      <PlusIcon /> Add Stop
                    </button>
                  </div>
                </div>
                <div className="stack-sm">
                  {state.routes.map((r) => {
                    const t = state.trips[r.id];
                    const v = state.vehicles.find((x) => x.id === r.vehicleId);
                    const d = state.drivers.find((x) => x.id === r.driverId);
                    const stops = getRouteStops(state.areas, r.id);
                    const done = stops.filter((s) => t?.stopStatuses?.[s.id]?.status === "completed").length;
                    const stale = isTripStale(t, nowMs);
                    return (
                      <div key={r.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                        <div className="between"><strong>{r.name}</strong><span className={`badge ${stale ? "amber" : t?.active ? "green" : "gray"}`}>{stale ? "Location Stale" : t?.active ? "On Route" : "Idle"}</span></div>
                        <div className="help" style={{ marginTop: 4 }}>{v?.reg || "—"} · {d?.name || "—"} · {fmtAgo(t?.lastUpdated, nowMs)}</div>
                        {(r.origin?.name || r.destination?.name) && (
                          <div className="help" style={{ marginTop: 4, fontWeight: 600, color: "var(--primary)" }}>
                            Path: {r.origin?.name || "Start"} → {r.destination?.name || "End"}
                          </div>
                        )}
                        <div className="progress-row" style={{ marginTop: 8 }}>
                          <div className="between help"><span>Progress</span><span className="tabular">{done}/{stops.length} stops</span></div>
                          <div className="progress-track"><div className={`progress-fill ${stale ? "amber" : ""}`} style={{ width: `${Math.round((done / Math.max(1, stops.length)) * 100)}%` }} /></div>
                        </div>
                        <div className="row-wrap" style={{ marginTop: 10 }}>
                          {r.vehicleId && (
                            <button className="btn btn-primary btn-sm" onClick={() => openVehiclePathModal({ vehicleId: r.vehicleId, routeId: r.id })}>
                              From → To
                            </button>
                          )}
                          <button className="btn btn-secondary btn-sm" onClick={() => openBackup(r.id)}><SwapIcon /> Reassign Backup</button>
                          {t?.delayMinutes > 0 && <span className="badge amber">+{t.delayMinutes}m delay</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}

        {state.adminTab === "complaints" && (
          <>
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Complaints & SLA Timers</h3>
                  <p className="card-sub">Overdue 48h items are automatically sorted first. {!isSenior && "Senior Officer role can escalate overdue tickets."}</p>
                </div>
                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={aiBusy || !backendConnected}
                    onClick={async () => {
                      setAiBusy(true);
                      try {
                        const res = await aiApi.autoAssignComplaints();
                        if (onRefreshAdmin) await onRefreshAdmin();
                        await loadAiInsights();
                        addToast(
                          res.data?.assignedCount
                            ? `AI auto-assigned ${res.data.assignedCount} open complaint(s)!`
                            : "All open complaints are already assigned.",
                          "success"
                        );
                      } catch (err) {
                        addToast(err.message || "AI auto-assign failed.", "danger");
                      } finally {
                        setAiBusy(false);
                      }
                    }}
                  >
                    ✨ AI Auto-Assign All
                  </button>
                  {["All", "Overdue", "Open", "Assigned", "Resolved", "Rejected"].map((f) => (
                    <button key={f} className={`chip-toggle ${complaintFilter === f ? "on" : ""}`} onClick={() => setComplaintFilter(f)}>{f}</button>
                  ))}
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ID / Area</th><th>Issue</th><th>SLA Timer</th><th>Status</th><th>Assigned / Note</th><th>Action</th></tr></thead>
                  <tbody>
                    {filteredComplaints.length === 0 ? (
                      <tr><td colSpan={6} className="help" style={{ textAlign: "center", padding: 18 }}>No complaints match "{complaintFilter}".</td></tr>
                    ) : filteredComplaints.map((c) => {
                      const sla = getComplaintSla(c, nowMs);
                      return (
                        <tr key={c.id} className={sla.overdue ? "sla-overdue-row" : ""}>
                          <td>
                            <strong className="tabular">{c.id}</strong>
                            <div className="help">{state.areas.find((a) => a.id === c.areaId)?.name || c.areaName || c.ward || ""}</div>
                            <div className="row-wrap" style={{ gap: 4, marginTop: 4 }}>
                              {c.escalated && <span className="badge red" style={{ fontSize: 10, padding: "1px 6px" }}>Escalated</span>}
                              {c.aiTriage?.priority && (
                                <span className={`badge ${c.aiTriage.priority === "High" ? "red" : c.aiTriage.priority === "Medium" ? "amber" : "gray"}`} style={{ fontSize: 10, padding: "1px 6px" }}>
                                  AI: {c.aiTriage.priority}
                                </span>
                              )}
                              {c.aiTriage?.autoAssigned && (
                                <span className="badge green" style={{ fontSize: 10, padding: "1px 6px" }}>Auto</span>
                              )}
                            </div>
                          </td>
                          <td style={{ maxWidth: 230 }}>
                            <strong>{c.issueType}</strong>
                            <div className="help">{c.description}</div>
                            {c.photo && <img src={c.photo} className="thumb" style={{ marginTop: 6 }} alt="Complaint" />}
                          </td>
                          <td>
                            <span className={`badge tabular ${sla.overdue ? "red" : sla.urgent ? "amber" : sla.closed ? (sla.met ? "green" : "red") : "blue"}`}>
                              {sla.label}
                            </span>
                            <div className="help tabular" style={{ marginTop: 3 }}>Due {fmtClock(sla.dueAt)}</div>
                          </td>
                          <td><span className={`badge ${c.status === "Resolved" ? "green" : c.status === "Assigned" ? "blue" : c.status === "Rejected" ? "red" : "amber"}`}>{c.status}</span></td>
                          <td>
                            <div className="help">{c.assignedTo || "Unassigned"}</div>
                            {c.adminNote && <div className="help" style={{ color: "var(--primary)" }}>{c.adminNote}</div>}
                            {c.rejectReason && <div className="help" style={{ color: "var(--danger)" }}>Rejected: {c.rejectReason}</div>}
                          </td>
                          <td>
                            <div className="row-wrap">
                              <button className="btn btn-secondary btn-sm" onClick={() => setManagingComplaint({ ...c })}>Manage</button>
                              {sla.overdue && !c.escalated && (
                                <button
                                  className={`btn btn-sm ${isSenior ? "btn-danger-soft" : "btn-ghost"}`}
                                  onClick={() => escalateComplaint(c)}
                                  title={isSenior ? "Escalate overdue complaint" : "Senior Officer permission required"}
                                >
                                  {!isSenior && <LockIcon />} Escalate
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header"><h3 className="card-title">Overflow & Dumping Reports</h3></div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ID</th><th>Category / Area</th><th>Severity</th><th>GPS</th><th>Status</th><th>Update</th></tr></thead>
                  <tbody>
                    {state.overflowReports.length === 0 ? (
                      <tr><td colSpan={6} className="help" style={{ textAlign: "center", padding: 18 }}>No overflow reports yet.</td></tr>
                    ) : state.overflowReports.map((r) => (
                      <tr key={r.id}>
                        <td className="tabular"><strong>{r.id}</strong></td>
                        <td>
                          <strong>{r.category}</strong>
                          <div className="help">{state.areas.find((a) => a.id === r.areaId)?.name || ""} · {r.description}</div>
                          {r.aiTriage?.status && (
                            <span className={`badge ${r.aiTriage.status === "ai_flagged" || r.aiTriage.status === "detected" ? "amber" : r.aiTriage.status === "ai_checked" ? "green" : "gray"}`} style={{ fontSize: 10, marginTop: 4 }}>
                              {r.aiTriage.status === "ai_flagged" || r.aiTriage.status === "detected"
                                ? "AI Flagged"
                                : r.aiTriage.status === "ai_checked"
                                ? "AI Checked"
                                : "Manual Review"}
                            </span>
                          )}
                        </td>
                        <td><span className={`badge ${r.severity === "High" ? "red" : "amber"}`}>{r.severity}</span></td>
                        <td className="help tabular">
                          {Number.isFinite(Number(r.lat)) ? Number(r.lat).toFixed(4) : "—"}, {Number.isFinite(Number(r.lng)) ? Number(r.lng).toFixed(4) : "—"}
                        </td>
                        <td><span className={`badge ${r.status === "Resolved" ? "green" : "blue"}`}>{r.status}</span></td>
                        <td>
                          <select
                            className="select"
                            style={{ minHeight: 32, padding: "4px 8px", fontSize: 12.5 }}
                            value={r.status}
                            onChange={async (e) => {
                              const status = e.target.value;
                              if (backendConnected && getToken("admin")) {
                                try {
                                  const res = await adminApi.updateOverflowReport(r.id, status);
                                  setState((p) => ({
                                    ...p,
                                    overflowReports: p.overflowReports.map((x) => (x.id === r.id ? res.data : x))
                                  }));
                                  addToast(
                                    res.rewarded
                                      ? `${r.id} marked ${status} (+25 Green Points awarded!).`
                                      : `${r.id} marked ${status}.`,
                                    "success"
                                  );
                                  if (res.rewarded) {
                                    adminApi.getGreenPoints().then((g) => setGreenLog(g.data || [])).catch(() => {});
                                  }
                                } catch (err) {
                                  addToast(err.message || "Update failed.", "danger");
                                }
                                return;
                              }
                              setState((p) => ({
                                ...p,
                                overflowReports: p.overflowReports.map((x) => (x.id === r.id ? { ...x, status } : x)),
                                auditLog: appendAudit(p, {
                                  category: "Complaint",
                                  target: r.id,
                                  detail: `Overflow report status updated to ${status}`
                                })
                              }));
                              addToast(`${r.id} marked ${status}.`, "success");
                            }}
                          >
                            {["Open", "Assigned", "Resolved", "Rejected"].map((st) => <option key={st}>{st}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Bulk Waste Pickup Bookings</h3>
                  <p className="card-sub">Manage furniture, appliance, e-waste, and debris collection requests.</p>
                </div>
              </div>
              {bulkPickups.length === 0 ? (
                <div className="empty"><p>No bulk pickup bookings yet.</p></div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>ID</th><th>Item / Area</th><th>Preferred Date</th><th>Status</th><th>Update</th></tr></thead>
                    <tbody>
                      {bulkPickups.map((b) => (
                        <tr key={b.id}>
                          <td className="tabular"><strong>{b.id}</strong><div className="help">{fmtAgo(b.createdAt, nowMs)}</div></td>
                          <td><strong>{b.itemType}</strong><div className="help">{state.areas.find((a) => a.id === b.areaId)?.name || b.areaId} · {b.description}</div></td>
                          <td className="tabular">{b.preferredDate}</td>
                          <td><span className={`badge ${b.status === "Completed" ? "green" : b.status === "Scheduled" ? "blue" : b.status === "Rejected" ? "red" : "amber"}`}>{b.status}</span></td>
                          <td>
                            <select
                              className="select"
                              style={{ minHeight: 32, padding: "4px 8px", fontSize: 12.5 }}
                              value={b.status}
                              onChange={async (e) => {
                                const status = e.target.value;
                                try {
                                  const res = await adminApi.updateBulkPickup(b.id, { status });
                                  setBulkPickups((prev) => prev.map((x) => (x.id === b.id ? res.data : x)));
                                  addToast(`Bulk pickup ${b.id} marked ${status}.`, "success");
                                } catch (err) {
                                  addToast(err.message || "Update failed.", "danger");
                                }
                              }}
                            >
                              {["Open", "Scheduled", "Completed", "Rejected"].map((st) => <option key={st}>{st}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {state.adminTab === "routes" && (
          <>
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Routes, Stops & Vehicle Customizer</h3>
                  <p className="card-sub">Add unlimited custom routes, stops/areas, reorder stop sequence, and assign or create vehicle numbers.</p>
                </div>
                <div className="row-wrap" style={{ gap: 6 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowVehicleModal(true)}
                  >
                    <PlusIcon /> Add Vehicle
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const first = state.routes[0];
                      setNewArea((a) => ({
                        ...a,
                        ward: first?.ward || a.ward,
                        routeId: first?.id || a.routeId
                      }));
                      setShowAreaModal(true);
                    }}
                    disabled={state.routes.length === 0}
                  >
                    <PlusIcon /> Add Area / Stop
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={() => setShowRouteModal(true)}>
                    <PlusIcon /> Add Route
                  </button>
                </div>
              </div>
              {state.routes.length === 0 ? (
                <div className="empty">
                  <h4>No routes created yet</h4>
                  <p>Click <strong>Add Route</strong> to create your first custom collection route.</p>
                </div>
              ) : (
                <div className="grid-2">
                  {state.routes.map((r) => {
                    const v = state.vehicles.find((x) => x.id === r.vehicleId);
                    const d = state.drivers.find((x) => x.id === r.driverId);
                    const routeStops = getRouteStops(state.areas, r.id);

                    const moveStop = async (idx, dir) => {
                      const nextIdx = idx + dir;
                      if (nextIdx < 0 || nextIdx >= routeStops.length) return;
                      const ordered = [...routeStops];
                      const [moved] = ordered.splice(idx, 1);
                      ordered.splice(nextIdx, 0, moved);
                      const areaIds = ordered.map((s) => s.id);
                      try {
                        await adminApi.reorderRouteStops(r.id, areaIds);
                        if (onRefreshAdmin) await onRefreshAdmin();
                        setState((p) => ({
                          ...p,
                          areas: p.areas.map((a) => {
                            const newPos = areaIds.indexOf(a.id);
                            return newPos >= 0 ? { ...a, order: newPos + 1 } : a;
                          })
                        }));
                        addToast("Stop order updated.", "success");
                      } catch (err) {
                        addToast(err.message || "Could not reorder stops.", "danger");
                      }
                    };

                    return (
                      <div key={r.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                        <div className="between">
                          <strong>{r.name}</strong>
                          <span className={`badge ${v?.status === "breakdown" ? "red" : "green"}`}>
                            {v?.status || r.ward}
                          </span>
                        </div>
                        <div className="help" style={{ margin: "6px 0 10px" }}>
                          {r.ward} · Starts <strong>{r.startScheduled}</strong> · {routeStops.length} stop(s)<br />
                          Vehicle: <strong>{v?.reg || "Unassigned"}</strong>{v ? ` (${v.type}, Fuel ${v.fuel ?? 0}%)` : ""}<br />
                          Driver: <strong>{d ? `${d.name} (${d.code})` : "Unassigned"}</strong>
                          {(r.origin?.name || r.destination?.name) && (
                            <>
                              <br />
                              <span style={{ color: "var(--primary)", fontWeight: 700 }}>
                                From → To: {r.origin?.name || "—"} → {r.destination?.name || "—"}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Custom stops list inside each route card */}
                        <div className="stack-sm" style={{ marginBottom: 10 }}>
                          {routeStops.length === 0 ? (
                            <div className="help" style={{ fontStyle: "italic" }}>No stops added to this route yet.</div>
                          ) : (
                            routeStops.map((s, idx) => (
                              <div
                                key={s.id}
                                className="between"
                                style={{
                                  padding: "6px 9px",
                                  borderRadius: 8,
                                  border: "1px solid var(--border)",
                                  background: "var(--surface)",
                                  gap: 8
                                }}
                              >
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                                    #{idx + 1} · {s.name}
                                  </div>
                                  <div className="help tabular" style={{ fontSize: 11.5 }}>
                                    {s.street} · {s.scheduledTime} · {s.geofenceRadius || 100}m
                                  </div>
                                </div>
                                <div className="row-wrap" style={{ gap: 4, flexShrink: 0 }}>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ padding: "2px 6px" }}
                                    disabled={idx === 0}
                                    title="Move stop up"
                                    onClick={() => moveStop(idx, -1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ padding: "2px 6px" }}
                                    disabled={idx === routeStops.length - 1}
                                    title="Move stop down"
                                    onClick={() => moveStop(idx, 1)}
                                  >
                                    ↓
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ padding: "2px 6px" }}
                                    title="Edit stop"
                                    onClick={() => setEditingArea({ ...s })}
                                  >
                                    <EditIcon />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger-soft btn-sm"
                                    style={{ padding: "2px 6px" }}
                                    title="Remove stop"
                                    onClick={async () => {
                                      if (!window.confirm(`Remove stop "${s.name}" from ${r.name}?`)) return;
                                      try {
                                        await adminApi.deleteArea(s.id);
                                        setState((p) => ({ ...p, areas: p.areas.filter((a) => a.id !== s.id) }));
                                        if (onRefreshAdmin) await onRefreshAdmin();
                                        addToast(`Removed ${s.name}.`, "success");
                                      } catch (err) {
                                        addToast(err.message || "Could not remove stop.", "danger");
                                      }
                                    }}
                                  >
                                    <TrashIcon />
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="row-wrap" style={{ gap: 6 }}>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setNewArea((a) => ({ ...a, ward: r.ward, routeId: r.id }));
                              setShowAreaModal(true);
                            }}
                          >
                            <PlusIcon /> Add Stop
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={state.vehicles.length === 0}
                            onClick={() => openVehiclePathModal({ vehicleId: r.vehicleId || "", routeId: r.id })}
                          >
                            From → To
                          </button>
                          {routeStops.length >= 2 && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={aiBusy || !backendConnected}
                              onClick={async () => {
                                setAiBusy(true);
                                try {
                                  const res = await aiApi.optimizeRoute(r.id);
                                  if (onRefreshAdmin) await onRefreshAdmin();
                                  await loadAiInsights();
                                  addToast(
                                    res.data?.changed
                                      ? `✨ Optimized! Saved ~${res.data.savedKm} km (~${res.data.savedMinutes} min).`
                                      : "Route stop order is already optimal!",
                                    "success"
                                  );
                                } catch (err) {
                                  addToast(err.message || "Optimization failed.", "danger");
                                } finally {
                                  setAiBusy(false);
                                }
                              }}
                            >
                              ✨ AI Optimize
                            </button>
                          )}
                          <button className="btn btn-secondary btn-sm" onClick={() => openBackup(r.id)} disabled={state.vehicles.length < 2}>
                            <SwapIcon /> Backup Swap
                          </button>
                          <button className="btn btn-secondary btn-sm" onClick={() => setEditingRoute({ ...r, vehicleId: r.vehicleId || "", newVehicleReg: "", driverId: r.driverId || "" })}>
                            <EditIcon /> Edit Route
                          </button>
                          <button
                            className="btn btn-danger-soft btn-sm"
                            onClick={async () => {
                              if (!window.confirm(`Delete route "${r.name}" and its linked stops?`)) return;
                              if (backendConnected && getToken("admin")) {
                                try {
                                  await adminApi.deleteRoute(r.id);
                                  if (onRefreshAdmin) await onRefreshAdmin();
                                  setState((p) => ({
                                    ...p,
                                    routes: p.routes.filter((x) => x.id !== r.id),
                                    areas: p.areas.filter((a) => a.routeId !== r.id)
                                  }));
                                  addToast(`Deleted route ${r.name}.`, "success");
                                } catch (err) {
                                  addToast(err.message || "Could not delete route.", "danger");
                                }
                              }
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {state.backupLogs.length > 0 && (
                <>
                  <div className="divider" />
                  <div className="stack-sm">{state.backupLogs.slice(0, 4).map((l, idx) => <div key={idx} className="help tabular">• {fmtClock(l.at)} — {l.text}</div>)}</div>
                </>
              )}
            </div>

            <div className="card">
              <div className="card-header"><h3 className="card-title">Vehicle Health Alerts</h3></div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Report</th><th>Vehicle</th><th>Severity</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {state.vehicleIssues.length === 0 ? (
                      <tr><td colSpan={5} className="help" style={{ textAlign: "center", padding: 18 }}>No vehicle health alerts reported.</td></tr>
                    ) : state.vehicleIssues.map((vi) => (
                      <tr key={vi.id}>
                        <td><strong>{vi.id}</strong><div className="help">{vi.category}</div></td>
                        <td>{state.vehicles.find((v) => v.id === vi.vehicleId)?.reg || "—"}<div className="help">{vi.description}</div></td>
                        <td><span className={`badge ${vi.severity === "High" ? "red" : "amber"}`}>{vi.severity}</span></td>
                        <td><span className={`badge ${vi.status === "Resolved" ? "green" : "amber"}`}>{vi.status}</span></td>
                        <td>
                          <div className="row-wrap">
                            {vi.routeId && <button className="btn btn-secondary btn-sm" onClick={() => openBackup(vi.routeId)}>Assign Backup</button>}
                            {vi.status !== "Resolved" && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={async () => {
                                  if (backendConnected && getToken("admin")) {
                                    try {
                                      await adminApi.resolveVehicleIssue(vi.id);
                                      if (onRefreshAdmin) await onRefreshAdmin();
                                      setState((p) => ({
                                        ...p,
                                        vehicleIssues: p.vehicleIssues.map((x) => (x.id === vi.id ? { ...x, status: "Resolved" } : x))
                                      }));
                                      addToast(`${vi.id} resolved.`, "success");
                                    } catch (err) {
                                      addToast(err.message || "Could not resolve issue.", "danger");
                                    }
                                    return;
                                  }
                                  setState((p) => ({
                                    ...p,
                                    vehicleIssues: p.vehicleIssues.map((x) => (x.id === vi.id ? { ...x, status: "Resolved" } : x)),
                                    vehicles: p.vehicles.map((v) => (v.id === vi.vehicleId && v.status === "breakdown" ? { ...v, status: "standby" } : v)),
                                    auditLog: appendAudit(p, {
                                      category: "Vehicle",
                                      target: vi.id,
                                      detail: `Resolved ${vi.category} alert`
                                    })
                                  }));
                                  addToast(`${vi.id} resolved.`, "success");
                                }}
                              >
                                Resolve
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {state.adminTab === "drivers" && (
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Drivers Management</h3>
                <p className="card-sub">Search drivers by name, code, phone, vehicle number, route, district, taluk, or ward.</p>
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => setShowDriverModal(true)}>
                <PlusIcon /> Add New Driver
              </button>
            </div>
            {state.drivers.length > 0 && (
              <div className="row-wrap" style={{ marginBottom: 14, gap: 8 }}>
                <input
                  type="search"
                  className="input"
                  style={{ flex: "1 1 260px" }}
                  placeholder="Search name, code (DRV-...), phone, vehicle no., route, district, taluk, ward…"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                />
                {driverWardOptions.length > 0 && (
                  <select
                    className="select"
                    style={{ width: "auto", minWidth: 180 }}
                    value={driverWardFilter}
                    onChange={(e) => setDriverWardFilter(e.target.value)}
                  >
                    <option value="All">All Areas / Wards</option>
                    {driverWardOptions.map((w) => (
                      <option key={w} value={w}>{w}</option>
                    ))}
                  </select>
                )}
                {(driverSearch || driverWardFilter !== "All") && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setDriverSearch("");
                      setDriverWardFilter("All");
                    }}
                  >
                    Clear
                  </button>
                )}
                <span className="badge gray tabular">
                  {filteredDriversList.length} / {state.drivers.length}
                </span>
              </div>
            )}
            {state.drivers.length === 0 ? (
              <div className="empty">
                <h4>No drivers added yet</h4>
                <p>Click <strong>Add New Driver</strong> to create a driver employee code, phone number, and login PIN.</p>
                <button className="btn btn-primary btn-sm" onClick={() => setShowDriverModal(true)}>
                  <PlusIcon /> Add New Driver
                </button>
              </div>
            ) : filteredDriversList.length === 0 ? (
              <div className="empty">
                <h4>No drivers match your search</h4>
                <p>Try another name, phone number, vehicle registration, taluk, or ward.</p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setDriverSearch("");
                    setDriverWardFilter("All");
                  }}
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Driver</th><th>Phone</th><th>Login Code</th><th>Assigned Route / Vehicle</th><th>Actions</th></tr></thead>
                  <tbody>
                    {filteredDriversList.map((d) => {
                      const r = state.routes.find((x) => x.id === d.routeId);
                      const v = state.vehicles.find((x) => x.id === d.vehicleId);
                      return (
                        <tr key={d.id}>
                          <td><strong>{d.name}</strong></td>
                          <td className="tabular">{d.phone}</td>
                          <td className="tabular"><strong>{d.code}</strong></td>
                          <td className="help">
                            <div><strong>{r?.name || "Unassigned route"}</strong></div>
                            {r?.ward && <div>{r.ward}</div>}
                            <div>{v ? `${v.reg} (${v.type})` : "No vehicle"}</div>
                            {((d.origin?.name || r?.origin?.name) || (d.destination?.name || r?.destination?.name)) && (
                              <div style={{ color: "var(--primary)", fontWeight: 700, marginTop: 2 }}>
                                {d.origin?.name || r?.origin?.name || "Start"} → {d.destination?.name || r?.destination?.name || "End"}
                              </div>
                            )}
                          </td>
                          <td>
                            <div className="row-wrap" style={{ gap: 6 }}>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => setViewingDriver(d)}
                              >
                                Details
                              </button>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  setEditingDriver({
                                    ...d,
                                    pin: "",
                                    vehicleId: d.vehicleId || "",
                                    routeId: d.routeId || "",
                                    originName: d.origin?.name || r?.origin?.name || "",
                                    originLat: d.origin?.lat ?? r?.origin?.lat ?? "",
                                    originLng: d.origin?.lng ?? r?.origin?.lng ?? "",
                                    destinationName: d.destination?.name || r?.destination?.name || "",
                                    destinationLat: d.destination?.lat ?? r?.destination?.lat ?? "",
                                    destinationLng: d.destination?.lng ?? r?.destination?.lng ?? "",
                                    pickTarget: "to"
                                  })
                                }
                              >
                                End Point
                              </button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() =>
                                  setEditingDriver({
                                    ...d,
                                    pin: "",
                                    vehicleId: d.vehicleId || "",
                                    routeId: d.routeId || "",
                                    originName: d.origin?.name || r?.origin?.name || "",
                                    originLat: d.origin?.lat ?? r?.origin?.lat ?? "",
                                    originLng: d.origin?.lng ?? r?.origin?.lng ?? "",
                                    destinationName: d.destination?.name || r?.destination?.name || "",
                                    destinationLat: d.destination?.lat ?? r?.destination?.lat ?? "",
                                    destinationLng: d.destination?.lng ?? r?.destination?.lng ?? "",
                                    pickTarget: "to"
                                  })
                                }
                              >
                                <EditIcon /> Edit / PIN
                              </button>
                              <button
                                className="btn btn-danger-soft btn-sm"
                                onClick={async () => {
                                  if (!window.confirm(`Delete driver ${d.name} (${d.code})?`)) return;
                                  try {
                                    await adminApi.deleteDriver(d.id);
                                    setState((p) => ({ ...p, drivers: p.drivers.filter((x) => x.id !== d.id) }));
                                    if (onRefreshAdmin) onRefreshAdmin();
                                    addToast("Driver deleted.", "success");
                                  } catch (err) {
                                    addToast(err.message || "Could not delete driver.", "danger");
                                  }
                                }}
                              >
                                <TrashIcon />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {state.adminTab === "setup" && (
          <div className="stack">
            <div className="grid-2">
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Routes</h3>
                    <p className="card-sub">Step 1: Add wards & collection routes</p>
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={() => setShowRouteModal(true)}><PlusIcon /> Add Route</button>
                </div>
                {state.routes.length === 0 ? (
                  <div className="empty"><p>No routes yet. Click <strong>Add Route</strong> to start.</p></div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Route</th><th>Ward</th><th>Start</th><th>Actions</th></tr></thead>
                      <tbody>
                        {state.routes.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <strong>{r.name}</strong>
                              <div className="help">
                                {state.drivers.find((d) => d.id === r.driverId)?.name || "No driver"} ·{" "}
                                {state.vehicles.find((v) => v.id === r.vehicleId)?.reg || "No vehicle"}
                              </div>
                            </td>
                            <td>{r.ward}</td>
                            <td className="tabular">{r.startScheduled}</td>
                            <td>
                              <div className="row-wrap" style={{ gap: 4 }}>
                                <button className="btn btn-secondary btn-sm" onClick={() => setEditingRoute({ ...r, vehicleId: r.vehicleId || "", newVehicleReg: "", driverId: r.driverId || "" })}><EditIcon /></button>
                                <button
                                  className="btn btn-danger-soft btn-sm"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete route "${r.name}"?`)) return;
                                    try {
                                      await adminApi.deleteRoute(r.id);
                                      if (onRefreshAdmin) await onRefreshAdmin();
                                      setState((p) => ({
                                        ...p,
                                        routes: p.routes.filter((x) => x.id !== r.id),
                                        areas: p.areas.filter((a) => a.routeId !== r.id)
                                      }));
                                      addToast("Route deleted.", "success");
                                    } catch (err) {
                                      addToast(err.message || "Could not delete route.", "danger");
                                    }
                                  }}
                                >
                                  <TrashIcon />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Fleet Vehicles</h3>
                    <p className="card-sub">Step 2: Register compactors & auto tippers</p>
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={() => setShowVehicleModal(true)}><PlusIcon /> Add Vehicle</button>
                </div>
                {state.vehicles.length === 0 ? (
                  <div className="empty"><p>No vehicles added yet.</p></div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Reg</th><th>Status</th><th>Fuel</th><th>Actions</th></tr></thead>
                      <tbody>
                        {state.vehicles.map((v) => (
                          <tr key={v.id}>
                            <td>
                              <strong className="tabular">{v.reg}</strong>
                              <div className="help">{v.type}</div>
                            </td>
                            <td><span className={`badge ${v.status === "active" ? "green" : v.status === "breakdown" ? "red" : "blue"}`}>{v.status}</span></td>
                            <td className="tabular">{v.fuel}%</td>
                            <td>
                              <div className="row-wrap" style={{ gap: 4 }}>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => openVehiclePathModal({ vehicleId: v.id, routeId: v.assignedRouteId || "" })}
                                  title="Assign where this vehicle goes (From → To)"
                                >
                                  From → To
                                </button>
                                <button className="btn btn-secondary btn-sm" onClick={() => setEditingVehicle({ ...v })}><EditIcon /></button>
                                <button
                                  className="btn btn-danger-soft btn-sm"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete vehicle ${v.reg}?`)) return;
                                    try {
                                      await adminApi.deleteVehicle(v.id);
                                      setState((p) => ({ ...p, vehicles: p.vehicles.filter((x) => x.id !== v.id) }));
                                      if (onRefreshAdmin) onRefreshAdmin();
                                      addToast("Vehicle deleted.", "success");
                                    } catch (err) {
                                      addToast(err.message || "Could not delete vehicle.", "danger");
                                    }
                                  }}
                                >
                                  <TrashIcon />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Drivers</h3>
                    <p className="card-sub">Step 3: Create driver login codes & PINs</p>
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={() => setShowDriverModal(true)}><PlusIcon /> Add Driver</button>
                </div>
                {state.drivers.length === 0 ? (
                  <div className="empty"><p>No drivers added yet.</p></div>
                ) : (
                  <>
                    <div className="row-wrap" style={{ marginBottom: 10, gap: 6 }}>
                      <input
                        type="search"
                        className="input"
                        style={{ flex: 1, minHeight: 34, padding: "5px 10px", fontSize: 13 }}
                        placeholder="Search driver, code, phone, vehicle, ward…"
                        value={driverSearch}
                        onChange={(e) => setDriverSearch(e.target.value)}
                      />
                      {driverSearch && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDriverSearch("")}>Clear</button>
                      )}
                    </div>
                    <div className="table-wrap">
                      <table>
                        <thead><tr><th>Driver</th><th>Code</th><th>Assigned</th><th>Actions</th></tr></thead>
                        <tbody>
                          {filteredDriversList.length === 0 ? (
                            <tr><td colSpan={4} className="help" style={{ textAlign: "center", padding: 14 }}>No matching drivers.</td></tr>
                          ) : filteredDriversList.map((d) => (
                            <tr key={d.id}>
                              <td>
                                <strong>{d.name}</strong>
                                <div className="help tabular">{d.phone}</div>
                              </td>
                              <td className="tabular"><strong>{d.code}</strong></td>
                              <td className="help">
                                {state.routes.find((r) => r.id === d.routeId)?.name || "Unassigned"}
                                <div>{state.vehicles.find((v) => v.id === d.vehicleId)?.reg || ""}</div>
                              </td>
                              <td>
                                <div className="row-wrap" style={{ gap: 4 }}>
                                  <button className="btn btn-secondary btn-sm" onClick={() => setViewingDriver(d)}>View</button>
                                  <button
                                    className="btn btn-secondary btn-sm"
                                    onClick={() =>
                                      setEditingDriver({
                                        ...d,
                                        pin: "",
                                        vehicleId: d.vehicleId || "",
                                        routeId: d.routeId || ""
                                      })
                                    }
                                  >
                                    <EditIcon />
                                  </button>
                                  <button
                                    className="btn btn-danger-soft btn-sm"
                                    onClick={async () => {
                                      if (!window.confirm(`Delete driver ${d.name} (${d.code})?`)) return;
                                      try {
                                        await adminApi.deleteDriver(d.id);
                                        setState((p) => ({ ...p, drivers: p.drivers.filter((x) => x.id !== d.id) }));
                                        if (onRefreshAdmin) onRefreshAdmin();
                                        addToast("Driver deleted.", "success");
                                      } catch (err) {
                                        addToast(err.message || "Could not delete driver.", "danger");
                                      }
                                    }}
                                  >
                                    <TrashIcon />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              <div className="card">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">Areas, Schedules & Geofence Zones</h3>
                    <p className="card-sub">Step 4: Add pickup stops with GPS coords (40m–300m)</p>
                  </div>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setNewArea((a) => ({
                        ...a,
                        routeId: a.routeId || state.routes[0]?.id || "",
                        ward: a.ward || state.routes[0]?.ward || ""
                      }));
                      setShowAreaModal(true);
                    }}
                    disabled={state.routes.length === 0}
                    title={state.routes.length === 0 ? "Create a route first" : "Add collection stop"}
                  >
                    <PlusIcon /> Add Area
                  </button>
                </div>
                {state.areas.length === 0 ? (
                  <div className="empty">
                    <p>
                      {state.routes.length === 0
                        ? "Create at least one route first, then add collection areas."
                        : "No collection areas yet. Click Add Area to create stops."}
                    </p>
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Ward / Locality</th><th>Sched</th><th>Geofence</th><th>Actions</th></tr></thead>
                      <tbody>
                        {state.areas.map((a) => (
                          <tr key={a.id}>
                            <td>
                              <strong>{a.name}</strong>
                              <div className="help">{a.ward} · {a.street}</div>
                              <div className="help tabular">{Number(a.lat).toFixed(4)}, {Number(a.lng).toFixed(4)}</div>
                            </td>
                            <td className="tabular"><strong>{a.scheduledTime}</strong></td>
                            <td><span className="badge blue tabular">{a.geofenceRadius || 100}m</span></td>
                            <td>
                              <div className="row-wrap" style={{ gap: 4 }}>
                                <button className="btn btn-secondary btn-sm" onClick={() => setEditingArea({ ...a })}>
                                  <EditIcon />
                                </button>
                                <button
                                  className="btn btn-danger-soft btn-sm"
                                  onClick={async () => {
                                    if (!window.confirm(`Delete area "${a.name}"?`)) return;
                                    try {
                                      await adminApi.deleteArea(a.id);
                                      setState((p) => ({ ...p, areas: p.areas.filter((x) => x.id !== a.id) }));
                                      if (onRefreshAdmin) onRefreshAdmin();
                                      addToast("Area deleted.", "success");
                                    } catch (err) {
                                      addToast(err.message || "Could not delete area.", "danger");
                                    }
                                  }}
                                >
                                  <TrashIcon />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {state.adminTab === "notices" && (
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Holiday & Delay Notices</h3>
                <p className="card-sub">{isSenior ? "Senior Officer: full publish & delete access." : "Ward Admin can publish & hide notices; deleting requires Senior Officer."}</p>
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => setShowNoticeModal(true)}><PlusIcon /> Publish Notice</button>
            </div>
            <div className="stack-sm">
              {state.notices.map((n) => (
                <div key={n.id} className={`notice ${n.type === "holiday" ? "holiday" : n.type === "alert" ? "alert" : ""}`} style={{ opacity: n.active ? 1 : 0.55 }}>
                  <div style={{ flex: 1 }}>
                    <div className="row-wrap" style={{ marginBottom: 3 }}>
                      <strong>{n.title}</strong>
                      <span className={`badge ${n.active ? "green" : "gray"}`}>{n.active ? "Live" : "Hidden"}</span>
                      <span className="badge blue">{n.ward}</span>
                    </div>
                    <p>{n.message}</p>
                  </div>
                  <div className="row-wrap">
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        if (backendConnected && getToken("admin")) {
                          try {
                            const res = await adminApi.updateNotice(n.id, { active: !n.active });
                            setState((p) => ({
                              ...p,
                              notices: p.notices.map((x) => (x.id === n.id ? res.data : x))
                            }));
                            addToast(`Notice ${res.data.active ? "shown" : "hidden"}.`, "success");
                          } catch (err) {
                            addToast(err.message || "Could not update notice.", "danger");
                          }
                          return;
                        }
                        setState((p) => ({
                          ...p,
                          notices: p.notices.map((x) => (x.id === n.id ? { ...x, active: !x.active } : x)),
                          auditLog: appendAudit(p, {
                            category: "Notice",
                            target: n.id,
                            detail: `${n.active ? "Hidden" : "Published"} notice "${n.title}"`
                          })
                        }));
                      }}
                    >
                      {n.active ? "Hide" : "Show"}
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      title={isSenior ? "Delete notice" : "Senior Officer permission required"}
                      onClick={async () => {
                        if (!isSenior) {
                          addToast("Deleting notices requires Senior Officer role.", "warning");
                          return;
                        }
                        if (backendConnected && getToken("admin")) {
                          try {
                            await adminApi.deleteNotice(n.id);
                            setState((p) => ({
                              ...p,
                              notices: p.notices.filter((x) => x.id !== n.id)
                            }));
                            addToast("Notice deleted.", "success");
                          } catch (err) {
                            addToast(err.message || "Could not delete notice.", "danger");
                          }
                          return;
                        }
                        setState((p) => ({
                          ...p,
                          notices: p.notices.filter((x) => x.id !== n.id),
                          auditLog: appendAudit(p, {
                            category: "Notice",
                            target: n.id,
                            detail: `Deleted notice "${n.title}"`
                          })
                        }));
                        addToast("Notice deleted.", "success");
                      }}
                    >
                      {isSenior ? <TrashIcon /> : <LockIcon />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {state.adminTab === "analytics" && (
          <>
            <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
              <div><h2 style={{ margin: 0, fontSize: 20 }}>Analytics Dashboard</h2><div className="help">Ward service performance & SLA metrics</div></div>
              <div className="row-wrap" style={{ gap: 8 }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    try {
                      await adminApi.downloadMonthlyReportCsv(`cleanward-monthly-ward-report-${todayISO()}.csv`);
                      addToast("Downloaded Monthly Ward Report CSV!", "success");
                    } catch (err) {
                      addToast(err.message || "Failed to export monthly report.", "danger");
                    }
                  }}
                >
                  <DownloadIcon /> {t(lang, "monthlyReport")}
                </button>
                <button className="btn btn-secondary btn-sm" onClick={exportCsv}><DownloadIcon /> Export Ward CSV</button>
              </div>
            </div>
            <div className="grid-3">
              <div className="kpi"><div className="kpi-label">Pickups on Scheduled Day</div><div className="kpi-val tabular" style={{ color: "var(--primary)" }}>91.2%</div><div className="progress-row" style={{ marginTop: 8 }}><div className="progress-track"><div className="progress-fill" style={{ width: "91.2%" }} /></div><div className="help">Target: ≥ 90% ✓</div></div></div>
              <div className="kpi"><div className="kpi-label">Arrivals Within 30 min of ETA</div><div className="kpi-val tabular" style={{ color: "var(--primary)" }}>83.5%</div><div className="progress-row" style={{ marginTop: 8 }}><div className="progress-track"><div className="progress-fill" style={{ width: "83.5%" }} /></div><div className="help">Target: ≥ 80% ✓</div></div></div>
              <div className="kpi"><div className="kpi-label">Complaints Resolved (48h)</div><div className="kpi-val tabular" style={{ color: resRate >= 85 ? "var(--primary)" : "var(--amber)" }}>{resRate}%</div><div className="progress-row" style={{ marginTop: 8 }}><div className="progress-track"><div className={`progress-fill ${resRate >= 85 ? "" : "amber"}`} style={{ width: `${resRate}%` }} /></div><div className="help">Target: ≥ 85% ({resCount}/{state.complaints.length}) · {overdueComplaints.length} overdue</div></div></div>
            </div>
            <div className="grid-2">
              <div className="card">
                <h3 className="card-title">Daily Completion Rate</h3>
                <div className="bar-chart">
                  {[{ d: "Mon", v: 94 }, { d: "Tue", v: 91 }, { d: "Wed", v: 88 }, { d: "Thu", v: 95 }, { d: "Fri", v: 92 }, { d: "Sat", v: 86 }, { d: "Sun", v: 0 }].map((x) => (
                    <div key={x.d} className="bar-col">
                      <div className="bar-val tabular">{x.v ? `${x.v}%` : "Off"}</div>
                      <div className={`bar-fill ${x.v && x.v < 90 ? "amber" : ""}`} style={{ height: x.v ? Math.round(x.v * 1.25) : 6 }} />
                      <div className="bar-label">{x.d}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card">
                <h3 className="card-title">Repeat Missed Areas</h3>
                <div className="stack-sm" style={{ marginTop: 12 }}>
                  {(() => {
                    const counts = {};
                    state.complaints
                      .filter((c) => /missed/i.test(c.issueType || c.category || c.subject || ""))
                      .forEach((c) => {
                        const area = state.areas.find((a) => a.id === c.areaId);
                        const key = area?.name || c.areaName || c.ward || "Unknown Area";
                        const ward = area?.ward || c.ward || "—";
                        if (!counts[key]) counts[key] = { area: key, ward, count: 0 };
                        counts[key].count += 1;
                      });
                    const list = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, 5);
                    if (!list.length) {
                      return <div className="help">No missed pickup reports recorded yet.</div>;
                    }
                    return list.map((m) => (
                      <div key={m.area} className="progress-row">
                        <div className="between"><span style={{ fontSize: 13.5, fontWeight: 600 }}>{m.area} <span className="help">({m.ward})</span></span><span className={`badge ${m.count >= 3 ? "red" : "amber"} tabular`}>{m.count} missed</span></div>
                        <div className="progress-track"><div className={`progress-fill ${m.count >= 3 ? "red" : "amber"}`} style={{ width: `${Math.min(100, m.count * 24)}%` }} /></div>
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Driver vs. Resident Pickup Verification</h3>
                  <p className="card-sub">
                    One-tap resident checks ({yesConfirmations}/{totalConfirmations} confirmed collected · {mismatches.length} mismatch{mismatches.length !== 1 ? "es" : ""})
                  </p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Check ID</th><th>Area</th><th>Driver Status</th><th>Resident Answer</th><th>Result</th></tr></thead>
                  <tbody>
                    {(state.pickupConfirmations || []).length === 0 ? (
                      <tr><td colSpan={5} className="help" style={{ textAlign: "center", padding: 18 }}>No resident pickup confirmations yet.</td></tr>
                    ) : (state.pickupConfirmations || []).map((pc) => (
                      <tr key={pc.id} className={pc.mismatch ? "sla-overdue-row" : ""}>
                        <td className="tabular"><strong>{pc.id}</strong><div className="help">{fmtAgo(pc.createdAt, nowMs)}</div></td>
                        <td>{state.areas.find((a) => a.id === pc.areaId)?.name || pc.areaId}</td>
                        <td><span className={`badge ${pc.driverStatus === "completed" ? "green" : "gray"}`}>{pc.driverStatus}</span></td>
                        <td><span className={`badge ${pc.answer === "yes" ? "green" : "red"}`}>{pc.answer === "yes" ? "Yes, Collected" : "No, Missed"}</span></td>
                        <td>{pc.mismatch ? <span className="badge red">Mismatch · Check</span> : <span className="badge green">Verified</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 12 }}>Driver Performance</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Driver</th><th>On-Time %</th><th>Avg Stop Time</th><th>Trips</th><th>Rating</th></tr></thead>
                  <tbody>
                    {state.drivers.length === 0 ? (
                      <tr><td colSpan={5} className="help" style={{ textAlign: "center", padding: 18 }}>No drivers registered yet.</td></tr>
                    ) : state.drivers.map((d) => (
                      <tr key={d.id}>
                        <td><strong>{d.name}</strong><div className="help">{d.code}</div></td>
                        <td><span className={`badge ${d.onTimePct >= 90 ? "green" : "amber"} tabular`}>{d.onTimePct}%</span></td>
                        <td className="tabular">{d.avgStopMin} min</td>
                        <td className="tabular">{d.tripsThisWeek}</td>
                        <td className="tabular" style={{ color: "#d97706", fontWeight: 700 }}>{d.rating ? `★ ${d.rating}` : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">{t(lang, "greenPoints")} Rewards</h3>
                  <p className="card-sub">Auto-awards +25 pts on verified overflow reports. Award bonus points manually below.</p>
                </div>
                <span className="badge green tabular">{greenLog.length} awards</span>
              </div>
              <form
                className="grid-4"
                style={{ gap: 10, alignItems: "end", marginBottom: 14 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await adminApi.awardGreenPoints({
                      phone: awardForm.phone.trim(),
                      points: Number(awardForm.points),
                      sourceType: awardForm.sourceType,
                      note: awardForm.note.trim() || "Awarded by Ward Admin"
                    });
                    setGreenLog((prev) => [res.data, ...prev]);
                    setAwardForm({ phone: "", points: 25, sourceType: "cleanliness_drive", note: "" });
                    addToast(`Awarded +${res.data.points} Green Points!`, "success");
                  } catch (err) {
                    addToast(err.message || "Could not award points.", "danger");
                  }
                }}
              >
                <div className="field">
                  <label>Resident Phone</label>
                  <input type="tel" maxLength={10} className="input tabular" placeholder="10-digit phone" value={awardForm.phone} onChange={(e) => setAwardForm((f) => ({ ...f, phone: e.target.value }))} required />
                </div>
                <div className="field">
                  <label>Points (1–500)</label>
                  <input type="number" min={1} max={500} className="input tabular" value={awardForm.points} onChange={(e) => setAwardForm((f) => ({ ...f, points: e.target.value }))} required />
                </div>
                <div className="field">
                  <label>Reason / Note</label>
                  <input className="input" placeholder="e.g. Cleanliness drive" value={awardForm.note} onChange={(e) => setAwardForm((f) => ({ ...f, note: e.target.value }))} />
                </div>
                <button type="submit" className="btn btn-primary">Award Points</button>
              </form>
              {greenLog.length > 0 && (
                <div className="stack-sm">
                  {greenLog.slice(0, 6).map((g) => (
                    <div key={g.id} className="between" style={{ padding: "6px 10px", borderRadius: 8, background: "var(--surface-muted)" }}>
                      <span><strong>****{String(g.phone || "").slice(-4)}</strong> · {g.note}</span>
                      <span className="badge green tabular">+{g.points} pts</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {state.adminTab === "audit" && (
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Audit Log & Role Trail</h3>
                <p className="card-sub">Records who changed schedules, routes, complaints, notices & geofence events.</p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={exportAuditCsv}><DownloadIcon /> Export Audit CSV</button>
            </div>
            <div className="row-wrap" style={{ marginBottom: 12 }}>
              {["All", "Schedule", "Route", "Driver", "Complaint", "Overflow", "BulkPickup", "Notice", "Vehicle", "Sync", "Rewards", "Auth"].map((cat) => (
                <button key={cat} className={`chip-toggle ${auditFilter === cat ? "on" : ""}`} onClick={() => setAuditFilter(cat)}>
                  {cat}
                </button>
              ))}
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Actor / Role</th><th>Category</th><th>Target</th><th>Detail</th></tr></thead>
                <tbody>
                  {filteredAudit.length === 0 ? (
                    <tr><td colSpan={5} className="help" style={{ textAlign: "center", padding: 18 }}>No audit entries found.</td></tr>
                  ) : filteredAudit.map((entry) => (
                    <tr key={entry.id}>
                      <td className="tabular"><strong>{fmtClockSec(entry.at)}</strong><div className="help">{fmtAgo(entry.at, nowMs)}</div></td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{entry.actor}</div>
                        <span className={`badge ${entry.role === "senior_officer" ? "blue" : entry.role === "ward_admin" ? "green" : "gray"}`} style={{ fontSize: 10, padding: "1px 6px", marginTop: 2 }}>
                          {entry.role === "senior_officer" ? "Senior Officer" : entry.role === "ward_admin" ? "Ward Admin" : entry.role}
                        </span>
                      </td>
                      <td><span className="badge gray">{entry.category}</span></td>
                      <td style={{ fontWeight: 600 }}>{entry.target}</td>
                      <td className="help">{entry.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>

      {viewingDriver && (() => {
        const d = state.drivers.find((x) => x.id === viewingDriver.id) || viewingDriver;
        const r = state.routes.find((x) => x.id === d.routeId) || null;
        const v = state.vehicles.find((x) => x.id === d.vehicleId) || null;
        const tr = r ? state.trips[r.id] : null;
        const stale = tr ? isTripStale(tr, nowMs) : false;
        const stopCount = r ? state.areas.filter((a) => a.routeId === r.id).length : 0;
        const hierarchy = [r?.stateName, r?.district, r?.taluk, r?.wardNumber, r?.locality]
          .filter(Boolean)
          .join(" › ");

        return (
          <Modal
            title={`Driver Details · ${d.name}`}
            onClose={() => setViewingDriver(null)}
            footer={
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setViewingDriver(null);
                    setEditingDriver({
                      ...d,
                      pin: "",
                      vehicleId: d.vehicleId || "",
                      routeId: d.routeId || ""
                    });
                  }}
                >
                  <EditIcon /> Edit / Reset PIN
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setViewingDriver(null)}>
                  Done
                </button>
              </>
            }
          >
            <div className="stack-sm">
              <div className="grid-2">
                <div className="card compact" style={{ background: "var(--surface-muted)" }}>
                  <div className="help">Employee Code</div>
                  <div style={{ fontWeight: 800, fontSize: 16 }} className="tabular">{d.code}</div>
                </div>
                <div className="card compact" style={{ background: "var(--surface-muted)" }}>
                  <div className="help">Phone</div>
                  <div style={{ fontWeight: 800, fontSize: 16 }} className="tabular">
                    <a href={`tel:${d.phone}`}>{d.phone}</a>
                  </div>
                </div>
              </div>

              <div className="card compact" style={{ background: "var(--surface-muted)" }}>
                <div className="between">
                  <span className="help">Assigned Vehicle</span>
                  {v && (
                    <span className={`badge ${v.status === "active" ? "green" : v.status === "breakdown" ? "red" : "blue"}`}>
                      {v.status}
                    </span>
                  )}
                </div>
                {v ? (
                  <div style={{ marginTop: 4 }}>
                    <strong className="tabular">{v.reg}</strong> · {v.type} · Fuel <strong className="tabular">{v.fuel ?? 0}%</strong>
                  </div>
                ) : (
                  <div className="help" style={{ marginTop: 4 }}>No vehicle assigned yet.</div>
                )}
              </div>

              <div className="card compact" style={{ background: "var(--surface-muted)" }}>
                <div className="between">
                  <span className="help">Assigned Route & Area</span>
                  {tr && (
                    <span className={`badge ${!tr.active ? "gray" : stale ? "red" : "green"}`}>
                      {!tr.active ? "Idle" : stale ? "GPS Stale" : "Live Trip"}
                    </span>
                  )}
                </div>
                {r ? (
                  <div style={{ marginTop: 4 }}>
                    <div><strong>{r.name}</strong> · Starts <span className="tabular">{r.startScheduled}</span> ({stopCount} stops)</div>
                    <div className="help" style={{ marginTop: 3 }}>{hierarchy || r.ward}</div>
                    {((d.origin?.name || r.origin?.name) || (d.destination?.name || r.destination?.name)) && (
                      <div className="help" style={{ color: "var(--primary)", fontWeight: 700, marginTop: 3 }}>
                        From: {d.origin?.name || r.origin?.name || "—"} → To (End Point): {d.destination?.name || r.destination?.name || "—"}
                      </div>
                    )}
                    {tr?.delayMinutes > 0 && (
                      <div className="help" style={{ color: "var(--amber)", marginTop: 3 }}>
                        Delay: +{tr.delayMinutes}m {tr.delayReason ? `· ${tr.delayReason}` : ""}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="help" style={{ marginTop: 4 }}>No route assigned yet.</div>
                    {(d.origin?.name || d.destination?.name) && (
                      <div className="help" style={{ color: "var(--primary)", fontWeight: 700, marginTop: 3 }}>
                        From: {d.origin?.name || "—"} → To (End Point): {d.destination?.name || "—"}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="grid-3">
                <div className="card compact" style={{ textAlign: "center" }}>
                  <div className="help">On-Time</div>
                  <div style={{ fontWeight: 800, fontSize: 18 }} className="tabular">{d.onTimePct ?? 100}%</div>
                </div>
                <div className="card compact" style={{ textAlign: "center" }}>
                  <div className="help">Trips / wk</div>
                  <div style={{ fontWeight: 800, fontSize: 18 }} className="tabular">{d.tripsThisWeek ?? 0}</div>
                </div>
                <div className="card compact" style={{ textAlign: "center" }}>
                  <div className="help">Rating</div>
                  <div style={{ fontWeight: 800, fontSize: 18, color: "#d97706" }} className="tabular">
                    {d.rating ? `★ ${d.rating}` : "—"}
                  </div>
                </div>
              </div>
            </div>
          </Modal>
        );
      })()}

      {managingComplaint && (
        <Modal title={`Manage ${managingComplaint.id}`} onClose={() => setManagingComplaint(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (managingComplaint.status === "Rejected" && !String(managingComplaint.rejectReason || "").trim()) {
                addToast("Please enter a rejection reason when rejecting a complaint.", "warning");
                return;
              }
              if (backendConnected && getToken("admin")) {
                try {
                  const res = await adminApi.updateComplaint(managingComplaint.id, {
                    status: managingComplaint.status,
                    assignedTo: managingComplaint.assignedTo || "",
                    assignedDriverId: managingComplaint.assignedDriverId || undefined,
                    adminNote: managingComplaint.adminNote || "",
                    rejectReason: managingComplaint.status === "Rejected" ? (managingComplaint.rejectReason || "") : ""
                  });
                  setState((p) => ({
                    ...p,
                    complaints: p.complaints.map((c) => (c.id === managingComplaint.id ? res.data : c))
                  }));
                  addToast(`${managingComplaint.id} updated to ${managingComplaint.status}.`, "success");
                  setManagingComplaint(null);
                } catch (err) {
                  addToast(err.message || "Could not update complaint.", "danger");
                }
                return;
              }
              setState((p) => ({
                ...p,
                complaints: p.complaints.map((c) =>
                  c.id === managingComplaint.id
                    ? {
                        ...c,
                        ...managingComplaint,
                        assignedTo: managingComplaint.assignedTo || "",
                        adminNote: managingComplaint.adminNote || "",
                        rejectReason: managingComplaint.status === "Rejected" ? (managingComplaint.rejectReason || "") : "",
                        updatedAt: Date.now()
                      }
                    : c
                ),
                auditLog: appendAudit(p, {
                  category: "Complaint",
                  target: managingComplaint.id,
                  detail: `Updated status to ${managingComplaint.status}${managingComplaint.assignedTo ? ` · Assigned: ${managingComplaint.assignedTo}` : ""}`
                })
              }));
              addToast(`${managingComplaint.id} updated to ${managingComplaint.status}.`, "success");
              setManagingComplaint(null);
            }}
          >
            <div className="card compact" style={{ background: "var(--surface-muted)" }}>
              <div className="row-wrap" style={{ marginBottom: 4 }}>
                <span className="badge gray">{managingComplaint.issueType}</span>
                <span className="help">{state.areas.find((a) => a.id === managingComplaint.areaId)?.name || managingComplaint.areaName || managingComplaint.ward || ""}</span>
                {managingComplaint.phone && <span className="badge blue tabular">{managingComplaint.phone}</span>}
              </div>
              <p style={{ margin: "4px 0 0", fontSize: 13.5 }}>{managingComplaint.description}</p>
              {managingComplaint.photo && <img src={managingComplaint.photo} className="thumb-lg" style={{ marginTop: 8 }} alt="Complaint" />}
            </div>
            <div className="field">
              <label>Status</label>
              <select className="select" value={managingComplaint.status} onChange={(e) => setManagingComplaint((m) => ({ ...m, status: e.target.value }))}>
                {["Open", "Assigned", "Resolved", "Rejected"].map((st) => <option key={st}>{st}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Assign Driver / Vehicle (no OTP required)</label>
              <select
                className="select"
                value={managingComplaint.assignedTo || ""}
                onChange={(e) => {
                  const val = e.target.value;
                  const matchedDrv = state.drivers.find((d) => {
                    const lbl = `${d.name} (${state.vehicles.find((v) => v.id === d.vehicleId)?.reg || "Standby"})`;
                    return lbl === val;
                  });
                  setManagingComplaint((m) => ({
                    ...m,
                    assignedTo: val,
                    assignedDriverId: matchedDrv?.id || null,
                    status: val && m.status === "Open" ? "Assigned" : m.status
                  }));
                }}
              >
                <option value="">— Unassigned —</option>
                {state.drivers.map((d) => {
                  const lbl = `${d.name} (${state.vehicles.find((v) => v.id === d.vehicleId)?.reg || "Standby"})`;
                  return <option key={d.id} value={lbl}>{lbl}</option>;
                })}
              </select>
            </div>
            <div className="field">
              <div className="between" style={{ marginBottom: 4 }}>
                <label style={{ margin: 0 }}>Resolution Note</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={aiBusy || !backendConnected}
                  onClick={async () => {
                    setAiBusy(true);
                    try {
                      const res = await aiApi.draftComplaintReply({
                        complaintId: managingComplaint.id,
                        status: managingComplaint.status,
                        assignedTo: managingComplaint.assignedTo || ""
                      });
                      if (res.data?.note) {
                        if (managingComplaint.status === "Rejected") {
                          setManagingComplaint((m) => ({ ...m, rejectReason: res.data.note }));
                        } else {
                          setManagingComplaint((m) => ({ ...m, adminNote: res.data.note }));
                        }
                        addToast(`AI drafted note (${res.data.engine === "gemini" ? "Gemini" : "built-in"}).`, "success");
                      }
                    } catch (err) {
                      addToast(err.message || "Could not draft reply.", "warning");
                    } finally {
                      setAiBusy(false);
                    }
                  }}
                >
                  {aiBusy ? "Drafting…" : "✨ AI Draft Reply"}
                </button>
              </div>
              <textarea className="textarea" value={managingComplaint.adminNote || ""} onChange={(e) => setManagingComplaint((m) => ({ ...m, adminNote: e.target.value }))} />
            </div>
            <div className="field"><label>Rejection Reason (if Rejected)</label><input className="input" value={managingComplaint.rejectReason || ""} onChange={(e) => setManagingComplaint((m) => ({ ...m, rejectReason: e.target.value }))} /></div>
            <button type="submit" className="btn btn-primary btn-lg">Save Update</button>
          </form>
        </Modal>
      )}

      {editingArea && (
        <Modal title={`Edit Area & Geofence · ${editingArea.name}`} onClose={() => setEditingArea(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const radius = Math.max(40, Math.min(300, Number(editingArea.geofenceRadius) || 100));
              if (String(editingArea.lat ?? "").trim() === "" || String(editingArea.lng ?? "").trim() === "" || !Number.isFinite(Number(editingArea.lat)) || !Number.isFinite(Number(editingArea.lng))) {
                addToast("Pick a valid location on the map or enter Latitude & Longitude.", "warning");
                return;
              }
              const payload = {
                ward: editingArea.ward.trim(),
                name: editingArea.name.trim(),
                street: editingArea.street.trim(),
                routeId: editingArea.routeId,
                scheduledTime: editingArea.scheduledTime.trim(),
                geofenceRadius: radius,
                households: Number(editingArea.households) || 0,
                lat: Number(editingArea.lat),
                lng: Number(editingArea.lng)
              };
              try {
                const res = await adminApi.updateArea(editingArea.id, payload);
                setState((p) => ({
                  ...p,
                  areas: p.areas.map((a) => (a.id === editingArea.id ? res.data : a))
                }));
                if (onRefreshAdmin) await onRefreshAdmin();
                setEditingArea(null);
                addToast("Area & geofence updated.", "success");
              } catch (err) {
                addToast(err.message || "Could not update area.", "danger");
              }
            }}
          >
            <div className="grid-2">
              <div className="field"><label>Ward</label><input className="input" value={editingArea.ward} onChange={(e) => setEditingArea((a) => ({ ...a, ward: e.target.value }))} required /></div>
              <div className="field"><label>Route</label><select className="select" value={editingArea.routeId} onChange={(e) => setEditingArea((a) => ({ ...a, routeId: e.target.value }))}>{state.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
            </div>
            <div className="field"><label>Locality Name</label><input className="input" value={editingArea.name} onChange={(e) => setEditingArea((a) => ({ ...a, name: e.target.value }))} required /></div>
            <div className="field"><label>Street</label><input className="input" value={editingArea.street} onChange={(e) => setEditingArea((a) => ({ ...a, street: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field"><label>Scheduled Time</label><input type="time" className="input tabular" value={String(editingArea.scheduledTime || "07:30").slice(0, 5)} onChange={(e) => setEditingArea((a) => ({ ...a, scheduledTime: e.target.value }))} required /></div>
              <div className="field"><label>Geofence Radius (m)</label><input type="number" min={40} max={300} className="input tabular" value={editingArea.geofenceRadius || 100} onChange={(e) => setEditingArea((a) => ({ ...a, geofenceRadius: e.target.value }))} required /></div>
            </div>
            <div className="field">
              <label>Location on Map (search any city/street, click or drag pin)</label>
              <LocationPickerMap
                lat={editingArea.lat}
                lng={editingArea.lng}
                onPickLocation={({ lat, lng, place }) =>
                  setEditingArea((a) => ({
                    ...a,
                    lat: String(lat),
                    lng: String(lng),
                    ...(place?.street && !a.street ? { street: place.street } : {})
                  }))
                }
              />
            </div>
            <div className="grid-2">
              <div className="field"><label>Latitude</label><input type="number" step="any" className="input tabular" value={editingArea.lat} onChange={(e) => setEditingArea((a) => ({ ...a, lat: e.target.value }))} required /></div>
              <div className="field"><label>Longitude</label><input type="number" step="any" className="input tabular" value={editingArea.lng} onChange={(e) => setEditingArea((a) => ({ ...a, lng: e.target.value }))} required /></div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Changes</button>
          </form>
        </Modal>
      )}

      {showRouteModal && (
        <Modal title="Add Collection Route" onClose={() => setShowRouteModal(false)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                let assignedVehicleId = newRoute.vehicleId || null;
                if (newRoute.newVehicleReg && newRoute.newVehicleReg.trim()) {
                  const vRes = await adminApi.createVehicle({
                    reg: newRoute.newVehicleReg.trim().toUpperCase(),
                    type: "Compactor (3.5T)",
                    status: "active",
                    fuel: 100
                  });
                  assignedVehicleId = vRes.data.id;
                }
                const wardLabel =
                  formatHierarchyWard({
                    wardNumber: newRoute.wardNumber,
                    locality: newRoute.locality,
                    taluk: newRoute.taluk,
                    district: newRoute.district
                  }) || newRoute.ward.trim();
                const res = await adminApi.createRoute({
                  name: newRoute.name.trim(),
                  ward: wardLabel,
                  stateName: newRoute.stateName,
                  district: newRoute.district,
                  taluk: newRoute.taluk,
                  wardNumber: newRoute.wardNumber,
                  locality: newRoute.locality,
                  startScheduled: String(newRoute.startScheduled || "07:00").trim().slice(0, 5),
                  vehicleId: assignedVehicleId,
                  driverId: newRoute.driverId || null,
                  stops: newRoute.stops || []
                });
                const created = res.data;
                setState((p) => ({
                  ...p,
                  routes: [...p.routes, { id: created.id, name: created.name, ward: created.ward, stateName: created.stateName, district: created.district, taluk: created.taluk, wardNumber: created.wardNumber, locality: created.locality, startScheduled: created.startScheduled, vehicleId: created.vehicleId, driverId: created.driverId }],
                  trips: created.trip ? { ...p.trips, [created.id]: created.trip } : p.trips,
                  areas: created.stops?.length ? [...p.areas, ...created.stops] : p.areas
                }));
                if (onRefreshAdmin) await onRefreshAdmin();
                const shouldAddStop = addStopAfterRoute && !(created.stops?.length);
                const createdWard = created.ward;
                const createdId = created.id;
                setNewRoute({ name: "", ward: "", stateName: "", district: "", taluk: "", wardNumber: "", locality: "", startScheduled: "07:00", vehicleId: "", newVehicleReg: "", driverId: "", stops: [] });
                setShowRouteModal(false);
                addToast(
                  `Route "${created.name}" created${created.stops?.length ? ` with ${created.stops.length} stop(s)` : ""}!`,
                  "success"
                );
                if (shouldAddStop) {
                  setNewArea((a) => ({
                    ...a,
                    ward: createdWard,
                    stateName: created.stateName || "",
                    district: created.district || "",
                    taluk: created.taluk || "",
                    wardNumber: created.wardNumber || "",
                    locality: created.locality || "",
                    name: created.locality || "",
                    routeId: createdId,
                    scheduledTime: String(created.startScheduled || "07:30").slice(0, 5)
                  }));
                  setShowAreaModal(true);
                }
              } catch (err) {
                addToast(err.message || "Could not create route.", "danger");
              }
            }}
          >
            <div className="field"><label>Route Name</label><input className="input" placeholder="e.g. Bhadravathi Ward 29 Jannapura Loop" value={newRoute.name} onChange={(e) => setNewRoute((r) => ({ ...r, name: e.target.value }))} required /></div>
            <div className="field">
              <label>Location Hierarchy (State → District → Taluk → Ward → Locality)</label>
              <IndiaLocationSelector
                compact
                value={{
                  stateName: newRoute.stateName,
                  district: newRoute.district,
                  taluk: newRoute.taluk,
                  wardNumber: newRoute.wardNumber,
                  locality: newRoute.locality
                }}
                onChange={(loc) =>
                  setNewRoute((r) => ({
                    ...r,
                    stateName: loc.stateName,
                    district: loc.district,
                    taluk: loc.taluk,
                    wardNumber: loc.wardNumber,
                    locality: loc.locality,
                    ward: loc.fullLabel,
                    name: r.name || (loc.locality ? `${loc.wardNumber ? loc.wardNumber + " " : ""}${loc.locality} Route` : "")
                  }))
                }
                onLocate={(target) => setRouteMapFocus({ ...target, ts: Date.now() })}
              />
            </div>
            <div className="grid-2">
              <div className="field"><label>Start Time</label><input type="time" className="input tabular" value={String(newRoute.startScheduled || "07:00").slice(0, 5)} onChange={(e) => setNewRoute((r) => ({ ...r, startScheduled: e.target.value }))} required /></div>
              <div className="field">
                <label>Assign Driver (optional)</label>
                <select className="select" value={newRoute.driverId} onChange={(e) => setNewRoute((r) => ({ ...r, driverId: e.target.value }))}>
                  <option value="">— None yet —</option>
                  {state.drivers.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
                </select>
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Pick Existing Vehicle (optional)</label>
                <select className="select" value={newRoute.vehicleId} onChange={(e) => setNewRoute((r) => ({ ...r, vehicleId: e.target.value }))}>
                  <option value="">— None yet —</option>
                  {state.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg} ({v.status})</option>)}
                </select>
              </div>
              <div className="field">
                <label>Or New Vehicle No. (optional)</label>
                <input className="input tabular" placeholder="e.g. KA-14-G-5501" value={newRoute.newVehicleReg || ""} onChange={(e) => setNewRoute((r) => ({ ...r, newVehicleReg: e.target.value }))} />
              </div>
            </div>
            <div className="field">
              <label>Plot Stops on Map (auto-centers to your selected Taluk / Ward)</label>
              <LocationPickerMap
                height={210}
                focusTarget={routeMapFocus}
                multiStops={newRoute.stops || []}
                onAddStop={(stop) =>
                  setNewRoute((r) => ({
                    ...r,
                    ward: r.ward || stop.ward || "",
                    stops: [
                      ...(r.stops || []),
                      {
                        ...stop,
                        ward: stop.ward || r.ward || "",
                        scheduledTime: r.startScheduled || "07:00",
                        geofenceRadius: 100
                      }
                    ]
                  }))
                }
              />
              {(newRoute.stops || []).length > 0 && (
                <div className="row-wrap" style={{ marginTop: 6, gap: 6 }}>
                  {newRoute.stops.map((st, idx) => (
                    <span key={`${st.lat}-${st.lng}-${idx}`} className="badge blue" style={{ gap: 5 }}>
                      {idx + 1}. {st.name}
                      <button
                        type="button"
                        onClick={() =>
                          setNewRoute((r) => ({
                            ...r,
                            stops: r.stops.filter((_, i) => i !== idx)
                          }))
                        }
                        style={{ border: 0, background: "none", color: "inherit", padding: 0, fontWeight: 800, cursor: "pointer" }}
                        title="Remove stop"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <button type="submit" className="btn btn-primary btn-lg">
              Create Route{(newRoute.stops || []).length > 0 ? ` (${newRoute.stops.length} stops)` : ""}
            </button>
          </form>
        </Modal>
      )}

      {editingRoute && (
        <Modal title={`Edit Route · ${editingRoute.name}`} onClose={() => setEditingRoute(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                let assignedVehicleId = editingRoute.vehicleId || null;
                if (editingRoute.newVehicleReg && editingRoute.newVehicleReg.trim()) {
                  const vRes = await adminApi.createVehicle({
                    reg: editingRoute.newVehicleReg.trim().toUpperCase(),
                    type: "Compactor (3.5T)",
                    status: "active",
                    fuel: 100
                  });
                  assignedVehicleId = vRes.data.id;
                }
                await adminApi.updateRoute(editingRoute.id, {
                  name: editingRoute.name.trim(),
                  ward: editingRoute.ward.trim(),
                  startScheduled: editingRoute.startScheduled.trim(),
                  vehicleId: assignedVehicleId,
                  driverId: editingRoute.driverId || null,
                  origin: editingRoute.originName != null
                    ? (editingRoute.originName.trim() ? { name: editingRoute.originName.trim(), lat: editingRoute.origin?.lat ?? null, lng: editingRoute.origin?.lng ?? null } : null)
                    : editingRoute.origin,
                  destination: editingRoute.destinationName != null
                    ? (editingRoute.destinationName.trim() ? { name: editingRoute.destinationName.trim(), lat: editingRoute.destination?.lat ?? null, lng: editingRoute.destination?.lng ?? null } : null)
                    : editingRoute.destination
                });
                if (onRefreshAdmin) await onRefreshAdmin();
                setEditingRoute(null);
                addToast("Route updated.", "success");
              } catch (err) {
                addToast(err.message || "Could not update route.", "danger");
              }
            }}
          >
            <div className="field"><label>Route Name</label><input className="input" value={editingRoute.name} onChange={(e) => setEditingRoute((r) => ({ ...r, name: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field"><label>Ward</label><input className="input" value={editingRoute.ward} onChange={(e) => setEditingRoute((r) => ({ ...r, ward: e.target.value }))} required /></div>
              <div className="field"><label>Start Time</label><input type="time" className="input tabular" value={String(editingRoute.startScheduled || "07:00").slice(0, 5)} onChange={(e) => setEditingRoute((r) => ({ ...r, startScheduled: e.target.value }))} required /></div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Assigned Vehicle</label>
                <select className="select" value={editingRoute.vehicleId} onChange={(e) => setEditingRoute((r) => ({ ...r, vehicleId: e.target.value }))}>
                  <option value="">— Unassigned —</option>
                  {state.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg} ({v.status})</option>)}
                </select>
              </div>
              <div className="field">
                <label>Or New Vehicle No.</label>
                <input className="input tabular" placeholder="e.g. KA-01-G-5501" value={editingRoute.newVehicleReg || ""} onChange={(e) => setEditingRoute((r) => ({ ...r, newVehicleReg: e.target.value }))} />
              </div>
            </div>
            <div className="field">
              <label>Assigned Driver</label>
              <select className="select" value={editingRoute.driverId} onChange={(e) => setEditingRoute((r) => ({ ...r, driverId: e.target.value }))}>
                <option value="">— Unassigned —</option>
                {state.drivers.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.code})</option>)}
              </select>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>From (Start Point)</label>
                <input
                  className="input"
                  placeholder="e.g. Municipal Depot"
                  value={editingRoute.originName ?? editingRoute.origin?.name ?? ""}
                  onChange={(e) => setEditingRoute((r) => ({ ...r, originName: e.target.value }))}
                />
              </div>
              <div className="field">
                <label>To (Destination)</label>
                <input
                  className="input"
                  placeholder="e.g. Ward 29 Transfer Station"
                  value={editingRoute.destinationName ?? editingRoute.destination?.name ?? ""}
                  onChange={(e) => setEditingRoute((r) => ({ ...r, destinationName: e.target.value }))}
                />
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Route</button>
          </form>
        </Modal>
      )}

      {showDriverModal && (() => {
        const knownWards = Array.from(
          new Set([
            ...state.routes.map((r) => r.ward),
            ...state.areas.map((a) => a.ward)
          ].filter(Boolean))
        );
        const filteredRoutes = newDriver.areaFilter
          ? state.routes.filter((r) => r.ward.toLowerCase().includes(newDriver.areaFilter.toLowerCase()))
          : state.routes;
        return (
          <Modal title="Add Driver · Assign Vehicle & Route" onClose={() => setShowDriverModal(false)}>
            <form
              className="stack-sm"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const payload = {
                    code: newDriver.code.trim().toUpperCase(),
                    name: newDriver.name.trim(),
                    phone: newDriver.phone.trim(),
                    pin: newDriver.pin.trim()
                  };
                  if (newDriver.vehicleMode === "new" && newDriver.newVehicleReg.trim()) {
                    payload.newVehicle = {
                      reg: newDriver.newVehicleReg.trim().toUpperCase(),
                      type: newDriver.newVehicleType.trim() || "Auto Tipper (1.5T)",
                      status: "active",
                      fuel: Number(newDriver.newVehicleFuel) || 100
                    };
                  } else if (newDriver.vehicleId) {
                    payload.vehicleId = newDriver.vehicleId;
                  }
                  if (newDriver.routeMode === "new" && newDriver.newRouteName.trim()) {
                    const wardLabel =
                      formatHierarchyWard({
                        wardNumber: newDriver.wardNumber,
                        locality: newDriver.locality,
                        taluk: newDriver.taluk,
                        district: newDriver.district
                      }) || (newDriver.newRouteWard || newDriver.areaFilter || "General Area").trim();
                    payload.newRoute = {
                      name: newDriver.newRouteName.trim(),
                      ward: wardLabel,
                      stateName: newDriver.stateName,
                      district: newDriver.district,
                      taluk: newDriver.taluk,
                      wardNumber: newDriver.wardNumber,
                      locality: newDriver.locality,
                      startScheduled: String(newDriver.newRouteStart || "07:00").slice(0, 5)
                    };
                  } else if (newDriver.routeId) {
                    payload.routeId = newDriver.routeId;
                  }
                  if (newDriver.originName?.trim()) {
                    payload.origin = { name: newDriver.originName.trim() };
                  }
                  if (newDriver.destinationName?.trim()) {
                    payload.destination = {
                      name: newDriver.destinationName.trim(),
                      lat: newDriver.destinationLat !== "" && newDriver.destinationLat != null ? Number(newDriver.destinationLat) : null,
                      lng: newDriver.destinationLng !== "" && newDriver.destinationLng != null ? Number(newDriver.destinationLng) : null
                    };
                  }

                  const res = await adminApi.createDriver(payload);
                  setState((p) => ({ ...p, drivers: [...p.drivers, res.data] }));
                  if (onRefreshAdmin) await onRefreshAdmin();
                  setNewDriver({
                    code: "",
                    name: "",
                    phone: "",
                    pin: "",
                    areaFilter: "",
                    vehicleMode: "existing",
                    vehicleId: "",
                    newVehicleReg: "",
                    newVehicleType: "Auto Tipper (1.5T)",
                    newVehicleFuel: 100,
                    routeMode: "existing",
                    routeId: "",
                    newRouteName: "",
                    newRouteWard: "",
                    newRouteStart: "07:00",
                    stateName: "",
                    district: "",
                    taluk: "",
                    wardNumber: "",
                    locality: "",
                    originName: "",
                    destinationName: "",
                    destinationLat: "",
                    destinationLng: ""
                  });
                  setShowDriverModal(false);
                  addToast("Driver, vehicle & route saved!", "success");
                } catch (err) {
                  addToast(err.message || "Could not add driver.", "danger");
                }
              }}
            >
              <div className="grid-2">
                <div className="field"><label>Employee Code</label><input className="input" placeholder="e.g. DRV-201" value={newDriver.code} onChange={(e) => setNewDriver((d) => ({ ...d, code: e.target.value }))} required /></div>
                <div className="field"><label>Login PIN (4–8 digits)</label><input type="password" className="input tabular" minLength={4} maxLength={8} placeholder="e.g. 4321" value={newDriver.pin} onChange={(e) => setNewDriver((d) => ({ ...d, pin: e.target.value }))} required /></div>
              </div>
              <div className="grid-2">
                <div className="field"><label>Full Name</label><input className="input" placeholder="Driver name" value={newDriver.name} onChange={(e) => setNewDriver((d) => ({ ...d, name: e.target.value }))} required /></div>
                <div className="field"><label>Mobile Number</label><input type="tel" className="input tabular" placeholder="10-digit phone" value={newDriver.phone} onChange={(e) => setNewDriver((d) => ({ ...d, phone: e.target.value }))} required /></div>
              </div>

              <div className="divider" style={{ margin: "6px 0" }} />

              <div className="field">
                <div className="between">
                  <label style={{ margin: 0 }}>Vehicle Number</label>
                  <div className="map-layer-toggle">
                    <button type="button" className={`map-layer-btn ${newDriver.vehicleMode === "existing" ? "active" : ""}`} onClick={() => setNewDriver((d) => ({ ...d, vehicleMode: "existing" }))}>Existing</button>
                    <button type="button" className={`map-layer-btn ${newDriver.vehicleMode === "new" ? "active" : ""}`} onClick={() => setNewDriver((d) => ({ ...d, vehicleMode: "new" }))}>+ New Vehicle</button>
                  </div>
                </div>
                {newDriver.vehicleMode === "new" ? (
                  <div className="grid-2" style={{ marginTop: 6 }}>
                    <input className="input tabular" placeholder="Vehicle No. (e.g. KA-09-G-2041)" value={newDriver.newVehicleReg} onChange={(e) => setNewDriver((d) => ({ ...d, newVehicleReg: e.target.value }))} required />
                    <input className="input" placeholder="Type (e.g. Auto Tipper)" value={newDriver.newVehicleType} onChange={(e) => setNewDriver((d) => ({ ...d, newVehicleType: e.target.value }))} />
                  </div>
                ) : (
                  <select className="select" style={{ marginTop: 6 }} value={newDriver.vehicleId} onChange={(e) => setNewDriver((d) => ({ ...d, vehicleId: e.target.value }))}>
                    <option value="">— Select existing or switch to + New Vehicle —</option>
                    {state.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg} · {v.type} ({v.status})</option>)}
                  </select>
                )}
              </div>

              <div className="field">
                <div className="between">
                  <label style={{ margin: 0 }}>Route (by Area / Ward)</label>
                  <div className="map-layer-toggle">
                    <button type="button" className={`map-layer-btn ${newDriver.routeMode === "existing" ? "active" : ""}`} onClick={() => setNewDriver((d) => ({ ...d, routeMode: "existing" }))}>Existing</button>
                    <button type="button" className={`map-layer-btn ${newDriver.routeMode === "new" ? "active" : ""}`} onClick={() => setNewDriver((d) => ({ ...d, routeMode: "new" }))}>+ New Route</button>
                  </div>
                </div>

                {newDriver.routeMode === "new" ? (
                  <div className="stack-sm" style={{ marginTop: 6 }}>
                    <IndiaLocationSelector
                      compact
                      value={{
                        stateName: newDriver.stateName,
                        district: newDriver.district,
                        taluk: newDriver.taluk,
                        wardNumber: newDriver.wardNumber,
                        locality: newDriver.locality
                      }}
                      onChange={(loc) =>
                        setNewDriver((d) => ({
                          ...d,
                          stateName: loc.stateName,
                          district: loc.district,
                          taluk: loc.taluk,
                          wardNumber: loc.wardNumber,
                          locality: loc.locality,
                          newRouteWard: loc.fullLabel,
                          newRouteName:
                            d.newRouteName ||
                            (loc.locality ? `${loc.wardNumber ? loc.wardNumber + " " : ""}${loc.locality} Route` : "")
                        }))
                      }
                    />
                    <div className="grid-2">
                      <input className="input" placeholder="Route Name (e.g. Ward 29 Jannapura Loop)" value={newDriver.newRouteName} onChange={(e) => setNewDriver((d) => ({ ...d, newRouteName: e.target.value }))} required />
                      <input type="time" className="input tabular" value={newDriver.newRouteStart} onChange={(e) => setNewDriver((d) => ({ ...d, newRouteStart: e.target.value }))} required />
                    </div>
                  </div>
                ) : (
                  <div className="stack-sm" style={{ marginTop: 6 }}>
                    {knownWards.length > 0 && (
                      <select
                        className="select"
                        value={newDriver.areaFilter}
                        onChange={(e) => setNewDriver((d) => ({ ...d, areaFilter: e.target.value, routeId: "" }))}
                      >
                        <option value="">All Areas / Wards</option>
                        {knownWards.map((w) => <option key={w} value={w}>{w}</option>)}
                      </select>
                    )}
                    <select className="select" value={newDriver.routeId} onChange={(e) => setNewDriver((d) => ({ ...d, routeId: e.target.value }))}>
                      <option value="">— Select existing or switch to + New Route —</option>
                      {filteredRoutes.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.ward})</option>)}
                    </select>
                  </div>
                )}
                <datalist id="cw-wards-list">
                  {knownWards.map((w) => <option key={w} value={w} />)}
                </datalist>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>Start Point / From (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Municipal Depot"
                    value={newDriver.originName || ""}
                    onChange={(e) => setNewDriver((d) => ({ ...d, originName: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>End Point / Destination (To)</label>
                  <input
                    className="input"
                    placeholder="e.g. Ward 29 Transfer Station"
                    value={newDriver.destinationName || ""}
                    onChange={(e) => setNewDriver((d) => ({ ...d, destinationName: e.target.value }))}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-primary btn-lg">Save Driver & Assignments</button>
            </form>
          </Modal>
        );
      })()}

      {editingDriver && (
        <Modal title={`Edit Driver · ${editingDriver.name}`} onClose={() => setEditingDriver(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await adminApi.updateDriver(editingDriver.id, {
                  code: editingDriver.code.trim().toUpperCase(),
                  name: editingDriver.name.trim(),
                  phone: editingDriver.phone.trim(),
                  ...(editingDriver.pin.trim() ? { pin: editingDriver.pin.trim() } : {}),
                  vehicleId: editingDriver.vehicleId || null,
                  routeId: editingDriver.routeId || null,
                  origin: (editingDriver.originName || "").trim()
                    ? {
                        name: editingDriver.originName.trim(),
                        lat: editingDriver.originLat !== "" && editingDriver.originLat != null ? Number(editingDriver.originLat) : null,
                        lng: editingDriver.originLng !== "" && editingDriver.originLng != null ? Number(editingDriver.originLng) : null
                      }
                    : null,
                  destination: (editingDriver.destinationName || "").trim()
                    ? {
                        name: editingDriver.destinationName.trim(),
                        lat: editingDriver.destinationLat !== "" && editingDriver.destinationLat != null ? Number(editingDriver.destinationLat) : null,
                        lng: editingDriver.destinationLng !== "" && editingDriver.destinationLng != null ? Number(editingDriver.destinationLng) : null
                      }
                    : null
                });
                if (onRefreshAdmin) await onRefreshAdmin();
                setEditingDriver(null);
                addToast("Driver updated.", "success");
              } catch (err) {
                addToast(err.message || "Could not update driver.", "danger");
              }
            }}
          >
            <div className="grid-2">
              <div className="field"><label>Employee Code</label><input className="input" value={editingDriver.code} onChange={(e) => setEditingDriver((d) => ({ ...d, code: e.target.value }))} required /></div>
              <div className="field"><label>New PIN (leave blank to keep)</label><input type="password" className="input tabular" value={editingDriver.pin} onChange={(e) => setEditingDriver((d) => ({ ...d, pin: e.target.value }))} /></div>
            </div>
            <div className="field"><label>Full Name</label><input className="input" value={editingDriver.name} onChange={(e) => setEditingDriver((d) => ({ ...d, name: e.target.value }))} required /></div>
            <div className="field"><label>Mobile Number</label><input type="tel" className="input tabular" value={editingDriver.phone} onChange={(e) => setEditingDriver((d) => ({ ...d, phone: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field">
                <label>Assigned Vehicle</label>
                <select className="select" value={editingDriver.vehicleId} onChange={(e) => setEditingDriver((d) => ({ ...d, vehicleId: e.target.value }))}>
                  <option value="">— Unassigned —</option>
                  {state.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Assigned Route</label>
                <select className="select" value={editingDriver.routeId} onChange={(e) => setEditingDriver((d) => ({ ...d, routeId: e.target.value }))}>
                  <option value="">— Unassigned —</option>
                  {state.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </div>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Start Point (From)</label>
                <input
                  className="input"
                  placeholder="e.g. Municipal Depot"
                  value={editingDriver.originName ?? editingDriver.origin?.name ?? ""}
                  onChange={(e) => setEditingDriver((d) => ({ ...d, originName: e.target.value }))}
                />
                {editingDriver.originLat !== "" && editingDriver.originLat != null && editingDriver.originLng !== "" && editingDriver.originLng != null && (
                  <div className="help tabular" style={{ marginTop: 2 }}>
                    Pin: {Number(editingDriver.originLat).toFixed(4)}, {Number(editingDriver.originLng).toFixed(4)}
                  </div>
                )}
              </div>
              <div className="field">
                <label>End Point (To / Destination)</label>
                <input
                  className="input"
                  placeholder="e.g. Ward 29 Transfer Station"
                  value={editingDriver.destinationName ?? editingDriver.destination?.name ?? ""}
                  onChange={(e) => setEditingDriver((d) => ({ ...d, destinationName: e.target.value }))}
                />
                {editingDriver.destinationLat !== "" && editingDriver.destinationLat != null && editingDriver.destinationLng !== "" && editingDriver.destinationLng != null && (
                  <div className="help tabular" style={{ marginTop: 2 }}>
                    Pin: {Number(editingDriver.destinationLat).toFixed(4)}, {Number(editingDriver.destinationLng).toFixed(4)}
                  </div>
                )}
              </div>
            </div>
            <div className="field">
              <div className="between" style={{ marginBottom: 4, flexWrap: "wrap", gap: 6 }}>
                <label style={{ margin: 0 }}>Optional: Pin Driver Start / End Point on Map</label>
                <div className="map-layer-toggle">
                  <button
                    type="button"
                    className={`map-layer-btn ${(editingDriver.pickTarget || "to") === "from" ? "active" : ""}`}
                    onClick={() => setEditingDriver((d) => ({ ...d, pickTarget: "from" }))}
                  >
                    Set Start (From)
                  </button>
                  <button
                    type="button"
                    className={`map-layer-btn ${(editingDriver.pickTarget || "to") === "to" ? "active" : ""}`}
                    onClick={() => setEditingDriver((d) => ({ ...d, pickTarget: "to" }))}
                  >
                    Set End (To)
                  </button>
                </div>
              </div>
              <LocationPickerMap
                height={190}
                lat={(editingDriver.pickTarget || "to") === "from" ? editingDriver.originLat : editingDriver.destinationLat}
                lng={(editingDriver.pickTarget || "to") === "from" ? editingDriver.originLng : editingDriver.destinationLng}
                placeholder={(editingDriver.pickTarget || "to") === "from" ? "Search driver start point (From)..." : "Search driver end point (To)..."}
                onPickLocation={({ lat, lng, place }) => {
                  const label = place?.name || place?.label || "";
                  if ((editingDriver.pickTarget || "to") === "from") {
                    setEditingDriver((d) => ({
                      ...d,
                      originLat: String(lat),
                      originLng: String(lng),
                      originName: d.originName || label
                    }));
                  } else {
                    setEditingDriver((d) => ({
                      ...d,
                      destinationLat: String(lat),
                      destinationLng: String(lng),
                      destinationName: d.destinationName || label
                    }));
                  }
                }}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Driver</button>
          </form>
        </Modal>
      )}

      {editingVehicle && (
        <Modal title={`Edit Vehicle · ${editingVehicle.reg}`} onClose={() => setEditingVehicle(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await adminApi.updateVehicle(editingVehicle.id, {
                  reg: editingVehicle.reg.trim().toUpperCase(),
                  type: editingVehicle.type.trim(),
                  status: editingVehicle.status,
                  fuel: Number(editingVehicle.fuel)
                });
                if (onRefreshAdmin) await onRefreshAdmin();
                setEditingVehicle(null);
                addToast("Vehicle updated.", "success");
              } catch (err) {
                addToast(err.message || "Could not update vehicle.", "danger");
              }
            }}
          >
            <div className="field"><label>Registration Number</label><input className="input" value={editingVehicle.reg} onChange={(e) => setEditingVehicle((v) => ({ ...v, reg: e.target.value }))} required /></div>
            <div className="field"><label>Type</label><input className="input" value={editingVehicle.type} onChange={(e) => setEditingVehicle((v) => ({ ...v, type: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field">
                <label>Status</label>
                <select className="select" value={editingVehicle.status} onChange={(e) => setEditingVehicle((v) => ({ ...v, status: e.target.value }))}>
                  <option value="standby">standby</option>
                  <option value="active">active</option>
                  <option value="maintenance">maintenance</option>
                  <option value="breakdown">breakdown</option>
                </select>
              </div>
              <div className="field"><label>Fuel %</label><input type="number" min={0} max={100} className="input tabular" value={editingVehicle.fuel} onChange={(e) => setEditingVehicle((v) => ({ ...v, fuel: e.target.value }))} required /></div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Vehicle</button>
          </form>
        </Modal>
      )}

      {backupRouteId && (
        <Modal title="Reassign Backup Vehicle" onClose={() => setBackupRouteId(null)}>
          <form className="stack-sm" onSubmit={confirmBackup}>
            <div className="field">
              <label>Select Backup Vehicle</label>
              <select className="select" value={backupVehicleId} onChange={(e) => setBackupVehicleId(e.target.value)}>
                {state.vehicles.filter((v) => v.id !== state.routes.find((r) => r.id === backupRouteId)?.vehicleId).map((v) => (
                  <option key={v.id} value={v.id}>{v.reg} — {v.type} ({v.status}, Fuel {v.fuel}%)</option>
                ))}
              </select>
            </div>
            <div className="field"><label>Reason</label><input className="input" value={backupReason} onChange={(e) => setBackupReason(e.target.value)} required /></div>
            <button type="submit" className="btn btn-primary btn-lg">Confirm Backup Assignment</button>
          </form>
        </Modal>
      )}

      {assigningPath && (
        <Modal
          title="Assign Vehicle Path (From → To)"
          onClose={() => setAssigningPath(null)}
        >
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!assigningPath.vehicleId) {
                addToast("Select a vehicle first.", "warning");
                return;
              }
              if (!assigningPath.fromName.trim() || !assigningPath.toName.trim()) {
                addToast("Enter both 'From' and 'To' locations.", "warning");
                return;
              }
              const payload = {
                routeId: assigningPath.routeId || undefined,
                driverId: assigningPath.driverId || null,
                startScheduled: assigningPath.startScheduled || "07:00",
                origin: {
                  name: assigningPath.fromName.trim(),
                  lat: assigningPath.fromLat !== "" && assigningPath.fromLat != null ? Number(assigningPath.fromLat) : null,
                  lng: assigningPath.fromLng !== "" && assigningPath.fromLng != null ? Number(assigningPath.fromLng) : null
                },
                destination: {
                  name: assigningPath.toName.trim(),
                  lat: assigningPath.toLat !== "" && assigningPath.toLat != null ? Number(assigningPath.toLat) : null,
                  lng: assigningPath.toLng !== "" && assigningPath.toLng != null ? Number(assigningPath.toLng) : null
                }
              };
              try {
                const res = await adminApi.assignVehicleTrip(assigningPath.vehicleId, payload);
                const updatedRoute = res.data?.route;
                if (updatedRoute) {
                  setState((p) => ({
                    ...p,
                    routes: p.routes.some((r) => r.id === updatedRoute.id)
                      ? p.routes.map((r) => (r.id === updatedRoute.id ? { ...r, ...updatedRoute } : r))
                      : [...p.routes, updatedRoute]
                  }));
                }
                if (onRefreshAdmin) await onRefreshAdmin();
                setAssigningPath(null);
                addToast(`Assigned path: ${payload.origin.name} → ${payload.destination.name}`, "success");
              } catch (err) {
                addToast(err.message || "Could not assign vehicle path.", "danger");
              }
            }}
          >
            <div className="grid-2">
              <div className="field">
                <label>Vehicle</label>
                <select
                  className="select"
                  value={assigningPath.vehicleId}
                  onChange={(e) => setAssigningPath((a) => ({ ...a, vehicleId: e.target.value }))}
                  required
                >
                  <option value="">— Select Vehicle —</option>
                  {state.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.reg} · {v.type} ({v.status})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Route (optional — auto-creates if blank)</label>
                <select
                  className="select"
                  value={assigningPath.routeId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const r = state.routes.find((x) => x.id === nextId);
                    setAssigningPath((a) => ({
                      ...a,
                      routeId: nextId,
                      driverId: r ? (r.driverId || "") : a.driverId,
                      startScheduled: r ? String(r.startScheduled || "07:00").slice(0, 5) : a.startScheduled,
                      fromName: r?.origin?.name || a.fromName,
                      fromLat: r?.origin?.lat ?? a.fromLat,
                      fromLng: r?.origin?.lng ?? a.fromLng,
                      toName: r?.destination?.name || a.toName,
                      toLat: r?.destination?.lat ?? a.toLat,
                      toLng: r?.destination?.lng ?? a.toLng
                    }));
                  }}
                >
                  <option value="">+ Create new route for this path</option>
                  {state.routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.ward})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Driver (optional)</label>
                <select
                  className="select"
                  value={assigningPath.driverId}
                  onChange={(e) => setAssigningPath((a) => ({ ...a, driverId: e.target.value }))}
                >
                  <option value="">— Keep / Unassigned —</option>
                  {state.drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Start Time</label>
                <input
                  type="time"
                  className="input tabular"
                  value={assigningPath.startScheduled}
                  onChange={(e) => setAssigningPath((a) => ({ ...a, startScheduled: e.target.value }))}
                  required
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>From (Start Location)</label>
                <input
                  className="input"
                  placeholder="e.g. Municipal Depot, Bhadravathi"
                  value={assigningPath.fromName}
                  onChange={(e) => setAssigningPath((a) => ({ ...a, fromName: e.target.value }))}
                  required
                />
                {assigningPath.fromLat !== "" && assigningPath.fromLng !== "" && (
                  <div className="help tabular" style={{ marginTop: 2 }}>
                    Pin: {Number(assigningPath.fromLat).toFixed(4)}, {Number(assigningPath.fromLng).toFixed(4)}
                  </div>
                )}
              </div>
              <div className="field">
                <label>To (Destination Location)</label>
                <input
                  className="input"
                  placeholder="e.g. Ward 29 Jannapura Bus Stand"
                  value={assigningPath.toName}
                  onChange={(e) => setAssigningPath((a) => ({ ...a, toName: e.target.value }))}
                  required
                />
                {assigningPath.toLat !== "" && assigningPath.toLng !== "" && (
                  <div className="help tabular" style={{ marginTop: 2 }}>
                    Pin: {Number(assigningPath.toLat).toFixed(4)}, {Number(assigningPath.toLng).toFixed(4)}
                  </div>
                )}
              </div>
            </div>

            <div className="field">
              <div className="between" style={{ marginBottom: 4, flexWrap: "wrap", gap: 6 }}>
                <label style={{ margin: 0 }}>Optional: Pin Exact Locations on Map</label>
                <div className="map-layer-toggle">
                  <button
                    type="button"
                    className={`map-layer-btn ${assigningPath.pickTarget === "from" ? "active" : ""}`}
                    onClick={() => setAssigningPath((a) => ({ ...a, pickTarget: "from" }))}
                  >
                    Set From Pin
                  </button>
                  <button
                    type="button"
                    className={`map-layer-btn ${assigningPath.pickTarget === "to" ? "active" : ""}`}
                    onClick={() => setAssigningPath((a) => ({ ...a, pickTarget: "to" }))}
                  >
                    Set To Pin
                  </button>
                </div>
              </div>
              <LocationPickerMap
                height={200}
                lat={assigningPath.pickTarget === "to" ? assigningPath.toLat : assigningPath.fromLat}
                lng={assigningPath.pickTarget === "to" ? assigningPath.toLng : assigningPath.fromLng}
                placeholder={assigningPath.pickTarget === "to" ? "Search destination (To)..." : "Search start location (From)..."}
                onPickLocation={({ lat, lng, place }) => {
                  const label = place?.name || place?.label || "";
                  if (assigningPath.pickTarget === "to") {
                    setAssigningPath((a) => ({
                      ...a,
                      toLat: String(lat),
                      toLng: String(lng),
                      toName: a.toName || label
                    }));
                  } else {
                    setAssigningPath((a) => ({
                      ...a,
                      fromLat: String(lat),
                      fromLng: String(lng),
                      fromName: a.fromName || label
                    }));
                  }
                }}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-lg">
              Save From → To Assignment
            </button>
          </form>
        </Modal>
      )}

      {showAreaModal && (
        <Modal title="Add Collection Area" onClose={() => setShowAreaModal(false)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const radius = Math.max(40, Math.min(300, Number(newArea.geofenceRadius) || 100));
              const routeIdToUse = newArea.routeId || state.routes[0]?.id;
              if (!routeIdToUse) {
                addToast("Create a route first before adding areas.", "warning");
                return;
              }
              if (String(newArea.lat ?? "").trim() === "" || String(newArea.lng ?? "").trim() === "" || !Number.isFinite(Number(newArea.lat)) || !Number.isFinite(Number(newArea.lng))) {
                addToast("Pick a valid location on the map or enter Latitude & Longitude.", "warning");
                return;
              }
              try {
                const wardLabel =
                  formatHierarchyWard({
                    wardNumber: newArea.wardNumber,
                    locality: newArea.locality,
                    taluk: newArea.taluk,
                    district: newArea.district
                  }) || newArea.ward.trim();
                const res = await adminApi.createArea({
                  ward: wardLabel,
                  stateName: newArea.stateName,
                  district: newArea.district,
                  taluk: newArea.taluk,
                  wardNumber: newArea.wardNumber,
                  locality: newArea.locality,
                  name: newArea.name.trim(),
                  street: newArea.street.trim(),
                  routeId: routeIdToUse,
                  scheduledTime: newArea.scheduledTime.trim(),
                  geofenceRadius: radius,
                  households: Number(newArea.households) || 150,
                  lat: Number(newArea.lat),
                  lng: Number(newArea.lng)
                });
                const created = res.data;
                setState((p) => ({
                  ...p,
                  areas: [...p.areas, created],
                  selectedAreaId: p.selectedAreaId || created.id,
                  weeklySchedule: { ...p.weeklySchedule, [created.id]: defaultWeek(created.scheduledTime) }
                }));
                if (onRefreshAdmin) await onRefreshAdmin();
                setNewArea({
                  ward: newArea.ward,
                  stateName: newArea.stateName,
                  district: newArea.district,
                  taluk: newArea.taluk,
                  wardNumber: "",
                  locality: "",
                  name: "",
                  street: "",
                  routeId: routeIdToUse,
                  scheduledTime: "07:30",
                  geofenceRadius: 100,
                  households: 150,
                  lat: newArea.lat,
                  lng: newArea.lng
                });
                setShowAreaModal(false);
                addToast("Area added & logged.", "success");
              } catch (err) {
                addToast(err.message || "Could not create area.", "danger");
              }
            }}
          >
            <div className="field">
              <label>Location Hierarchy (State → District → Taluk → Ward → Locality)</label>
              <IndiaLocationSelector
                compact
                value={{
                  stateName: newArea.stateName,
                  district: newArea.district,
                  taluk: newArea.taluk,
                  wardNumber: newArea.wardNumber,
                  locality: newArea.locality
                }}
                onChange={(loc) =>
                  setNewArea((a) => ({
                    ...a,
                    stateName: loc.stateName,
                    district: loc.district,
                    taluk: loc.taluk,
                    wardNumber: loc.wardNumber,
                    locality: loc.locality,
                    ward: loc.fullLabel,
                    name: loc.locality || a.name
                  }))
                }
                onLocate={(target) => {
                  setAreaMapFocus({ ...target, ts: Date.now() });
                  setNewArea((a) => ({
                    ...a,
                    lat: String(Number(target.lat).toFixed(6)),
                    lng: String(Number(target.lng).toFixed(6)),
                    street: a.street || target.place?.street || ""
                  }));
                }}
              />
            </div>
            <div className="grid-2">
              <div className="field"><label>Locality / Stop Name</label><input className="input" placeholder="e.g. Jannapura" value={newArea.name} onChange={(e) => setNewArea((a) => ({ ...a, name: e.target.value }))} required /></div>
              <div className="field"><label>Scheduled Time</label><input type="time" className="input tabular" value={String(newArea.scheduledTime || "07:30").slice(0, 5)} onChange={(e) => setNewArea((a) => ({ ...a, scheduledTime: e.target.value }))} required /></div>
            </div>
            <div className="field"><label>Street / Landmark</label><input className="input" placeholder="e.g. Main Road, Near Bus Stand" value={newArea.street} onChange={(e) => setNewArea((a) => ({ ...a, street: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field"><label>Route</label><select className="select" value={newArea.routeId || state.routes[0]?.id || ""} onChange={(e) => setNewArea((a) => ({ ...a, routeId: e.target.value }))} required>{state.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
              <div className="field"><label>Geofence Radius (m)</label><input type="number" min={40} max={300} className="input tabular" value={newArea.geofenceRadius} onChange={(e) => setNewArea((a) => ({ ...a, geofenceRadius: e.target.value }))} required /></div>
            </div>
            <div className="field">
              <label>Fine-Tune Stop Pin on Map (auto-centered to selected Taluk / Ward)</label>
              <LocationPickerMap
                lat={newArea.lat}
                lng={newArea.lng}
                focusTarget={areaMapFocus}
                onPickLocation={({ lat, lng, place }) =>
                  setNewArea((a) => ({
                    ...a,
                    lat: String(lat),
                    lng: String(lng),
                    name: a.name || place?.name || "",
                    street: a.street || place?.street || "",
                    locality: a.locality || place?.name || ""
                  }))
                }
              />
            </div>
            <div className="grid-2">
              <div className="field"><label>Latitude</label><input type="number" step="any" className="input tabular" value={newArea.lat} onChange={(e) => setNewArea((a) => ({ ...a, lat: e.target.value }))} required /></div>
              <div className="field"><label>Longitude</label><input type="number" step="any" className="input tabular" value={newArea.lng} onChange={(e) => setNewArea((a) => ({ ...a, lng: e.target.value }))} required /></div>
            </div>
            <div className="between">
              <span className="help">Stand at the stop to capture exact GPS coordinates.</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  if (!navigator.geolocation) {
                    addToast("Geolocation unavailable in this browser.", "warning");
                    return;
                  }
                  navigator.geolocation.getCurrentPosition(
                    (pos) => {
                      setNewArea((a) => ({
                        ...a,
                        lat: pos.coords.latitude.toFixed(6),
                        lng: pos.coords.longitude.toFixed(6)
                      }));
                      addToast("GPS coordinates captured!", "success");
                    },
                    () => addToast("Location permission denied.", "warning"),
                    { enableHighAccuracy: true, timeout: 8000 }
                  );
                }}
              >
                Use My GPS
              </button>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Create Area</button>
          </form>
        </Modal>
      )}

      {showVehicleModal && (
        <Modal title="Add Fleet Vehicle" onClose={() => setShowVehicleModal(false)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const reg = newVeh.reg.trim().toUpperCase();
              try {
                const res = await adminApi.createVehicle({
                  reg,
                  type: newVeh.type.trim(),
                  status: newVeh.status,
                  fuel: Number(newVeh.fuel) || 100
                });
                setState((p) => ({ ...p, vehicles: [...p.vehicles, res.data] }));
                setNewVeh({ reg: "", type: "Auto Tipper (1.5T)", status: "standby", fuel: 100 });
                setShowVehicleModal(false);
                addToast("Vehicle added.", "success");
              } catch (err) {
                addToast(err.message || "Could not add vehicle.", "danger");
              }
            }}
          >
            <div className="field"><label>Registration Number</label><input className="input" placeholder="e.g. KA-01-G-4205" value={newVeh.reg} onChange={(e) => setNewVeh((v) => ({ ...v, reg: e.target.value }))} required /></div>
            <div className="field"><label>Type</label><input className="input" placeholder="e.g. Compactor (3.5T)" value={newVeh.type} onChange={(e) => setNewVeh((v) => ({ ...v, type: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field"><label>Status</label><select className="select" value={newVeh.status} onChange={(e) => setNewVeh((v) => ({ ...v, status: e.target.value }))}><option value="standby">standby</option><option value="active">active</option><option value="maintenance">maintenance</option></select></div>
              <div className="field"><label>Fuel %</label><input type="number" min={0} max={100} className="input tabular" value={newVeh.fuel} onChange={(e) => setNewVeh((v) => ({ ...v, fuel: e.target.value }))} required /></div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Add Vehicle</button>
          </form>
        </Modal>
      )}

      {showNoticeModal && (
        <Modal title="Publish Resident Notice" onClose={() => setShowNoticeModal(false)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (backendConnected && getToken("admin")) {
                try {
                  const res = await adminApi.createNotice({
                    type: newNotice.type,
                    ward: newNotice.ward,
                    title: newNotice.title.trim(),
                    message: newNotice.message.trim()
                  });
                  const created = res.data;
                  setState((p) => ({
                    ...p,
                    notices: [created, ...p.notices.filter((n) => n.id !== created.id)]
                  }));
                  setNewNotice({ type: "delay", ward: "All Wards", title: "", message: "" });
                  setShowNoticeModal(false);
                  addToast("Notice published & logged.", "success");
                } catch (err) {
                  addToast(err.message || "Could not publish notice.", "danger");
                }
                return;
              }
              const id = `n-${Date.now()}`;
              setState((p) => ({
                ...p,
                notices: [{ id, ...newNotice, title: newNotice.title.trim(), message: newNotice.message.trim(), active: true, createdAt: Date.now() }, ...p.notices],
                auditLog: appendAudit(p, {
                  category: "Notice",
                  target: `${id} · ${newNotice.ward}`,
                  detail: `Published ${newNotice.type}: "${newNotice.title.trim()}"`
                })
              }));
              setNewNotice({ type: "delay", ward: "All Wards", title: "", message: "" });
              setShowNoticeModal(false);
              addToast("Notice published & logged.", "success");
            }}
          >
            <div className="grid-2">
              <div className="field"><label>Type</label><select className="select" value={newNotice.type} onChange={(e) => setNewNotice((n) => ({ ...n, type: e.target.value }))}><option value="delay">Delay Advisory</option><option value="holiday">Holiday / Reschedule</option><option value="alert">Service Alert</option></select></div>
              <div className="field"><label>Ward</label><select className="select" value={newNotice.ward} onChange={(e) => setNewNotice((n) => ({ ...n, ward: e.target.value }))}>{wardOptions.map((w) => <option key={w}>{w}</option>)}</select></div>
            </div>
            <div className="between" style={{ gap: 8 }}>
              <span className="help">Need wording help? Let AI draft a resident-friendly notice.</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={aiBusy || !backendConnected}
                onClick={async () => {
                  setAiBusy(true);
                  try {
                    const res = await aiApi.draftNotice({
                      type: newNotice.type,
                      ward: newNotice.ward,
                      topic: newNotice.title || newNotice.message
                    });
                    if (res.data?.title || res.data?.message) {
                      setNewNotice((n) => ({
                        ...n,
                        title: res.data.title || n.title,
                        message: res.data.message || n.message
                      }));
                      addToast(`AI drafted notice (${res.data.engine === "gemini" ? "Gemini" : "built-in"}).`, "success");
                    }
                  } catch (err) {
                    addToast(err.message || "Could not draft notice.", "warning");
                  } finally {
                    setAiBusy(false);
                  }
                }}
              >
                {aiBusy ? "Drafting…" : "✨ AI Draft Notice"}
              </button>
            </div>
            <div className="field"><label>Headline</label><input className="input" value={newNotice.title} onChange={(e) => setNewNotice((n) => ({ ...n, title: e.target.value }))} required /></div>
            <div className="field"><label>Message</label><textarea className="textarea" value={newNotice.message} onChange={(e) => setNewNotice((n) => ({ ...n, message: e.target.value }))} required /></div>
            <button type="submit" className="btn btn-primary btn-lg">Publish Notice</button>
          </form>
        </Modal>
      )}

      {showProfileModal && (
        <Modal title="Admin Profile & Change Password" onClose={() => setShowProfileModal(false)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (profileForm.newPassword && !profileForm.currentPassword) {
                addToast("Enter your current password to set a new password.", "warning");
                return;
              }
              try {
                const payload = {
                  name: profileForm.name.trim(),
                  email: profileForm.email.trim(),
                  ...(profileForm.phone.trim() ? { phone: profileForm.phone.trim() } : {}),
                  ...(profileForm.newPassword
                    ? { currentPassword: profileForm.currentPassword, newPassword: profileForm.newPassword }
                    : {})
                };
                const res = await authApi.updateAdminProfile(payload);
                if (res.data) {
                  setState((p) => ({
                    ...p,
                    session: {
                      ...p.session,
                      adminName: res.data.name,
                      adminEmail: res.data.email
                    }
                  }));
                }
                setShowProfileModal(false);
                setProfileForm((f) => ({ ...f, currentPassword: "", newPassword: "" }));
                addToast("Admin profile updated successfully!", "success");
              } catch (err) {
                addToast(err.message || "Could not update profile.", "danger");
              }
            }}
          >
            <div className="field">
              <label>Full Name</label>
              <input className="input" value={profileForm.name} onChange={(e) => setProfileForm((f) => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Email</label>
                <input type="email" className="input" value={profileForm.email} onChange={(e) => setProfileForm((f) => ({ ...f, email: e.target.value }))} required />
              </div>
              <div className="field">
                <label>Mobile Number (optional)</label>
                <input type="tel" maxLength={10} className="input tabular" placeholder="10-digit phone" value={profileForm.phone} onChange={(e) => setProfileForm((f) => ({ ...f, phone: e.target.value }))} />
              </div>
            </div>
            <div className="divider" style={{ margin: "4px 0" }} />
            <div className="help">Leave password fields blank to keep your current password.</div>
            <div className="grid-2">
              <div className="field">
                <label>Current Password</label>
                <input type="password" className="input" value={profileForm.currentPassword} onChange={(e) => setProfileForm((f) => ({ ...f, currentPassword: e.target.value }))} />
              </div>
              <div className="field">
                <label>New Password (6+ chars)</label>
                <input type="password" minLength={6} className="input" value={profileForm.newPassword} onChange={(e) => setProfileForm((f) => ({ ...f, newPassword: e.target.value }))} />
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Changes</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
