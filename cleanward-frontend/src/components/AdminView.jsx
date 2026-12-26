import React, { useState } from "react";
import {
  AlertIcon, ChartIcon, ClipboardIcon, DownloadIcon, EditIcon, LockIcon, LogoutIcon,
  MegaphoneIcon, PlusIcon, SettingsIcon, ShieldIcon, SwapIcon, ThumbDownIcon,
  TrashIcon, TruckIcon, WifiOffIcon
} from "./Icons.jsx";
import Modal from "./Modal.jsx";
import WardMap from "./WardMap.jsx";
import {
  ADMIN_ACCOUNTS, appendAudit, defaultWeek, fmtAgo, fmtClock, fmtClockSec,
  getAdminRoleLabel, getComplaintSla, getRouteStops, isTripStale,
  sortComplaintsBySla, todayISO
} from "../data/seedData.js";
import { adminApi, authApi, clearToken, getToken, setToken } from "../lib/api.js";

export default function AdminView({
  state,
  setState,
  nowMs,
  onRefresh,
  backendConnected,
  onRefreshAdmin,
  addToast
}) {
  const [email, setEmail] = useState(ADMIN_ACCOUNTS[0].email);
  const [password, setPassword] = useState(ADMIN_ACCOUNTS[0].password);
  const [complaintFilter, setComplaintFilter] = useState("All");
  const [auditFilter, setAuditFilter] = useState("All");
  const [managingComplaint, setManagingComplaint] = useState(null);
  const [editingArea, setEditingArea] = useState(null);
  const [backupRouteId, setBackupRouteId] = useState(null);
  const [backupVehicleId, setBackupVehicleId] = useState("");
  const [backupReason, setBackupReason] = useState("Vehicle breakdown — backup dispatched");
  const [showAreaModal, setShowAreaModal] = useState(false);
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const [showNoticeModal, setShowNoticeModal] = useState(false);

  const [newArea, setNewArea] = useState({
    ward: "Ward 14",
    name: "",
    street: "",
    routeId: "r1",
    scheduledTime: "09:00",
    geofenceRadius: 100
  });
  const [newVeh, setNewVeh] = useState({ reg: "", type: "Auto Tipper (1.5T)", status: "standby" });
  const [newNotice, setNewNotice] = useState({ type: "delay", ward: "All Wards", title: "", message: "" });

  const signInAccount = async (acct, passwordOverride = null) => {
    if (backendConnected) {
      try {
        const pw = passwordOverride ?? acct.password ?? "cleanward2026";
        const res = await authApi.adminLogin(acct.email, pw);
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
        addToast(err.message || "Invalid email or password. Demo password is cleanward2026.", "danger");
      }
      return;
    }
    setState((p) => ({
      ...p,
      session: {
        ...p.session,
        adminEmail: acct.email,
        adminName: acct.name,
        adminRole: acct.role,
        adminWard: acct.wardScope
      },
      auditLog: appendAudit(p, {
        actor: acct.email,
        role: acct.role,
        category: "Auth",
        target: acct.wardScope,
        detail: `Signed in as ${acct.name} (${getAdminRoleLabel(acct.role)})`
      })
    }));
    addToast(`Signed in as ${acct.name} (${getAdminRoleLabel(acct.role)}).`, "success");
  };

  if (!state.session.adminEmail || (backendConnected && !getToken("admin"))) {
    const handleAdminLogin = (e) => {
      e.preventDefault();
      const matched = ADMIN_ACCOUNTS.find(
        (a) => a.email.toLowerCase() === email.trim().toLowerCase()
      );
      if (!backendConnected && matched && password !== matched.password) {
        addToast("Invalid password. Demo password is cleanward2026.", "danger");
        return;
      }
      signInAccount(
        matched || {
          email: email.trim(),
          name: "Ward Admin",
          role: "ward_admin",
          wardScope: "Ward 14"
        },
        password
      );
    };

    return (
      <div className="auth-card">
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="brand-mark"><ShieldIcon /></div>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Admin Command Login</h2>
            <div className="help">Separate Ward Admin & Senior Officer roles</div>
          </div>
        </div>
        <form className="stack-sm" onSubmit={handleAdminLogin}>
          <div className="field">
            <label>Official Email</label>
            <input type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary btn-lg btn-block">Enter Admin Dashboard</button>
        </form>
        <div className="divider" />
        <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-muted)", marginBottom: 8, textTransform: "uppercase", letterSpacing: ".04em" }}>
          Quick Demo Sign-In (Role Permissions)
        </div>
        <div className="stack-sm">
          {ADMIN_ACCOUNTS.map((acct) => (
            <button
              key={acct.email}
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ justifyContent: "space-between" }}
              onClick={() => signInAccount(acct)}
            >
              <span><strong>{acct.name}</strong> · {acct.email}</span>
              <span className={`badge ${acct.role === "senior_officer" ? "blue" : "green"}`} style={{ fontSize: 10.5 }}>
                {getAdminRoleLabel(acct.role)}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const isSenior = state.session.adminRole === "senior_officer";
  const roleLabel = getAdminRoleLabel(state.session.adminRole);
  const wardOptions = ["All Wards", ...Array.from(new Set(state.areas.map((a) => a.ward)))];

  const overdueComplaints = state.complaints.filter((c) => getComplaintSla(c, nowMs).overdue);
  const openComplaints = state.complaints.filter((c) => c.status === "Open").length;
  const openAlerts = state.vehicleIssues.filter((v) => v.status === "Open").length;
  const mismatches = (state.pickupConfirmations || []).filter((pc) => pc.mismatch);

  const navItems = [
    { id: "monitor", label: "Live Monitor", icon: <TruckIcon /> },
    { id: "complaints", label: "Complaints & SLA", icon: <AlertIcon />, count: overdueComplaints.length || openComplaints },
    { id: "routes", label: "Routes & Backup", icon: <SwapIcon />, count: openAlerts },
    { id: "setup", label: "Areas & Geofence", icon: <SettingsIcon /> },
    { id: "notices", label: "Notices", icon: <MegaphoneIcon /> },
    { id: "analytics", label: "Analytics", icon: <ChartIcon />, phase: "P2" },
    { id: "audit", label: "Audit Log", icon: <ClipboardIcon />, phase: "P2" },
    { id: "ops", label: "Pilot & Ops", icon: <ShieldIcon /> }
  ];

  const openBackup = (routeId) => {
    const r = state.routes.find((x) => x.id === routeId);
    const firstCand = state.vehicles.find((v) => v.id !== r?.vehicleId);
    setBackupRouteId(routeId);
    setBackupVehicleId(firstCand?.id || "");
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
        state.areas.find((a) => a.id === c.areaId)?.name || "",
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
            const alt = ADMIN_ACCOUNTS.find((a) => a.role !== state.session.adminRole) || ADMIN_ACCOUNTS[0];
            signInAccount(alt);
          }}
        >
          <span className="admin-nav-left"><SwapIcon /><span>Switch Role</span></span>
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
            <div className="grid-4">
              <div className="kpi"><div className="kpi-label">Active Trips</div><div className="kpi-val tabular">{activeTrips} / {state.routes.length}</div><div className="kpi-foot"><span className="badge green">Live 30s polling</span></div></div>
              <div className="kpi"><div className="kpi-label">Stops Cleared</div><div className="kpi-val tabular">{completedStops} / {state.areas.length}</div><div className="kpi-foot">{Math.round((completedStops / Math.max(1, state.areas.length)) * 100)}% complete</div></div>
              <div className="kpi"><div className="kpi-label">Open / Overdue SLA</div><div className="kpi-val tabular" style={{ color: overdueComplaints.length > 0 ? "var(--danger)" : activeComplaints > 0 ? "var(--amber)" : "var(--live)" }}>{activeComplaints} <span style={{ fontSize: 15, fontWeight: 700 }}>({overdueComplaints.length} overdue)</span></div><div className="kpi-foot">Target: 85% closed in 48h</div></div>
              <div className="kpi"><div className="kpi-label">Delayed / Stale Alerts</div><div className="kpi-val tabular" style={{ color: delayedStops + staleRoutes.length > 0 ? "var(--danger)" : "var(--live)" }}>{delayedStops + staleRoutes.length}</div><div className="kpi-foot">{staleRoutes.length} stale · {delayedStops} delayed</div></div>
            </div>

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
                <div className="card-header"><div><h3 className="card-title">Live Trip Status</h3><p className="card-sub">Monitor late routes & reassign backups</p></div></div>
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
                        <div className="progress-row" style={{ marginTop: 8 }}>
                          <div className="between help"><span>Progress</span><span className="tabular">{done}/{stops.length} stops</span></div>
                          <div className="progress-track"><div className={`progress-fill ${stale ? "amber" : ""}`} style={{ width: `${Math.round((done / Math.max(1, stops.length)) * 100)}%` }} /></div>
                        </div>
                        <div className="row-wrap" style={{ marginTop: 10 }}>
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
                  <h3 className="card-title">Complaints & SLA Timers <span className="phase-tag">P2</span></h3>
                  <p className="card-sub">Overdue 48h items are automatically sorted first. {!isSenior && "Senior Officer role can escalate overdue tickets."}</p>
                </div>
                <div className="row-wrap">
                  {["All", "Overdue", "Open", "Assigned", "Resolved", "Rejected"].map((f) => (
                    <button key={f} className={`chip-toggle ${complaintFilter === f ? "on" : ""}`} onClick={() => setComplaintFilter(f)}>{f}</button>
                  ))}
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ID / Area</th><th>Issue</th><th>SLA Timer</th><th>Status</th><th>Assigned / Note</th><th>Action</th></tr></thead>
                  <tbody>
                    {filteredComplaints.map((c) => {
                      const sla = getComplaintSla(c, nowMs);
                      return (
                        <tr key={c.id} className={sla.overdue ? "sla-overdue-row" : ""}>
                          <td>
                            <strong className="tabular">{c.id}</strong>
                            <div className="help">{state.areas.find((a) => a.id === c.areaId)?.name || ""}</div>
                            {c.escalated && <span className="badge red" style={{ fontSize: 10, padding: "1px 6px", marginTop: 4 }}>Escalated</span>}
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
              <div className="card-header"><h3 className="card-title">Overflow & Dumping Reports <span className="phase-tag">Phase 2</span></h3></div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ID</th><th>Category / Area</th><th>Severity</th><th>GPS</th><th>Status</th><th>Update</th></tr></thead>
                  <tbody>
                    {state.overflowReports.map((r) => (
                      <tr key={r.id}>
                        <td className="tabular"><strong>{r.id}</strong></td>
                        <td><strong>{r.category}</strong><div className="help">{state.areas.find((a) => a.id === r.areaId)?.name || ""} · {r.description}</div></td>
                        <td><span className={`badge ${r.severity === "High" ? "red" : "amber"}`}>{r.severity}</span></td>
                        <td className="help tabular">{r.lat.toFixed(4)}, {r.lng.toFixed(4)}</td>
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
                                  addToast(`${r.id} marked ${status}.`, "success");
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
          </>
        )}

        {state.adminTab === "routes" && (
          <>
            <div className="card">
              <div className="card-header"><div><h3 className="card-title">Backup Vehicle Assignment (Phase 1)</h3><p className="card-sub">Move a route to a standby vehicle after a breakdown. Every swap is logged.</p></div></div>
              <div className="grid-2">
                {state.routes.map((r) => {
                  const v = state.vehicles.find((x) => x.id === r.vehicleId);
                  const d = state.drivers.find((x) => x.id === r.driverId);
                  return (
                    <div key={r.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                      <div className="between"><strong>{r.name}</strong><span className={`badge ${v?.status === "breakdown" ? "red" : "green"}`}>{v?.status || ""}</span></div>
                      <div className="help" style={{ margin: "6px 0 10px" }}>Vehicle: <strong>{v?.reg || "—"}</strong> ({v?.type || ""}) · Fuel {v?.fuel ?? 0}%<br />Driver: <strong>{d?.name || "—"}</strong></div>
                      <button className="btn btn-primary btn-sm" onClick={() => openBackup(r.id)}><SwapIcon /> Move to Backup Vehicle</button>
                    </div>
                  );
                })}
              </div>
              {state.backupLogs.length > 0 && (
                <>
                  <div className="divider" />
                  <div className="stack-sm">{state.backupLogs.slice(0, 4).map((l, idx) => <div key={idx} className="help tabular">• {fmtClock(l.at)} — {l.text}</div>)}</div>
                </>
              )}
            </div>

            <div className="card">
              <div className="card-header"><h3 className="card-title">Vehicle Health Alerts <span className="phase-tag">Phase 2</span></h3></div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Report</th><th>Vehicle</th><th>Severity</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {state.vehicleIssues.map((vi) => (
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

        {state.adminTab === "setup" && (
          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Areas, Schedules & Geofence Zones</h3>
                  <p className="card-sub">Configurable geofence radius per street (PRD v2 Phase 1)</p>
                </div>
                <button className="btn btn-primary btn-sm" onClick={() => setShowAreaModal(true)}><PlusIcon /> Add Area</button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Ward / Locality</th><th>Sched</th><th>Geofence</th><th>Edit</th></tr></thead>
                  <tbody>
                    {state.areas.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <strong>{a.name}</strong>
                          <div className="help">{a.ward} · {a.street}</div>
                        </td>
                        <td className="tabular"><strong>{a.scheduledTime}</strong></td>
                        <td><span className="badge blue tabular">{a.geofenceRadius || 100}m</span></td>
                        <td>
                          <button className="btn btn-secondary btn-sm" onClick={() => setEditingArea({ ...a })}>
                            <EditIcon />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="stack">
              <div className="card">
                <div className="card-header"><h3 className="card-title">Fleet Vehicles</h3><button className="btn btn-secondary btn-sm" onClick={() => setShowVehicleModal(true)}><PlusIcon /> Add</button></div>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Reg</th><th>Type</th><th>Status</th><th>Fuel</th></tr></thead>
                    <tbody>
                      {state.vehicles.map((v) => (
                        <tr key={v.id}>
                          <td className="tabular"><strong>{v.reg}</strong></td>
                          <td className="help">{v.type}</td>
                          <td><span className={`badge ${v.status === "active" ? "green" : v.status === "breakdown" ? "red" : "blue"}`}>{v.status}</span></td>
                          <td className="tabular">{v.fuel}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="card">
                <h3 className="card-title" style={{ marginBottom: 10 }}>Drivers</h3>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Driver</th><th>Code</th><th>On-Time</th></tr></thead>
                    <tbody>
                      {state.drivers.map((d) => (
                        <tr key={d.id}>
                          <td><strong>{d.name}</strong></td>
                          <td className="tabular">{d.code}</td>
                          <td><span className={`badge ${d.onTimePct >= 90 ? "green" : "amber"}`}>{d.onTimePct}%</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {state.adminTab === "notices" && (
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Holiday & Delay Notices (Phase 1)</h3>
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
            <div className="between" style={{ flexWrap: "wrap" }}>
              <div><h2 style={{ margin: 0, fontSize: 20 }}>Analytics Dashboard <span className="phase-tag">Phase 2</span></h2><div className="help">Benchmarked against PRD v2 pilot success targets</div></div>
              <button className="btn btn-secondary btn-sm" onClick={exportCsv}><DownloadIcon /> Export Ward CSV</button>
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
                  {[{ area: "Tilak Nagar Market", ward: "Ward 14", count: 4 }, { area: "Bugle Rock Enclave", ward: "Ward 15", count: 3 }, { area: "Byrasandra Tank Rd", ward: "Ward 14", count: 2 }, { area: "Jayanagar East Block 3", ward: "Ward 14", count: 1 }].map((m) => (
                    <div key={m.area} className="progress-row">
                      <div className="between"><span style={{ fontSize: 13.5, fontWeight: 600 }}>{m.area} <span className="help">({m.ward})</span></span><span className={`badge ${m.count >= 3 ? "red" : "amber"} tabular`}>{m.count} missed</span></div>
                      <div className="progress-track"><div className={`progress-fill ${m.count >= 3 ? "red" : "amber"}`} style={{ width: `${Math.min(100, m.count * 24)}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Driver vs. Resident Pickup Verification <span className="phase-tag">P2</span></h3>
                  <p className="card-sub">
                    One-tap resident checks ({yesConfirmations}/{totalConfirmations} confirmed collected · {mismatches.length} mismatch{mismatches.length !== 1 ? "es" : ""})
                  </p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Check ID</th><th>Area</th><th>Driver Status</th><th>Resident Answer</th><th>Result</th></tr></thead>
                  <tbody>
                    {(state.pickupConfirmations || []).map((pc) => (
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
                    {state.drivers.map((d) => (
                      <tr key={d.id}>
                        <td><strong>{d.name}</strong><div className="help">{d.code}</div></td>
                        <td><span className={`badge ${d.onTimePct >= 90 ? "green" : "amber"} tabular`}>{d.onTimePct}%</span></td>
                        <td className="tabular">{d.avgStopMin} min</td>
                        <td className="tabular">{d.tripsThisWeek}</td>
                        <td className="tabular" style={{ color: "#d97706", fontWeight: 700 }}>★ {d.rating}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {state.adminTab === "audit" && (
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Audit Log & Role Trail <span className="phase-tag">P2</span></h3>
                <p className="card-sub">Records who changed schedules, routes, complaints, notices & geofence events.</p>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={exportAuditCsv}><DownloadIcon /> Export Audit CSV</button>
            </div>
            <div className="row-wrap" style={{ marginBottom: 12 }}>
              {["All", "Schedule", "Route", "Complaint", "Notice", "Vehicle", "Auth"].map((cat) => (
                <button key={cat} className={`chip-toggle ${auditFilter === cat ? "on" : ""}`} onClick={() => setAuditFilter(cat)}>
                  {cat}
                </button>
              ))}
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Actor / Role</th><th>Category</th><th>Target</th><th>Detail</th></tr></thead>
                <tbody>
                  {filteredAudit.map((entry) => (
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

        {state.adminTab === "ops" && (
          <div className="stack">
            <div className="grid-2">
              <div className="card">
                <h3 className="card-title">Data & Operations Defaults (PRD v2)</h3>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table>
                    <tbody>
                      <tr><th>Owner</th><td>Rajesh MR / Municipal sanitation dept (1 Ward Admin/ward + Senior Officer)</td></tr>
                      <tr><th>Driver Devices</th><td>Android smartphone with mobile data</td></tr>
                      <tr><th>Location History</th><td>Kept 90 days, then deleted</td></tr>
                      <tr><th>Complaint Photos</th><td>Deleted 6 months after complaint closes</td></tr>
                      <tr><th>False Reports</th><td>Ward admin reviews & rejects with reason</td></tr>
                      <tr><th>QR / Address Consent</th><td>Requires explicit resident consent & same retention rules</td></tr>
                      <tr><th>Public Scorecard</th><td>Launch only after pilot data is validated</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="card">
                <h3 className="card-title">Open Pilot Questions</h3>
                <div className="stack-sm" style={{ marginTop: 12 }}>
                  {["Which ward will run the pilot?", "Has the municipality agreed to run the system?", "Do all drivers have smartphones, and who pays for mobile data?", "Are the data retention periods acceptable under local rules?"].map((q) => (
                    <label key={q} className="row" style={{ padding: "9px 11px", border: "1px solid var(--border)", borderRadius: 10, cursor: "pointer" }}>
                      <input type="checkbox" style={{ width: 16, height: 16, accentColor: "var(--primary)" }} />
                      <span style={{ fontSize: 13.5 }}>{q}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="card compact" style={{ background: "var(--surface-muted)" }}>
              <div className="between" style={{ marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>COMING LATER (ADMIN ROADMAP)</span>
                <span className="phase-tag later">Later</span>
              </div>
              <div className="roadmap-strip">
                {[
                  "Festival & Weather Bulk Reschedule",
                  "AI Garbage Detection (YOLO)",
                  "Hotspot Heatmap",
                  "Route Optimisation",
                  "Auto Complaint Escalation",
                  "Public Ward Scorecard",
                  "Monthly Ward-wise Report Export"
                ].map((x) => (
                  <span key={x} className="badge gray">{x}</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {managingComplaint && (
        <Modal title={`Manage ${managingComplaint.id}`} onClose={() => setManagingComplaint(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (backendConnected && getToken("admin")) {
                try {
                  const res = await adminApi.updateComplaint(managingComplaint.id, {
                    status: managingComplaint.status,
                    assignedTo: managingComplaint.assignedTo,
                    adminNote: managingComplaint.adminNote,
                    rejectReason: managingComplaint.status === "Rejected" ? managingComplaint.rejectReason : ""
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
                    ? { ...c, ...managingComplaint, rejectReason: managingComplaint.status === "Rejected" ? managingComplaint.rejectReason : "", updatedAt: Date.now() }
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
            <div className="field">
              <label>Status</label>
              <select className="select" value={managingComplaint.status} onChange={(e) => setManagingComplaint((m) => ({ ...m, status: e.target.value }))}>
                {["Open", "Assigned", "Resolved", "Rejected"].map((st) => <option key={st}>{st}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Assign Driver / Vehicle</label>
              <select className="select" value={managingComplaint.assignedTo} onChange={(e) => setManagingComplaint((m) => ({ ...m, assignedTo: e.target.value }))}>
                <option value="">— Unassigned —</option>
                {state.drivers.map((d) => {
                  const lbl = `${d.name} (${state.vehicles.find((v) => v.id === d.vehicleId)?.reg || "Standby"})`;
                  return <option key={d.id} value={lbl}>{lbl}</option>;
                })}
              </select>
            </div>
            <div className="field"><label>Resolution Note</label><textarea className="textarea" value={managingComplaint.adminNote} onChange={(e) => setManagingComplaint((m) => ({ ...m, adminNote: e.target.value }))} /></div>
            <div className="field"><label>Rejection Reason (if Rejected)</label><input className="input" value={managingComplaint.rejectReason} onChange={(e) => setManagingComplaint((m) => ({ ...m, rejectReason: e.target.value }))} /></div>
            <button type="submit" className="btn btn-primary btn-lg">Save Update</button>
          </form>
        </Modal>
      )}

      {editingArea && (
        <Modal title={`Edit Schedule & Geofence · ${editingArea.name}`} onClose={() => setEditingArea(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const radius = Math.max(40, Math.min(300, Number(editingArea.geofenceRadius) || 100));
              if (backendConnected && getToken("admin")) {
                try {
                  const res = await adminApi.updateArea(editingArea.id, {
                    scheduledTime: editingArea.scheduledTime.trim(),
                    geofenceRadius: radius
                  });
                  setState((p) => ({
                    ...p,
                    areas: p.areas.map((a) => (a.id === editingArea.id ? res.data : a)),
                    weeklySchedule: {
                      ...p.weeklySchedule,
                      [editingArea.id]: (p.weeklySchedule[editingArea.id] || defaultWeek(editingArea.scheduledTime)).map((d) =>
                        d.time === "—" ? d : { ...d, time: editingArea.scheduledTime.trim() }
                      )
                    }
                  }));
                  setEditingArea(null);
                  addToast("Schedule & geofence radius updated (logged).", "success");
                } catch (err) {
                  addToast(err.message || "Could not update area.", "danger");
                }
                return;
              }
              setState((p) => ({
                ...p,
                areas: p.areas.map((a) =>
                  a.id === editingArea.id
                    ? { ...a, scheduledTime: editingArea.scheduledTime.trim(), geofenceRadius: radius }
                    : a
                ),
                weeklySchedule: {
                  ...p.weeklySchedule,
                  [editingArea.id]: (p.weeklySchedule[editingArea.id] || defaultWeek(editingArea.scheduledTime)).map((d) =>
                    d.time === "—" ? d : { ...d, time: editingArea.scheduledTime.trim() }
                  )
                },
                auditLog: appendAudit(p, {
                  category: "Schedule",
                  target: `${editingArea.ward} · ${editingArea.name}`,
                  detail: `Updated time to ${editingArea.scheduledTime.trim()} and geofence radius to ${radius}m`
                })
              }));
              setEditingArea(null);
              addToast("Schedule & geofence radius updated (logged).", "success");
            }}
          >
            <div className="field">
              <label>Scheduled Morning Time (24h)</label>
              <input className="input tabular" value={editingArea.scheduledTime} onChange={(e) => setEditingArea((a) => ({ ...a, scheduledTime: e.target.value }))} required />
            </div>
            <div className="field">
              <label>Geofence Auto-Complete Radius (meters)</label>
              <input type="number" min={40} max={300} className="input tabular" value={editingArea.geofenceRadius || 100} onChange={(e) => setEditingArea((a) => ({ ...a, geofenceRadius: e.target.value }))} required />
              <div className="help">Driver app triggers auto-completion when truck enters this radius (40m–300m).</div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Changes</button>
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

      {showAreaModal && (
        <Modal title="Add Collection Area" onClose={() => setShowAreaModal(false)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              const radius = Math.max(40, Math.min(300, Number(newArea.geofenceRadius) || 100));
              if (backendConnected && getToken("admin")) {
                try {
                  const res = await adminApi.createArea({
                    ward: newArea.ward.trim(),
                    name: newArea.name.trim(),
                    street: newArea.street.trim(),
                    routeId: newArea.routeId,
                    scheduledTime: newArea.scheduledTime.trim(),
                    geofenceRadius: radius
                  });
                  const created = res.data;
                  setState((p) => ({
                    ...p,
                    areas: [...p.areas, created],
                    weeklySchedule: { ...p.weeklySchedule, [created.id]: defaultWeek(created.scheduledTime) }
                  }));
                  if (onRefreshAdmin) onRefreshAdmin();
                  setNewArea({ ward: "Ward 14", name: "", street: "", routeId: "r1", scheduledTime: "09:00", geofenceRadius: 100 });
                  setShowAreaModal(false);
                  addToast("Area added & logged.", "success");
                } catch (err) {
                  addToast(err.message || "Could not create area.", "danger");
                }
                return;
              }
              const id = `a${Date.now()}`;
              setState((p) => ({
                ...p,
                areas: [
                  ...p.areas,
                  {
                    id,
                    ward: newArea.ward.trim(),
                    name: newArea.name.trim(),
                    street: newArea.street.trim(),
                    households: 190,
                    routeId: newArea.routeId,
                    order: getRouteStops(p.areas, newArea.routeId).length + 1,
                    scheduledTime: newArea.scheduledTime.trim(),
                    geofenceRadius: radius,
                    x: 180 + Math.floor(Math.random() * 340),
                    y: 90 + Math.floor(Math.random() * 200),
                    lat: 12.931 + Math.random() * 0.01,
                    lng: 77.575 + Math.random() * 0.015
                  }
                ],
                weeklySchedule: { ...p.weeklySchedule, [id]: defaultWeek(newArea.scheduledTime.trim()) },
                trips: {
                  ...p.trips,
                  [newArea.routeId]: {
                    ...p.trips[newArea.routeId],
                    stopStatuses: { ...p.trips[newArea.routeId].stopStatuses, [id]: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false } }
                  }
                },
                auditLog: appendAudit(p, {
                  category: "Schedule",
                  target: `${newArea.ward.trim()} · ${newArea.name.trim()}`,
                  detail: `Created area (${newArea.scheduledTime.trim()}, ${radius}m geofence)`
                })
              }));
              setNewArea({ ward: "Ward 14", name: "", street: "", routeId: "r1", scheduledTime: "09:00", geofenceRadius: 100 });
              setShowAreaModal(false);
              addToast("Area added & logged.", "success");
            }}
          >
            <div className="grid-2">
              <div className="field"><label>Ward</label><input className="input" value={newArea.ward} onChange={(e) => setNewArea((a) => ({ ...a, ward: e.target.value }))} required /></div>
              <div className="field"><label>Time (24h)</label><input className="input tabular" value={newArea.scheduledTime} onChange={(e) => setNewArea((a) => ({ ...a, scheduledTime: e.target.value }))} required /></div>
            </div>
            <div className="field"><label>Locality Name</label><input className="input" value={newArea.name} onChange={(e) => setNewArea((a) => ({ ...a, name: e.target.value }))} required /></div>
            <div className="field"><label>Street</label><input className="input" value={newArea.street} onChange={(e) => setNewArea((a) => ({ ...a, street: e.target.value }))} required /></div>
            <div className="grid-2">
              <div className="field"><label>Route</label><select className="select" value={newArea.routeId} onChange={(e) => setNewArea((a) => ({ ...a, routeId: e.target.value }))}>{state.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
              <div className="field"><label>Geofence Radius (m)</label><input type="number" min={40} max={300} className="input tabular" value={newArea.geofenceRadius} onChange={(e) => setNewArea((a) => ({ ...a, geofenceRadius: e.target.value }))} required /></div>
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
              if (backendConnected && getToken("admin")) {
                try {
                  const res = await adminApi.createVehicle({
                    reg,
                    type: newVeh.type.trim(),
                    status: newVeh.status,
                    fuel: 90
                  });
                  setState((p) => ({ ...p, vehicles: [...p.vehicles, res.data] }));
                  setNewVeh({ reg: "", type: "Auto Tipper (1.5T)", status: "standby" });
                  setShowVehicleModal(false);
                  addToast("Vehicle added.", "success");
                } catch (err) {
                  addToast(err.message || "Could not add vehicle.", "danger");
                }
                return;
              }
              setState((p) => ({
                ...p,
                vehicles: [...p.vehicles, { id: `v${Date.now()}`, reg, type: newVeh.type.trim(), status: newVeh.status, fuel: 90, assignedRouteId: null, backupFor: null }],
                auditLog: appendAudit(p, {
                  category: "Vehicle",
                  target: reg,
                  detail: `Added fleet vehicle (${newVeh.type.trim()}, ${newVeh.status})`
                })
              }));
              setNewVeh({ reg: "", type: "Auto Tipper (1.5T)", status: "standby" });
              setShowVehicleModal(false);
              addToast("Vehicle added.", "success");
            }}
          >
            <div className="field"><label>Registration Number</label><input className="input" placeholder="KA-01-G-4205" value={newVeh.reg} onChange={(e) => setNewVeh((v) => ({ ...v, reg: e.target.value }))} required /></div>
            <div className="field"><label>Type</label><input className="input" value={newVeh.type} onChange={(e) => setNewVeh((v) => ({ ...v, type: e.target.value }))} required /></div>
            <div className="field"><label>Status</label><select className="select" value={newVeh.status} onChange={(e) => setNewVeh((v) => ({ ...v, status: e.target.value }))}><option value="standby">standby</option><option value="active">active</option></select></div>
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
            <div className="field"><label>Headline</label><input className="input" value={newNotice.title} onChange={(e) => setNewNotice((n) => ({ ...n, title: e.target.value }))} required /></div>
            <div className="field"><label>Message</label><textarea className="textarea" value={newNotice.message} onChange={(e) => setNewNotice((n) => ({ ...n, message: e.target.value }))} required /></div>
            <button type="submit" className="btn btn-primary btn-lg">Publish Notice</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
