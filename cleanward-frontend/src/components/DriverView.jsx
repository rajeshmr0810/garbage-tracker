import React, { useState } from "react";
import {
  CheckIcon, ClockIcon, LogoutIcon, PinIcon, RadarIcon, RefreshIcon, TruckIcon,
  WifiOffIcon, WrenchIcon
} from "./Icons.jsx";
import Modal from "./Modal.jsx";
import WardMap from "./WardMap.jsx";
import { appendAudit, fmtAgo, fmtClock, fmtClockSec, getRouteStops, nextCodeId } from "../data/seedData.js";
import { authApi, clearToken, driverApi, getToken, setToken } from "../lib/api.js";

export default function DriverView({
  state,
  setState,
  nowMs,
  offline,
  enqueueOrRun,
  onToggleOffline,
  onSyncQueue,
  onRefresh,
  backendConnected,
  onRefreshDriverRoute,
  addToast
}) {
  const [loginCode, setLoginCode] = useState("");
  const [loginPin, setLoginPin] = useState("");
  const [authMode, setAuthMode] = useState("login"); // "login" | "forgot" | "verify_otp" | "reset"
  const [resetIdentifier, setResetIdentifier] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [devResetOtp, setDevResetOtp] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [delayTarget, setDelayTarget] = useState(null);
  const [delayReason, setDelayReason] = useState("Traffic congestion");
  const [delayMinutes, setDelayMinutes] = useState(15);
  const [issueForm, setIssueForm] = useState({
    category: "Breakdown",
    severity: "High",
    description: ""
  });

  if (!state.session.driverId || (backendConnected && !getToken("driver"))) {
    const performLogin = async (code, pin) => {
      if (backendConnected) {
        try {
          const res = await authApi.driverLogin(code.trim(), pin.trim());
          setToken("driver", res.data.token);
          const drv = res.data.driver;
          setState((p) => ({
            ...p,
            session: { ...p.session, driverId: drv.id },
            drivers: p.drivers.some((d) => d.id === drv.id)
              ? p.drivers.map((d) => (d.id === drv.id ? { ...d, ...drv } : d))
              : [...p.drivers, drv]
          }));
          if (onRefreshDriverRoute) await onRefreshDriverRoute();
          addToast(`Welcome, ${drv.name}!`, "success");
        } catch (err) {
          addToast(err.message || "Invalid employee code or PIN.", "danger");
        }
        return;
      }
      const found = state.drivers.find(
        (d) => d.code.toUpperCase() === code.trim().toUpperCase() && d.pin === pin.trim()
      );
      if (!found) {
        addToast("Invalid employee code or PIN.", "danger");
        return;
      }
      setState((p) => ({ ...p, session: { ...p.session, driverId: found.id } }));
      addToast(`Welcome, ${found.name}!`, "success");
    };

    const handleLogin = (e) => {
      e.preventDefault();
      performLogin(loginCode, loginPin);
    };

    const handleRequestPinReset = async (e) => {
      e.preventDefault();
      const id = resetIdentifier.trim();
      if (id.length < 3) {
        addToast("Enter your employee code or 10-digit phone number.", "warning");
        return;
      }
      setResetBusy(true);
      try {
        const res = await authApi.driverForgotPin(id);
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
        const res = await authApi.driverVerifyResetOtp(resetIdentifier.trim(), resetCode.trim());
        setResetToken(res.data?.resetToken || "");
        addToast("OTP verified! Now set your new PIN.", "success");
        setAuthMode("reset");
      } catch (err) {
        addToast(err.message || "Invalid or expired OTP.", "danger");
      } finally {
        setResetBusy(false);
      }
    };

    const handleConfirmPinReset = async (e) => {
      e.preventDefault();
      if (!resetToken) {
        addToast("Please verify your OTP first.", "warning");
        setAuthMode("verify_otp");
        return;
      }
      if (newPin.trim().length < 4 || newPin.trim().length > 8) {
        addToast("New PIN must be 4 to 8 characters.", "warning");
        return;
      }
      if (newPin !== confirmNewPin) {
        addToast("PINs do not match.", "warning");
        return;
      }
      setResetBusy(true);
      try {
        const res = await authApi.driverResetPin({
          resetToken,
          newPin: newPin.trim()
        });
        addToast(res.message || "PIN updated! Sign in now.", "success");
        setResetCode("");
        setResetToken("");
        setNewPin("");
        setConfirmNewPin("");
        setLoginPin("");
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
          <div className="brand-mark"><TruckIcon size={20} /></div>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>
              {authMode === "login"
                ? "Driver Portal Sign In"
                : authMode === "forgot"
                ? "Forgot Driver PIN"
                : authMode === "verify_otp"
                ? "Verify OTP"
                : "Set New PIN"}
            </h2>
            <div className="help">
              {authMode === "login"
                ? "Protected login for assigned municipal drivers"
                : authMode === "forgot"
                ? "Step 1 of 3 · Enter your employee code or registered phone number"
                : authMode === "verify_otp"
                ? "Step 2 of 3 · Enter the 6-digit OTP to verify your identity"
                : "Step 3 of 3 · OTP verified — choose your new PIN"}
            </div>
          </div>
        </div>

        {authMode === "login" && (
          <form className="stack-sm" onSubmit={handleLogin}>
            <div className="field">
              <label>Employee Code</label>
              <input className="input" placeholder="e.g. DRV-201" value={loginCode} onChange={(e) => setLoginCode(e.target.value)} required />
            </div>
            <div className="field">
              <label>4-digit PIN</label>
              <input type="password" className="input tabular" placeholder="Enter your PIN" value={loginPin} onChange={(e) => setLoginPin(e.target.value)} required />
            </div>
            <div style={{ textAlign: "right", marginTop: -4 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setResetIdentifier(loginCode);
                  setAuthMode("forgot");
                }}
              >
                Forgot PIN?
              </button>
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block">Sign In to Route</button>
          </form>
        )}

        {authMode === "forgot" && (
          <form className="stack-sm" onSubmit={handleRequestPinReset}>
            <div className="field">
              <label>Employee Code or Phone Number</label>
              <input
                type="text"
                className="input"
                placeholder="DRV-201 or 9876543210"
                value={resetIdentifier}
                onChange={(e) => setResetIdentifier(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={resetBusy}>
              {resetBusy ? "Sending OTP…" : "Send OTP"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm btn-block" onClick={() => setAuthMode("login")}>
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
                    No SMS provider is configured yet, so OTP is displayed here in dev mode.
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
                <p>If <strong>{resetIdentifier}</strong> matches an active driver account, a 6-digit OTP was generated.</p>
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
          <form className="stack-sm" onSubmit={handleConfirmPinReset}>
            <div className="notice success" style={{ padding: "8px 12px" }}>
              <p><strong>OTP Verified!</strong> Enter your new PIN below.</p>
            </div>
            <div className="field">
              <label>New PIN (4–8 chars)</label>
              <input
                type="password"
                minLength={4}
                maxLength={8}
                className="input tabular"
                placeholder="Enter new PIN"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Confirm New PIN</label>
              <input
                type="password"
                minLength={4}
                maxLength={8}
                className="input tabular"
                placeholder="Re-enter new PIN"
                value={confirmNewPin}
                onChange={(e) => setConfirmNewPin(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={resetBusy}>
              {resetBusy ? "Updating…" : "Save New PIN"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm btn-block" onClick={() => setAuthMode("login")}>
              Cancel
            </button>
          </form>
        )}

        <p className="help" style={{ marginTop: 14, textAlign: "center" }}>
          Driver accounts are created and assigned in the Admin portal. Privacy: Location is shared only during an active trip.
        </p>
      </div>
    );
  }

  const driver = state.drivers.find((d) => d.id === state.session.driverId) || state.drivers[0];
  const route = driver ? (state.routes.find((r) => r.driverId === driver.id) || state.routes.find((r) => r.id === driver.routeId) || null) : null;

  if (!driver || !route) {
    return (
      <div className="card" style={{ maxWidth: 560, margin: "28px auto", textAlign: "center", padding: 28 }}>
        <div className="empty">
          <TruckIcon size={28} />
          <h4>No route assigned yet</h4>
          <p>Ask your Ward Admin to assign a route and vehicle to your driver account ({driver?.code || "driver"}).</p>
        </div>
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => {
            clearToken("driver");
            setState((p) => ({ ...p, session: { ...p.session, driverId: null } }));
          }}
        >
          <LogoutIcon /> Sign Out
        </button>
      </div>
    );
  }

  const vehicle = state.vehicles.find((v) => v.id === route.vehicleId) || state.vehicles.find((v) => v.id === driver.vehicleId) || null;
  const trip = state.trips[route.id] || { active: false, stopStatuses: {}, progress: 0, delayMinutes: 0, locationSharing: false };
  const stops = getRouteStops(state.areas, route.id);
  const doneCount = stops.filter((s) => trip?.stopStatuses?.[s.id]?.status === "completed").length;
  const delayedCount = stops.filter((s) => trip?.stopStatuses?.[s.id]?.status === "delayed").length;
  const pendingConfirmCount = stops.filter((s) => trip?.stopStatuses?.[s.id]?.needsConfirmation).length;

  const tabs = [
    { id: "route", label: "Route & Trip", icon: <TruckIcon /> },
    { id: "offline", label: "Sync Queue", icon: <WifiOffIcon />, count: state.offlineQueue.length },
    { id: "health", label: "Vehicle Health", icon: <WrenchIcon /> }
  ];

  const handleDriverError = (err, fallbackMsg) => {
    if (err?.status === 401) {
      clearToken("driver");
      setState((p) => ({ ...p, session: { ...p.session, driverId: null } }));
      addToast(err.message || "Session expired. Please sign in again.", "warning");
      return;
    }
    addToast(err?.message || fallbackMsg, "danger");
  };

  const toggleTrip = async () => {
    const starting = !trip.active;
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = starting ? await driverApi.startTrip() : await driverApi.stopTrip();
        if (res.data) {
          setState((prev) => ({
            ...prev,
            trips: { ...prev.trips, [route.id]: res.data }
          }));
        }
        addToast(starting ? "Trip started! Sharing location every 30s." : "Trip stopped.");
      } catch (err) {
        handleDriverError(err, "Could not update trip status.");
      }
      return;
    }
    enqueueOrRun(
      starting ? `Start trip ${route.id}` : `Stop trip ${route.id}`,
      (prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [route.id]: {
            ...(prev.trips[route.id] || { stopStatuses: {} }),
            active: starting,
            startedAt: starting ? Date.now() : prev.trips[route.id]?.startedAt || null,
            lastUpdated: Date.now(),
            locationSharing: starting ? true : Boolean(prev.trips[route.id]?.locationSharing)
          }
        }
      }),
      { type: starting ? "trip_start" : "trip_stop" }
    );
    if (!offline) addToast(starting ? "Trip started! Sharing location every 30s." : "Trip stopped.");
  };

  const markDone = async (stop) => {
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.updateStop(stop.id, { action: "complete" });
        setState((prev) => ({
          ...prev,
          trips: {
            ...prev.trips,
            [route.id]: res.data?.trip || {
              ...(prev.trips[route.id] || {}),
              lastUpdated: Date.now(),
              stopStatuses: {
                ...(prev.trips[route.id]?.stopStatuses || {}),
                [stop.id]: res.data?.stopState || {
                  status: "completed",
                  completedAt: Date.now(),
                  note: "",
                  autoCompleted: false,
                  needsConfirmation: false
                }
              }
            }
          }
        }));
        addToast(`${stop.name} marked completed!`, "success");
      } catch (err) {
        handleDriverError(err, "Failed to save stop status.");
        if (err?.status !== 401 && onRefreshDriverRoute) onRefreshDriverRoute();
      }
      return;
    }
    enqueueOrRun(
      `Mark done: ${stop.name}`,
      (prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [route.id]: {
            ...(prev.trips[route.id] || {}),
            lastUpdated: Date.now(),
            progress: 0.08,
            stopStatuses: {
              ...(prev.trips[route.id]?.stopStatuses || {}),
              [stop.id]: { status: "completed", completedAt: Date.now(), note: "", autoCompleted: false, needsConfirmation: false }
            }
          }
        },
        auditLog: appendAudit(prev, {
          actor: `${driver.name} (${driver.code})`,
          role: "driver",
          category: "Route",
          target: stop.name,
          detail: "Manually marked stop completed"
        })
      }),
      { type: "stop_status", areaId: stop.id, status: "completed", note: "" }
    );
    if (!offline) addToast(`${stop.name} marked completed!`, "success");
  };

  const confirmGeofenceStop = async (stop) => {
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.updateStop(stop.id, { action: "confirm_geofence" });
        setState((prev) => ({
          ...prev,
          trips: {
            ...prev.trips,
            [route.id]: res.data?.trip || {
              ...(prev.trips[route.id] || {}),
              stopStatuses: {
                ...(prev.trips[route.id]?.stopStatuses || {}),
                [stop.id]: res.data?.stopState
              }
            }
          }
        }));
        addToast(`${stop.name} confirmed.`, "success");
      } catch (err) {
        handleDriverError(err, "Failed to confirm stop.");
        if (err?.status !== 401 && onRefreshDriverRoute) onRefreshDriverRoute();
      }
      return;
    }
    enqueueOrRun(
      `Confirm geofence: ${stop.name}`,
      (prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [route.id]: {
            ...(prev.trips[route.id] || {}),
            stopStatuses: {
              ...(prev.trips[route.id]?.stopStatuses || {}),
              [stop.id]: {
                ...(prev.trips[route.id]?.stopStatuses?.[stop.id] || {}),
                status: "completed",
                note: "Confirmed by driver after geofence trigger",
                needsConfirmation: false
              }
            }
          }
        },
        auditLog: appendAudit(prev, {
          actor: `${driver.name} (${driver.code})`,
          role: "driver",
          category: "Route",
          target: stop.name,
          detail: "Confirmed geofence auto-complete"
        })
      }),
      { type: "stop_status", areaId: stop.id, status: "completed", note: "Confirmed by driver after geofence trigger" }
    );
    if (!offline) addToast(`${stop.name} confirmed.`, "success");
  };

  const simulateGeofencePass = async () => {
    const nextPending = stops.find((s) => (trip?.stopStatuses?.[s.id]?.status || "pending") === "pending");
    if (!nextPending) {
      addToast("All stops on this route are already completed or delayed.", "warning");
      return;
    }
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.simulateGeofence();
        if (res.data?.trip) {
          setState((prev) => ({
            ...prev,
            trips: { ...prev.trips, [route.id]: res.data.trip }
          }));
        } else if (onRefreshDriverRoute) {
          await onRefreshDriverRoute();
        }
        const hit = res.data?.triggered?.[0];
        if (hit) {
          addToast(`Geofence triggered for ${hit.stopName} (${hit.radiusMeters}m)! Please confirm or correct.`, "success");
        } else {
          addToast(`Geofence checked for ${nextPending.name}.`, "success");
        }
      } catch (err) {
        handleDriverError(err, "Geofence trigger failed.");
      }
      return;
    }
    const radius = nextPending.geofenceRadius || 100;
    enqueueOrRun(`Geofence auto-complete: ${nextPending.name}`, (prev) => ({
      ...prev,
      trips: {
        ...prev.trips,
        [route.id]: {
          ...(prev.trips[route.id] || {}),
          lastUpdated: Date.now(),
          progress: 0.08,
          stopStatuses: {
            ...(prev.trips[route.id]?.stopStatuses || {}),
            [nextPending.id]: {
              status: "completed",
              completedAt: Date.now(),
              note: `Auto-marked inside ${radius}m geofence`,
              autoCompleted: true,
              needsConfirmation: true
            }
          }
        }
      },
      auditLog: appendAudit(prev, {
        actor: "Geofence Engine",
        role: "system",
        category: "Route",
        target: `${route.id} · ${nextPending.name}`,
        detail: `Vehicle entered ${radius}m zone — auto-marked done (awaiting driver confirm)`
      })
    }));
    if (!offline) addToast(`Geofence triggered for ${nextPending.name} (${radius}m)! Please confirm or correct.`, "success");
  };

  const undoStop = async (stopId, reason = "Driver corrected stop back to pending") => {
    const targetStop = stops.find((x) => x.id === stopId);
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.updateStop(stopId, { action: "undo", note: reason });
        setState((prev) => ({
          ...prev,
          trips: {
            ...prev.trips,
            [route.id]: res.data?.trip || {
              ...(prev.trips[route.id] || {}),
              stopStatuses: {
                ...(prev.trips[route.id]?.stopStatuses || {}),
                [stopId]: res.data?.stopState || { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false }
              }
            }
          }
        }));
        addToast(`${targetStop?.name || "Stop"} moved back to pending.`, "warning");
      } catch (err) {
        handleDriverError(err, "Failed to reopen stop.");
        if (err?.status !== 401 && onRefreshDriverRoute) onRefreshDriverRoute();
      }
      return;
    }
    enqueueOrRun(
      `Reopen stop: ${targetStop?.name || stopId}`,
      (prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [route.id]: {
            ...(prev.trips[route.id] || {}),
            stopStatuses: {
              ...(prev.trips[route.id]?.stopStatuses || {}),
              [stopId]: { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false }
            }
          }
        },
        auditLog: appendAudit(prev, {
          actor: `${driver.name} (${driver.code})`,
          role: "driver",
          category: "Route",
          target: targetStop?.name || stopId,
          detail: reason
        })
      }),
      { type: "stop_status", areaId: stopId, status: "pending", note: reason }
    );
    if (!offline) addToast(`${targetStop?.name || "Stop"} moved back to pending.`, "warning");
  };

  const handleSaveDelay = async (e) => {
    e.preventDefault();
    const stop = delayTarget;
    if (!stop) return;
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.updateStop(stop.id, {
          action: "delay",
          delayMinutes: Number(delayMinutes),
          delayReason,
          note: `${delayReason} (+${delayMinutes}m)`
        });
        setState((prev) => ({
          ...prev,
          trips: {
            ...prev.trips,
            [route.id]: res.data?.trip || {
              ...(prev.trips[route.id] || {}),
              delayMinutes: Number(delayMinutes),
              delayReason,
              lastUpdated: Date.now(),
              stopStatuses: {
                ...(prev.trips[route.id]?.stopStatuses || {}),
                [stop.id]: res.data?.stopState || { status: "delayed", completedAt: null, note: `${delayReason} (+${delayMinutes}m)` }
              }
            }
          }
        }));
        setDelayTarget(null);
        addToast(`Delay saved for ${stop.name}.`, "warning");
      } catch (err) {
        handleDriverError(err, "Could not save delay.");
        if (err?.status !== 401 && onRefreshDriverRoute) onRefreshDriverRoute();
      }
      return;
    }
    enqueueOrRun(
      `Delay: ${stop.name} (+${delayMinutes}m)`,
      (prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [route.id]: {
            ...(prev.trips[route.id] || {}),
            delayMinutes: Number(delayMinutes),
            delayReason,
            lastUpdated: Date.now(),
            stopStatuses: {
              ...(prev.trips[route.id]?.stopStatuses || {}),
              [stop.id]: { status: "delayed", completedAt: null, note: `${delayReason} (+${delayMinutes}m)` }
            }
          }
        }
      }),
      { type: "stop_status", areaId: stop.id, status: "delayed", delayMinutes: Number(delayMinutes), delayReason, note: `${delayReason} (+${delayMinutes}m)` }
    );
    setDelayTarget(null);
    if (!offline) addToast(`Delay saved for ${stop.name}.`, "warning");
  };

  const handleResetTrip = async () => {
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.resetTrip();
        if (res.data) {
          setState((prev) => ({
            ...prev,
            trips: { ...prev.trips, [route.id]: res.data }
          }));
        }
        addToast("Route reset on server.", "success");
      } catch (err) {
        handleDriverError(err, "Could not reset route.");
      }
      return;
    }
    enqueueOrRun(
      `Reset route ${route.id}`,
      (prev) => {
        const resetStatuses = {};
        stops.forEach((s) => {
          resetStatuses[s.id] = { status: "pending", completedAt: null, note: "", autoCompleted: false, needsConfirmation: false };
        });
        return {
          ...prev,
          trips: {
            ...prev.trips,
            [route.id]: {
              ...(prev.trips[route.id] || {}),
              stopStatuses: resetStatuses,
              delayMinutes: 0,
              delayReason: "",
              progress: 0,
              lastUpdated: Date.now()
            }
          }
        };
      },
      { type: "trip_reset" }
    );
    if (!offline) addToast("Route reset.");
  };

  const handleIssueSubmit = async (e) => {
    e.preventDefault();
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const res = await driverApi.createVehicleIssue({
          category: issueForm.category,
          severity: issueForm.severity,
          description: issueForm.description.trim()
        });
        const created = res.data;
        setState((prev) => ({
          ...prev,
          vehicleIssues: [created, ...prev.vehicleIssues.filter((x) => x.id !== created.id)],
          vehicles:
            issueForm.category === "Breakdown" && vehicle
              ? prev.vehicles.map((v) => (v.id === vehicle.id ? { ...v, status: "breakdown" } : v))
              : prev.vehicles
        }));
        setIssueForm({ category: "Breakdown", severity: "High", description: "" });
        addToast(`Report ${created.id} sent to Admin.`, "warning");
      } catch (err) {
        addToast(err.message || "Failed to send vehicle issue.", "danger");
      }
      return;
    }
    const id = nextCodeId(state.vehicleIssues, "VH", 113);
    enqueueOrRun(`Vehicle report: ${issueForm.category}`, (prev) => {
      const nextVehicles =
        issueForm.category === "Breakdown" && vehicle
          ? prev.vehicles.map((v) => (v.id === vehicle.id ? { ...v, status: "breakdown" } : v))
          : prev.vehicles;
      const nextNotices =
        issueForm.category === "Breakdown" && vehicle
          ? [
              {
                id: `n-${Date.now()}`,
                type: "alert",
                ward: route.ward,
                title: `Service Alert · Breakdown (${vehicle.reg})`,
                message: "Backup vehicle assignment in progress.",
                active: true,
                createdAt: Date.now()
              },
              ...prev.notices
            ]
          : prev.notices;
      return {
        ...prev,
        vehicles: nextVehicles,
        notices: nextNotices,
        vehicleIssues: [
          {
            id,
            vehicleId: vehicle?.id || "",
            driverId: driver.id,
            routeId: route.id,
            category: issueForm.category,
            severity: issueForm.severity,
            description: issueForm.description.trim(),
            status: "Open",
            createdAt: Date.now()
          },
          ...prev.vehicleIssues
        ]
      };
    });
    setIssueForm({ category: "Breakdown", severity: "High", description: "" });
    if (!offline) addToast(`Report ${id} sent to Admin.`, "warning");
  };

  return (
    <>
      <div className="subnav-wrap">
        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`tab-btn ${state.driverTab === t.id ? "active" : ""}`}
              onClick={() => setState((p) => ({ ...p, driverTab: t.id }))}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.count > 0 && <span className="tab-count">{t.count}</span>}
              {t.phase && <span className="phase-tag">{t.phase}</span>}
            </button>
          ))}
        </div>
        <div className="row-wrap">
          <label className="switch">
            <input type="checkbox" checked={state.simulatedOffline} onChange={(e) => onToggleOffline(e.target.checked)} />
            <span className="switch-track" />
            <span>Offline Mode</span>
          </label>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              clearToken("driver");
              setState((p) => ({ ...p, session: { ...p.session, driverId: null } }));
            }}
          >
            <LogoutIcon /> Sign Out
          </button>
        </div>
      </div>

      {offline ? (
        <div className="notice" style={{ marginBottom: 14 }}>
          <div><WifiOffIcon /></div>
          <div>
            <strong>Offline Mode Active — Saving Locally</strong>
            <p>{state.offlineQueue.length} update(s) queued to sync when signal returns.</p>
          </div>
        </div>
      ) : state.offlineQueue.length > 0 ? (
        <div className="notice success" style={{ marginBottom: 14 }}>
          <div style={{ flex: 1 }}><strong>{state.offlineQueue.length} offline updates ready to sync</strong></div>
          <button className="btn btn-primary btn-sm" onClick={onSyncQueue}>Sync Now</button>
        </div>
      ) : null}

      {state.driverTab === "route" && (
        <div className="grid-asymmetric">
          <div className="stack">
            <div className="card">
              <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
                <div>
                  <div className="row-wrap">
                    <span className={`badge ${trip?.active ? "green" : "gray"}`}>{trip?.active ? "Trip Active" : "Trip Stopped"}</span>
                    {vehicle?.backupFor && <span className="badge blue">Backup Vehicle Assigned</span>}
                  </div>
                  <h2 style={{ margin: "6px 0 2px", fontSize: 20 }}>{route.name}</h2>
                  <div className="help">{driver.name} ({driver.code}) · Vehicle <strong>{vehicle?.reg || "—"}</strong></div>
                </div>
                <button className={`btn ${trip?.active ? "btn-danger-soft" : "btn-primary"} btn-lg`} onClick={toggleTrip}>
                  {trip?.active ? "Stop Trip" : "Start Trip"}
                </button>
              </div>
              <div className="divider" />
              <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
                <div className="row-wrap" style={{ gap: 16 }}>
                  <label className="switch green">
                    <input
                      type="checkbox"
                      checked={Boolean(trip?.locationSharing)}
                      disabled={!trip?.active}
                      onChange={async (e) => {
                        const on = e.target.checked;
                        if (!offline && backendConnected && getToken("driver")) {
                          try {
                            const res = await driverApi.setLocationSharing(on);
                            if (res.data) {
                              setState((prev) => ({
                                ...prev,
                                trips: { ...prev.trips, [route.id]: res.data }
                              }));
                            }
                          } catch (err) {
                            handleDriverError(err, "Could not update location sharing.");
                          }
                          return;
                        }
                        setState((prev) => ({
                          ...prev,
                          trips: {
                            ...prev.trips,
                            [route.id]: { ...(prev.trips[route.id] || {}), locationSharing: on, lastUpdated: on ? Date.now() : prev.trips[route.id]?.lastUpdated }
                          }
                        }));
                      }}
                    />
                    <span className="switch-track" />
                    <span>Share Live Location (30s)</span>
                  </label>
                  <label className="switch green">
                    <input
                      type="checkbox"
                      checked={Boolean(state.geofenceAutoComplete)}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setState((prev) => ({ ...prev, geofenceAutoComplete: on }));
                        addToast(on ? "Geofence auto-complete enabled." : "Geofence auto-complete paused.");
                      }}
                    />
                    <span className="switch-track" />
                    <span>Geofence Auto-Complete</span>
                  </label>
                </div>
                <div className="row-wrap">
                  <span className="help tabular">Last ping: <strong>{fmtAgo(trip?.lastUpdated, nowMs)}</strong></span>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={!trip?.active || !state.geofenceAutoComplete}
                    onClick={simulateGeofencePass}
                    title="Simulate vehicle entering the next stop's geofence zone"
                  >
                    <RadarIcon /> Enter Geofence
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={!trip?.active}
                    onClick={async () => {
                      const nextStop = stops.find((s) => (trip?.stopStatuses?.[s.id]?.status || "pending") === "pending") || stops[0];
                      const lat = (nextStop?.lat || 12.93) + (Math.random() - 0.5) * 0.004;
                      const lng = (nextStop?.lng || 77.58) + (Math.random() - 0.5) * 0.004;
                      enqueueOrRun(
                        `GPS ping ${route.id}`,
                        (prev) => ({
                          ...prev,
                          trips: {
                            ...prev.trips,
                            [route.id]: {
                              ...prev.trips[route.id],
                              lastLat: lat,
                              lastLng: lng,
                              lastUpdated: Date.now(),
                              progress: Math.min(0.95, (prev.trips[route.id].progress || 0) + 0.12)
                            }
                          }
                        }),
                        { type: "location", lat, lng }
                      );
                      if (!offline && backendConnected && getToken("driver")) {
                        try {
                          await driverApi.pingLocation({ lat, lng });
                          addToast("Live GPS ping sent to backend.", "success");
                        } catch (err) {
                          handleDriverError(err, "GPS ping failed.");
                        }
                      }
                    }}
                  >
                    <PinIcon /> Ping Now
                  </button>
                </div>
              </div>
              {pendingConfirmCount > 0 && (
                <div className="notice" style={{ marginTop: 12, padding: "9px 12px" }}>
                  <div><RadarIcon /></div>
                  <div>
                    <strong>{pendingConfirmCount} geofence auto-completed stop{pendingConfirmCount > 1 ? "s" : ""} awaiting review</strong>
                    <p>Tap Confirm if collected or Not Done to put the street back on your pending list.</p>
                  </div>
                </div>
              )}
              <div className="grid-3" style={{ marginTop: 14 }}>
                <div className="kpi" style={{ padding: "11px 13px" }}><div className="kpi-label">Completed</div><div className="kpi-val tabular" style={{ color: "var(--live)", fontSize: 22 }}>{doneCount}</div></div>
                <div className="kpi" style={{ padding: "11px 13px" }}><div className="kpi-label">Pending</div><div className="kpi-val tabular" style={{ fontSize: 22 }}>{stops.length - doneCount - delayedCount}</div></div>
                <div className="kpi" style={{ padding: "11px 13px" }}><div className="kpi-label">Delayed</div><div className="kpi-val tabular" style={{ color: "var(--amber)", fontSize: 22 }}>{delayedCount}</div></div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div><h3 className="card-title">Assigned Streets in Order</h3><p className="card-sub">Large touch controls for mobile drivers</p></div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={handleResetTrip}
                >
                  Reset Trip
                </button>
              </div>
              <div className="stack-sm">
                {stops.map((s) => {
                  const st = trip?.stopStatuses?.[s.id] || { status: "pending", note: "" };
                  const nextStop = stops.find((x) => (trip?.stopStatuses?.[x.id]?.status || "pending") === "pending");
                  const isNext = st.status === "pending" && nextStop?.id === s.id;
                  return (
                    <div key={s.id} className={`stop-item ${st.status === "completed" ? (st.needsConfirmation ? "geofence-review" : "completed") : st.status === "delayed" ? "delayed" : isNext ? "current" : ""}`}>
                      <div className="stop-num">{st.status === "completed" ? (st.needsConfirmation ? "?" : "✓") : s.order}</div>
                      <div style={{ gridColumn: "2 / -1" }}>
                        <div className="between" style={{ flexWrap: "wrap" }}>
                          <div className="stop-title">
                            {s.name}
                            {isNext && <span className="badge green">Next Stop</span>}
                            <span className="badge gray tabular" style={{ fontSize: 10.5, padding: "1px 7px" }}>
                              {s.geofenceRadius || 100}m zone
                            </span>
                            {st.needsConfirmation && (
                              <span className="badge blue" style={{ fontSize: 10.5, padding: "1px 7px" }}>
                                Auto-detected
                              </span>
                            )}
                          </div>
                          <span className={`badge ${st.status === "completed" ? (st.needsConfirmation ? "blue" : "green") : st.status === "delayed" ? "amber" : "gray"}`}>
                            {st.needsConfirmation ? "confirm?" : st.status}
                          </span>
                        </div>
                        <div className="stop-meta">{s.street} · {s.households} homes · Sched {s.scheduledTime} AM</div>
                        {st.note && (
                          <div style={{ fontSize: 12.5, color: st.status === "delayed" ? "var(--amber)" : "var(--info)", marginTop: 4 }}>
                            {st.status === "delayed" ? "Delay: " : "Geofence: "}{st.note}
                          </div>
                        )}
                        <div className="stop-actions">
                          {st.status !== "completed" ? (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => markDone(s)}><CheckIcon /> Mark Done</button>
                              <button className="btn btn-amber btn-sm" onClick={() => setDelayTarget(s)}><ClockIcon /> Report Delay</button>
                            </>
                          ) : st.needsConfirmation ? (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => confirmGeofenceStop(s)}><CheckIcon /> Confirm Done</button>
                              <button className="btn btn-danger-soft btn-sm" onClick={() => undoStop(s.id, "Driver corrected geofence auto-complete back to pending")}>Not Done (Correct)</button>
                              <span className="help tabular">Auto at {fmtClock(st.completedAt)}</span>
                            </>
                          ) : (
                            <>
                              <span className="help tabular">Done at {fmtClock(st.completedAt)}</span>
                              <button className="btn btn-ghost btn-sm" onClick={() => undoStop(s.id)}>Undo</button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="stack">
            <WardMap state={state} routeId={route.id} showGeofences={state.geofenceAutoComplete} sizeClass="tall" title="Smart Route Navigation & Geofences" nowMs={nowMs} onRefresh={onRefresh} />
          </div>
        </div>
      )}

      {state.driverTab === "offline" && (
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Offline Sync Queue (IndexedDB Simulation)</h3>
              <p className="card-sub">Toggle Offline Mode, mark stops, then reconnect to auto-sync.</p>
            </div>
            <button className="btn btn-primary btn-sm" onClick={onSyncQueue} disabled={offline}>
              <RefreshIcon /> Sync Now
            </button>
          </div>
          {state.offlineQueue.length === 0 ? (
            <div className="empty"><h4>Queue is empty — all caught up</h4></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Queue ID</th><th>Action</th><th>Captured</th><th>Status</th></tr></thead>
                <tbody>
                  {state.offlineQueue.map((q) => (
                    <tr key={q.id}>
                      <td className="tabular"><strong>{q.id}</strong></td>
                      <td>{q.desc}</td>
                      <td className="tabular">{fmtClockSec(q.createdAt)}</td>
                      <td><span className="badge amber">Pending Sync</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {state.driverTab === "health" && (
        <div className="grid-asymmetric">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Vehicle Health & Breakdown Report</h3>
                <p className="card-sub">Breakdowns alert Admin immediately for backup vehicle assignment.</p>
              </div>
            </div>
            <form className="stack-sm" onSubmit={handleIssueSubmit}>
              <div className="grid-2">
                <div className="field">
                  <label>Issue Type</label>
                  <select className="select" value={issueForm.category} onChange={(e) => setIssueForm((f) => ({ ...f, category: e.target.value }))}>
                    <option value="Breakdown">Breakdown (needs backup vehicle)</option>
                    <option value="Fuel issue">Fuel issue</option>
                    <option value="Maintenance needed">Maintenance needed</option>
                    <option value="Tire / brake problem">Tire / brake problem</option>
                  </select>
                </div>
                <div className="field">
                  <label>Severity</label>
                  <select className="select" value={issueForm.severity} onChange={(e) => setIssueForm((f) => ({ ...f, severity: e.target.value }))}>
                    <option value="High">High — Route halted</option>
                    <option value="Medium">Medium — Slowing</option>
                    <option value="Low">Low — Depot follow-up</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Details</label>
                <textarea className="textarea" required value={issueForm.description} onChange={(e) => setIssueForm((f) => ({ ...f, description: e.target.value }))} placeholder="Describe symptom and current location..." />
              </div>
              <button type="submit" className="btn btn-amber btn-lg">Send Report to Admin</button>
            </form>
          </div>
          <div className="card">
            <h3 className="card-title" style={{ marginBottom: 12 }}>Submitted Reports</h3>
            <div className="stack-sm">
              {state.vehicleIssues.map((vi) => (
                <div key={vi.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                  <div className="between">
                    <strong>{vi.id} · {state.vehicles.find((v) => v.id === vi.vehicleId)?.reg || ""}</strong>
                    <span className={`badge ${vi.status === "Resolved" ? "green" : vi.severity === "High" ? "red" : "amber"}`}>{vi.status}</span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 13, marginTop: 4 }}>{vi.category}</div>
                  <p className="help" style={{ margin: "3px 0 0" }}>{vi.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {delayTarget && (
        <Modal title={`Report Delay · ${delayTarget.name}`} onClose={() => setDelayTarget(null)}>
          <form className="stack-sm" onSubmit={handleSaveDelay}>
            <div className="field">
              <label>Reason</label>
              <select className="select" value={delayReason} onChange={(e) => setDelayReason(e.target.value)}>
                <option>Traffic congestion</option>
                <option>Blocked road / repair work</option>
                <option>Heavy waste load</option>
                <option>Vehicle mechanical issue</option>
                <option>Weather / rain</option>
              </select>
            </div>
            <div className="field">
              <label>Extra delay (minutes)</label>
              <input type="number" min={5} max={180} className="input tabular" value={delayMinutes} onChange={(e) => setDelayMinutes(e.target.value)} required />
            </div>
            <button type="submit" className="btn btn-amber btn-lg">Save Delay Status</button>
          </form>
        </Modal>
      )}
    </>
  );
}
