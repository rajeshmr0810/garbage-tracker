import React, { useEffect, useRef, useState } from "react";
import {
  AlertIcon, CameraIcon, CheckIcon, ClockIcon, EditIcon, LogoutIcon, PinIcon, RadarIcon, RefreshIcon, TruckIcon,
  WifiOffIcon, WrenchIcon
} from "./Icons.jsx";
import Modal from "./Modal.jsx";
import WardMap from "./WardMap.jsx";
import { appendAudit, compressImageFile, fmtAgo, fmtClock, fmtClockSec, fmtTime12, getRouteStops, nextCodeId } from "../data/seedData.js";
import { aiApi, authApi, clearToken, driverApi, getToken, setToken } from "../lib/api.js";
import { t } from "../data/i18n.js";

export default function DriverView({
  state,
  setState,
  nowMs,
  lang = "en",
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
  const [proofTarget, setProofTarget] = useState(null);
  const [proofForm, setProofForm] = useState({ qrCode: "", proofPhoto: null });
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [blockForm, setBlockForm] = useState({ areaId: "", severity: "Medium", reason: "", photo: null });
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: "", phone: "", currentPin: "", newPin: "" });
  const [listening, setListening] = useState(false);
  const [aiBriefing, setAiBriefing] = useState(null);
  const [aiOpt, setAiOpt] = useState(null);
  const [aiDelayNote, setAiDelayNote] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [gpsStatus, setGpsStatus] = useState("off"); // "off" | "waiting" | "live" | "denied" | "unavailable"
  const [gpsError, setGpsError] = useState("");
  const [gpsMeta, setGpsMeta] = useState(null); // { lat, lng, accuracyM, speedKmh, pings }
  const lastGpsSentRef = useRef(0);
  const lastGpsCoordRef = useRef(null);

  const activeDriverObj = state.session.driverId
    ? state.drivers.find((d) => d.id === state.session.driverId) || null
    : null;
  const activeRouteObj = activeDriverObj
    ? state.routes.find((r) => r.driverId === activeDriverObj.id) ||
      state.routes.find((r) => r.id === activeDriverObj.routeId) ||
      null
    : null;
  const activeTripObj = activeRouteObj ? state.trips[activeRouteObj.id] : null;
  const shouldStreamGps = Boolean(
    activeRouteObj && activeTripObj?.active && activeTripObj?.locationSharing
  );

  const pushLiveCoord = (routeId, lat, lng, extra = {}) => {
    const cleanLat = Number(lat);
    const cleanLng = Number(lng);
    if (!Number.isFinite(cleanLat) || !Number.isFinite(cleanLng)) return;

    enqueueOrRun(
      `GPS ping ${routeId}`,
      (prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [routeId]: {
            ...(prev.trips[routeId] || { stopStatuses: {} }),
            active: true,
            locationSharing: true,
            lastLat: cleanLat,
            lastLng: cleanLng,
            lastUpdated: Date.now()
          }
        }
      }),
      { type: "location", lat: cleanLat, lng: cleanLng }
    );

    if (!offline && backendConnected && getToken("driver")) {
      driverApi
        .pingLocation({
          lat: cleanLat,
          lng: cleanLng,
          speedKmh: extra.speedKmh ?? undefined,
          accuracyM: extra.accuracyM ?? undefined
        })
        .catch(() => {
          // silently retry on next GPS tick
        });
    }
  };

  // Automatically stream the driver's real device GPS while Trip is active & Location Sharing is ON
  useEffect(() => {
    if (!shouldStreamGps || !activeRouteObj?.id) {
      setGpsStatus("off");
      setGpsError("");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("unavailable");
      setGpsError("GPS geolocation is not supported by this browser.");
      return;
    }

    setGpsStatus("waiting");
    setGpsError("");
    const routeId = activeRouteObj.id;

    const onSuccess = (pos) => {
      const now = Date.now();
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const speedKmh =
        pos.coords.speed != null && Number.isFinite(pos.coords.speed)
          ? Number((pos.coords.speed * 3.6).toFixed(1))
          : null;
      const accuracyM =
        pos.coords.accuracy != null && Number.isFinite(pos.coords.accuracy)
          ? Math.round(pos.coords.accuracy)
          : null;

      setGpsStatus("live");
      setGpsError("");

      const prevCoord = lastGpsCoordRef.current;
      const moved =
        !prevCoord ||
        Math.abs(lat - prevCoord.lat) > 0.00001 ||
        Math.abs(lng - prevCoord.lng) > 0.00001;
      const elapsed = now - lastGpsSentRef.current;

      // Send immediately on first fix, every ~1s when moving, or every 3s while stationary
      if (prevCoord && ((moved && elapsed < 1_000) || (!moved && elapsed < 3_000))) {
        return;
      }

      lastGpsSentRef.current = now;
      lastGpsCoordRef.current = { lat, lng };
      setGpsMeta((m) => ({
        lat,
        lng,
        accuracyM,
        speedKmh,
        pings: (m?.pings || 0) + 1
      }));
      pushLiveCoord(routeId, lat, lng, { speedKmh, accuracyM });
    };

    const onError = (err) => {
      if (err?.code === 1) {
        setGpsStatus("denied");
        setGpsError("Location permission denied. Allow location access in browser settings so residents & admin can track you live.");
      } else {
        setGpsStatus("waiting");
        setGpsError("Waiting for GPS signal…");
      }
    };

    navigator.geolocation.getCurrentPosition(onSuccess, onError, {
      enableHighAccuracy: true,
      timeout: 12_000,
      maximumAge: 0
    });

    const watchId = navigator.geolocation.watchPosition(onSuccess, onError, {
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 0
    });

    return () => {
      navigator.geolocation.clearWatch(watchId);
      lastGpsCoordRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldStreamGps, activeRouteObj?.id, offline, backendConnected]);

  const loadAiBriefing = async () => {
    if (!backendConnected || !getToken("driver")) return;
    try {
      const res = await aiApi.driverBriefing();
      setAiBriefing(res.data || null);
    } catch {
      // silent
    }
  };

  useEffect(() => {
    if (!backendConnected || !state.session.driverId || !getToken("driver")) return;
    loadAiBriefing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendConnected, state.session.driverId, state.driverTab]);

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

  const driverComplaints = state.driverComplaints || [];
  const activeAssignedComplaints = driverComplaints.filter(
    (c) => c.status === "Assigned" || c.status === "Open"
  );

  const handleResolveAssignedComplaint = async (cmp) => {
    try {
      const res = await driverApi.resolveComplaint(cmp.id, "Returned to location and collected missed waste.");
      const updated = res.data;
      setState((prev) => ({
        ...prev,
        driverComplaints: (prev.driverComplaints || []).map((c) => (c.id === cmp.id ? { ...c, ...updated } : c)),
        complaints: (prev.complaints || []).map((c) => (c.id === cmp.id ? { ...c, ...updated } : c))
      }));
      addToast(`Return pickup ${cmp.id} marked Resolved! Admin & resident notified.`, "success");
    } catch (err) {
      handleDriverError(err, "Could not resolve assigned complaint.");
    }
  };

  const tabs = [
    { id: "route", label: "Route & Trip", icon: <TruckIcon /> },
    { id: "complaints", label: "Return Pickups", icon: <AlertIcon />, count: activeAssignedComplaints.length },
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
        addToast(starting ? "Trip started! Streaming continuous live GPS location." : "Trip stopped.");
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
    if (!offline) addToast(starting ? "Trip started! Streaming continuous live GPS location." : "Trip stopped.");
  };

  const markDone = async (stop, proof = null) => {
    if (!offline && backendConnected && getToken("driver")) {
      try {
        const payload = { action: "complete" };
        if (proof?.proofPhoto) payload.proofPhoto = proof.proofPhoto;
        if (proof?.qrCode) payload.qrCode = proof.qrCode;
        const res = await driverApi.updateStop(stop.id, payload);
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
                  needsConfirmation: false,
                  proofPhoto: proof?.proofPhoto || null,
                  qrCode: proof?.qrCode || null
                }
              }
            }
          }
        }));
        addToast(
          proof?.qrCode || proof?.proofPhoto
            ? `${stop.name} completed with proof!`
            : `${stop.name} marked completed!`,
          "success"
        );
      } catch (err) {
        handleDriverError(err, "Failed to save stop status.");
        if (err?.status !== 401 && onRefreshDriverRoute) onRefreshDriverRoute();
      }
      return;
    }
    enqueueOrRun(
      `Mark done: ${stop.name}`,
      (prev) => {
        const curTrip = prev.trips[route.id] || {};
        const nextStopStatuses = {
          ...(curTrip.stopStatuses || {}),
          [stop.id]: {
            status: "completed",
            completedAt: Date.now(),
            note: "",
            autoCompleted: false,
            needsConfirmation: false,
            proofPhoto: proof?.proofPhoto || null,
            qrCode: proof?.qrCode || null
          }
        };
        const done = stops.filter((x) => nextStopStatuses[x.id]?.status === "completed").length;
        return {
          ...prev,
          trips: {
            ...prev.trips,
            [route.id]: {
              ...curTrip,
              lastUpdated: Date.now(),
              progress: stops.length ? Number((done / stops.length).toFixed(3)) : 0,
              stopStatuses: nextStopStatuses
            }
          },
          auditLog: appendAudit(prev, {
            actor: `${driver.name} (${driver.code})`,
            role: "driver",
            category: "Route",
            target: stop.name,
            detail: proof?.qrCode ? `Marked stop completed with QR (${proof.qrCode})` : "Manually marked stop completed"
          })
        };
      },
      { type: "stop_status", areaId: stop.id, status: "completed", note: "" }
    );
    if (!offline) addToast(`${stop.name} marked completed!`, "success");
  };

  const handleVoiceCommand = () => {
    const SpeechRec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
    if (!SpeechRec) {
      addToast("Voice commands are not supported in this browser. Try Chrome or Edge.", "warning");
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (event) => {
        const transcript = String(event.results?.[0]?.[0]?.transcript || "").toLowerCase().trim();
        const nextPending = stops.find((s) => (trip?.stopStatuses?.[s.id]?.status || "pending") === "pending");
        if (transcript.includes("start trip")) {
          if (!trip.active) toggleTrip();
          else addToast("Trip is already active.", "warning");
        } else if (transcript.includes("stop trip")) {
          if (trip.active) toggleTrip();
          else addToast("Trip is already stopped.", "warning");
        } else if (transcript.includes("mark done") || transcript.includes("done") || transcript.includes("complete")) {
          if (nextPending) markDone(nextPending);
          else addToast("No pending stops left.", "warning");
        } else if (transcript.includes("report delay") || transcript.includes("delay")) {
          if (nextPending) setDelayTarget(nextPending);
          else addToast("No pending stop to mark delayed.", "warning");
        } else if (transcript.includes("blocked") || transcript.includes("block")) {
          setBlockForm((f) => ({ ...f, areaId: nextPending?.id || stops[0]?.id || "" }));
          setShowBlockModal(true);
        } else {
          addToast(`Heard "${transcript}" — try: "start trip", "stop trip", "mark done", "report delay", or "blocked road".`, "warning");
        }
      };
      rec.onerror = () => {
        addToast("Could not capture voice command. Check microphone permission.", "warning");
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      addToast("Voice recognition failed to start.", "warning");
    }
  };

  const handleSaveBlockReport = async (e) => {
    e.preventDefault();
    if (backendConnected && getToken("driver")) {
      try {
        await driverApi.reportRoadBlock({
          areaId: blockForm.areaId || undefined,
          severity: blockForm.severity,
          reason: blockForm.reason.trim(),
          photo: blockForm.photo || undefined
        });
        setShowBlockModal(false);
        setBlockForm({ areaId: "", severity: "Medium", reason: "", photo: null });
        if (onRefreshDriverRoute) await onRefreshDriverRoute();
        addToast("Blocked road reported & alert notice published!", "warning");
      } catch (err) {
        handleDriverError(err, "Failed to report blocked road.");
      }
      return;
    }
    setShowBlockModal(false);
    addToast("Backend required to publish blocked road alerts.", "warning");
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (profileForm.newPin && !profileForm.currentPin) {
      addToast("Enter your current PIN to set a new PIN.", "warning");
      return;
    }
    try {
      const res = await authApi.updateDriverProfile({
        name: profileForm.name.trim(),
        phone: profileForm.phone.trim(),
        ...(profileForm.newPin ? { currentPin: profileForm.currentPin, newPin: profileForm.newPin } : {})
      });
      if (res.data) {
        setState((prev) => ({
          ...prev,
          drivers: prev.drivers.map((d) => (d.id === res.data.id ? { ...d, ...res.data } : d))
        }));
      }
      setShowProfileModal(false);
      setProfileForm((f) => ({ ...f, currentPin: "", newPin: "" }));
      addToast("Profile updated successfully!", "success");
    } catch (err) {
      handleDriverError(err, "Could not update profile.");
    }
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
    enqueueOrRun(`Geofence auto-complete: ${nextPending.name}`, (prev) => {
      const curTrip = prev.trips[route.id] || {};
      const nextStopStatuses = {
        ...(curTrip.stopStatuses || {}),
        [nextPending.id]: {
          status: "completed",
          completedAt: Date.now(),
          note: `Auto-marked inside ${radius}m geofence`,
          autoCompleted: true,
          needsConfirmation: true
        }
      };
      const done = stops.filter((x) => nextStopStatuses[x.id]?.status === "completed").length;
      return {
        ...prev,
        trips: {
          ...prev.trips,
          [route.id]: {
            ...curTrip,
            lastUpdated: Date.now(),
            progress: stops.length ? Number((done / stops.length).toFixed(3)) : 0,
            stopStatuses: nextStopStatuses
          }
        },
        auditLog: appendAudit(prev, {
          actor: "Geofence Engine",
          role: "system",
          category: "Route",
          target: `${route.id} · ${nextPending.name}`,
          detail: `Vehicle entered ${radius}m zone — auto-marked done (awaiting driver confirm)`
        })
      };
    });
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
          <button
            type="button"
            className={`btn btn-sm ${listening ? "btn-amber" : "btn-secondary"}`}
            onClick={handleVoiceCommand}
            disabled={listening}
            title="Speak: start trip, stop trip, mark done, report delay, blocked road"
          >
            🎤 {listening ? "Listening…" : t(lang, "voiceCmd")}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setBlockForm({ areaId: stops[0]?.id || "", severity: "Medium", reason: "", photo: null });
              setShowBlockModal(true);
            }}
          >
            {t(lang, "blockedRoad")}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setProfileForm({ name: driver.name || "", phone: driver.phone || "", currentPin: "", newPin: "" });
              setShowProfileModal(true);
            }}
          >
            <EditIcon /> Profile & PIN
          </button>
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

      {activeAssignedComplaints.length > 0 && (
        <div className="notice alert" style={{ marginBottom: 14, flexDirection: "column", alignItems: "stretch", gap: 10 }}>
          <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div className="row" style={{ gap: 8 }}>
              <AlertIcon />
              <strong>
                🚨 Urgent Return Pickup Assigned ({activeAssignedComplaints.length})
              </strong>
            </div>
            <div className="row-wrap" style={{ gap: 6 }}>
              {typeof window !== "undefined" && "Notification" in window && Notification.permission === "default" && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => Notification.requestPermission().catch(() => {})}
                >
                  Enable Sound/Alerts
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setState((p) => ({ ...p, driverTab: "complaints" }))}
              >
                View All ({driverComplaints.length})
              </button>
            </div>
          </div>
          <div className="stack-sm">
            {activeAssignedComplaints.slice(0, 2).map((cmp) => {
              const mapsUrl =
                cmp.lat != null && cmp.lng != null
                  ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${cmp.lat},${cmp.lng}`)}`
                  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cmp.areaName || cmp.ward || "")}`;
              return (
                <div
                  key={cmp.id}
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "10px 12px"
                  }}
                >
                  <div className="between" style={{ flexWrap: "wrap", gap: 6 }}>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <strong className="tabular">{cmp.id}</strong>
                      <span className="badge red">{cmp.issueType}</span>
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                        {cmp.areaName || cmp.ward}
                      </span>
                    </div>
                    {cmp.phone && (
                      <a href={`tel:${cmp.phone}`} className="badge blue tabular">
                        Call {cmp.phone}
                      </a>
                    )}
                  </div>
                  <div className="help" style={{ marginTop: 4 }}>{cmp.description}</div>
                  {cmp.adminNote && (
                    <div style={{ fontSize: 12.5, color: "var(--primary)", fontWeight: 600, marginTop: 4 }}>
                      Admin Instruction: {cmp.adminNote}
                    </div>
                  )}
                  <div className="row-wrap" style={{ gap: 8, marginTop: 8 }}>
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      <PinIcon /> Go Back / Directions ↗
                    </a>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleResolveAssignedComplaint(cmp)}
                    >
                      <CheckIcon /> Mark Picked Up (Resolved)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {state.driverTab === "route" && (
        <div className="grid-asymmetric">
          <div className="stack">
            {backendConnected && (
              <div className="card compact" style={{ background: "var(--surface-muted)" }}>
                <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 14 }}>✨ AI Driver Copilot</strong>
                    <div className="help">{aiBriefing?.headline || "Real-time route tips, hotspots & optimal stop order"}</div>
                  </div>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={loadAiBriefing}
                    >
                      Refresh Tips
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={aiBusy || stops.length < 2}
                      onClick={async () => {
                        setAiBusy(true);
                        try {
                          const coords =
                            trip?.lastLat != null && trip?.lastLng != null
                              ? { lat: trip.lastLat, lng: trip.lastLng }
                              : null;
                          const res = await aiApi.driverOptimizeRoute(coords);
                          setAiOpt(res.data);
                          if (res.data?.changed && res.data.savedKm > 0) {
                            addToast(`AI found a shorter order saving ${res.data.savedKm} km (~${res.data.savedMinutes} min)!`, "success");
                          } else {
                            addToast("Current stop order is already optimal!", "success");
                          }
                        } catch (err) {
                          addToast(err.message || "Could not optimize route.", "warning");
                        } finally {
                          setAiBusy(false);
                        }
                      }}
                    >
                      {aiBusy ? "Optimizing…" : "AI Optimize Route"}
                    </button>
                  </div>
                </div>
                {(aiBriefing?.tips || []).length > 0 && (
                  <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    {aiBriefing.tips.slice(0, 4).map((tip, i) => <li key={i}>{tip}</li>)}
                  </ul>
                )}
                {aiOpt && (
                  <div className="notice success" style={{ marginTop: 8, padding: "8px 12px" }}>
                    <div style={{ fontSize: 12.5 }}>
                      <strong>
                        {aiOpt.savedKm > 0
                          ? `Recommended order saves ~${aiOpt.savedKm} km (~${aiOpt.savedMinutes} min)`
                          : "Remaining stops are already in the shortest order"}
                      </strong>
                      {aiOpt.orderedStops?.length > 0 && (
                        <div className="help" style={{ marginTop: 3 }}>
                          Suggested sequence: {aiOpt.orderedStops.map((s) => s.name).join(" → ")}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="card">
              <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
                <div>
                  <div className="row-wrap">
                    <span className={`badge ${trip?.active ? "green" : "gray"}`}>{trip?.active ? "Trip Active" : "Trip Stopped"}</span>
                    {trip?.active && (
                      <span
                        className={`badge ${
                          gpsStatus === "live"
                            ? "green"
                            : gpsStatus === "denied" || gpsStatus === "unavailable"
                            ? "red"
                            : gpsStatus === "waiting"
                            ? "amber"
                            : "gray"
                        }`}
                      >
                        {gpsStatus === "live"
                          ? "GPS Live"
                          : gpsStatus === "denied"
                          ? "GPS Blocked"
                          : gpsStatus === "unavailable"
                          ? "No GPS"
                          : gpsStatus === "waiting"
                          ? "Finding GPS…"
                          : "GPS Paused"}
                      </span>
                    )}
                    {vehicle?.backupFor && <span className="badge blue">Backup Vehicle Assigned</span>}
                  </div>
                  {gpsError && (
                    <div className="help" style={{ color: gpsStatus === "denied" ? "var(--danger)" : "var(--amber)", marginTop: 4 }}>
                      {gpsError}
                    </div>
                  )}
                  {trip?.active && gpsStatus === "live" && gpsMeta && (
                    <div className="help tabular" style={{ marginTop: 4, color: "var(--live)" }}>
                      Streaming live: {gpsMeta.lat.toFixed(5)}, {gpsMeta.lng.toFixed(5)}
                      {gpsMeta.accuracyM != null ? ` · ±${gpsMeta.accuracyM}m` : ""}
                      {gpsMeta.speedKmh != null && gpsMeta.speedKmh > 0.5 ? ` · ${gpsMeta.speedKmh} km/h` : ""}
                      {` · ${gpsMeta.pings} update${gpsMeta.pings !== 1 ? "s" : ""}`}
                    </div>
                  )}
                  <h2 style={{ margin: "6px 0 2px", fontSize: 20 }}>{route.name}</h2>
                  <div className="help">{driver.name} ({driver.code}) · Vehicle <strong>{vehicle?.reg || "—"}</strong></div>
                  {(() => {
                    const orig = route.origin || driver.origin;
                    const dest = route.destination || driver.destination;
                    if (!orig?.name && !dest?.name) return null;
                    return (
                      <div className="row-wrap" style={{ gap: 8, marginTop: 6 }}>
                        <span className="badge blue">
                          From: {orig?.name || "Start"} → To (End Point): {dest?.name || "Not set"}
                        </span>
                        {dest?.lat != null && dest?.lng != null && (
                          <a
                            href={
                              orig?.lat != null && orig?.lng != null
                                ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${orig.lat},${orig.lng}`)}&destination=${encodeURIComponent(`${dest.lat},${dest.lng}`)}`
                                : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${dest.lat},${dest.lng}`)}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            Open Directions ↗
                          </a>
                        )}
                      </div>
                    );
                  })()}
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
                    <span>Share Continuous Live Location</span>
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
                      const sendCoords = async (lat, lng, sourceLabel) => {
                        lastGpsSentRef.current = Date.now();
                        setState((prev) => ({
                          ...prev,
                          trips: {
                            ...prev.trips,
                            [route.id]: {
                              ...(prev.trips[route.id] || { stopStatuses: {} }),
                              active: true,
                              locationSharing: true,
                              lastLat: lat,
                              lastLng: lng,
                              lastUpdated: Date.now()
                            }
                          }
                        }));
                        if (!offline && backendConnected && getToken("driver")) {
                          try {
                            await driverApi.pingLocation({ lat, lng });
                            addToast(`${sourceLabel} sent live to map!`, "success");
                          } catch (err) {
                            handleDriverError(err, "GPS ping failed.");
                          }
                        } else {
                          enqueueOrRun(`GPS ping ${route.id}`, (prev) => prev, { type: "location", lat, lng });
                        }
                      };

                      if (typeof navigator !== "undefined" && navigator.geolocation) {
                        navigator.geolocation.getCurrentPosition(
                          (pos) => {
                            setGpsStatus("live");
                            setGpsError("");
                            sendCoords(pos.coords.latitude, pos.coords.longitude, "Live GPS location");
                          },
                          (err) => {
                            if (err?.code === 1) {
                              setGpsStatus("denied");
                              setGpsError("Location permission denied. Allow location access in browser settings.");
                            }
                            const nextStop = stops.find((s) => (trip?.stopStatuses?.[s.id]?.status || "pending") === "pending") || stops[0];
                            if (nextStop && Number.isFinite(Number(nextStop.lat)) && Number.isFinite(Number(nextStop.lng))) {
                              sendCoords(
                                Number(nextStop.lat) + (Math.random() - 0.5) * 0.002,
                                Number(nextStop.lng) + (Math.random() - 0.5) * 0.002,
                                "Estimated route location"
                              );
                            } else {
                              addToast("Allow browser location permission so your live GPS pin appears on the map.", "warning");
                            }
                          },
                          { enableHighAccuracy: true, timeout: 10_000, maximumAge: 5_000 }
                        );
                        return;
                      }

                      const nextStop = stops.find((s) => (trip?.stopStatuses?.[s.id]?.status || "pending") === "pending") || stops[0];
                      if (nextStop && Number.isFinite(Number(nextStop.lat)) && Number.isFinite(Number(nextStop.lng))) {
                        sendCoords(Number(nextStop.lat), Number(nextStop.lng), "Estimated route location");
                      } else {
                        addToast("GPS is unavailable in this browser.", "warning");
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
                        <div className="stop-meta">{s.street} · {s.households} homes · Sched {fmtTime12(s.scheduledTime)}</div>
                        {st.note && (
                          <div style={{ fontSize: 12.5, color: st.status === "delayed" ? "var(--amber)" : "var(--info)", marginTop: 4 }}>
                            {st.status === "delayed" ? "Delay: " : "Geofence: "}{st.note}
                          </div>
                        )}
                        {(st.qrCode || st.proofPhoto) && (
                          <div className="row-wrap" style={{ marginTop: 6, gap: 8 }}>
                            {st.qrCode && <span className="badge green" style={{ fontSize: 10.5 }}>QR: {st.qrCode}</span>}
                            {st.proofPhoto && <img src={st.proofPhoto} alt="Stop proof" className="thumb" style={{ width: 42, height: 42 }} />}
                          </div>
                        )}
                        <div className="stop-actions">
                          {st.status !== "completed" ? (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => markDone(s)}><CheckIcon /> Mark Done</button>
                              <button
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setProofForm({ qrCode: "", proofPhoto: null });
                                  setProofTarget(s);
                                }}
                              >
                                <CameraIcon /> Done + Proof
                              </button>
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

      {state.driverTab === "complaints" && (
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Assigned Return Pickups & Complaints</h3>
              <p className="card-sub">
                Instant alerts from Admin when a missed home needs a return pickup.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                if (!backendConnected || !getToken("driver")) return;
                try {
                  const res = await driverApi.getAssignedComplaints();
                  setState((p) => ({ ...p, driverComplaints: res.data || [] }));
                  addToast("Refreshed assigned return pickups.", "success");
                } catch (err) {
                  handleDriverError(err, "Could not refresh complaints.");
                }
              }}
            >
              <RefreshIcon /> Refresh
            </button>
          </div>
          {driverComplaints.length === 0 ? (
            <div className="empty">
              <h4>No return pickups assigned</h4>
              <p>You will receive an instant alert and sound notification here if Admin assigns a missed-home complaint to you.</p>
            </div>
          ) : (
            <div className="stack-sm">
              {driverComplaints.map((cmp) => {
                const isOpen = cmp.status === "Assigned" || cmp.status === "Open";
                const mapsUrl =
                  cmp.lat != null && cmp.lng != null
                    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${cmp.lat},${cmp.lng}`)}`
                    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cmp.areaName || cmp.ward || "")}`;
                return (
                  <div
                    key={cmp.id}
                    className="card compact"
                    style={{
                      background: isOpen ? "rgba(239,68,68,.06)" : "var(--surface-muted)",
                      borderColor: isOpen ? "rgba(239,68,68,.35)" : undefined
                    }}
                  >
                    <div className="between" style={{ flexWrap: "wrap", gap: 6 }}>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <strong className="tabular">{cmp.id}</strong>
                        <span className={`badge ${isOpen ? "red" : "green"}`}>{cmp.status}</span>
                        <span className="badge gray">{cmp.issueType}</span>
                        <span style={{ fontWeight: 700 }}>{cmp.areaName || cmp.ward}</span>
                      </div>
                      <span className="help">{fmtAgo(cmp.updatedAt || cmp.createdAt, nowMs)}</span>
                    </div>
                    <p style={{ margin: "6px 0 4px", fontSize: 13.5 }}>{cmp.description}</p>
                    {cmp.adminNote && (
                      <div className="help" style={{ color: "var(--primary)", fontWeight: 600 }}>
                        Note: {cmp.adminNote}
                      </div>
                    )}
                    <div className="row-wrap" style={{ gap: 8, marginTop: 8 }}>
                      {cmp.phone && (
                        <a href={`tel:${cmp.phone}`} className="btn btn-secondary btn-sm">
                          Call {cmp.phone}
                        </a>
                      )}
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm"
                      >
                        <PinIcon /> Directions ↗
                      </a>
                      {isOpen && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleResolveAssignedComplaint(cmp)}
                        >
                          <CheckIcon /> Mark Picked Up (Resolved)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {delayTarget && (
        <Modal title={`Report Delay · ${delayTarget.name}`} onClose={() => setDelayTarget(null)}>
          <form className="stack-sm" onSubmit={handleSaveDelay}>
            <div className="field">
              <label>Quick Note (optional — AI suggests reason & delay)</label>
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input"
                  placeholder="e.g. punctured tyre, heavy rain, road digging..."
                  value={aiDelayNote}
                  onChange={(e) => setAiDelayNote(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!backendConnected || !aiDelayNote.trim()}
                  onClick={async () => {
                    try {
                      const res = await aiApi.driverSuggestDelay(aiDelayNote.trim());
                      if (res.data?.reason) setDelayReason(res.data.reason);
                      if (res.data?.delayMinutes) setDelayMinutes(res.data.delayMinutes);
                      addToast(`AI suggested: ${res.data.reason} (+${res.data.delayMinutes}m)`, "success");
                    } catch (err) {
                      addToast(err.message || "AI suggestion unavailable.", "warning");
                    }
                  }}
                >
                  ✨ Suggest
                </button>
              </div>
            </div>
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

      {proofTarget && (
        <Modal title={`Proof of Collection · ${proofTarget.name}`} onClose={() => setProofTarget(null)}>
          <form
            className="stack-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              await markDone(proofTarget, proofForm);
              setProofTarget(null);
            }}
          >
            <div className="field">
              <label>Stop QR Code (optional)</label>
              <input
                className="input tabular"
                placeholder="Scan or type QR code e.g. STOP-A14"
                value={proofForm.qrCode}
                onChange={(e) => setProofForm((f) => ({ ...f, qrCode: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Collection Proof Photo (optional)</label>
              <label className="photo-drop">
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const url = await compressImageFile(e.target.files?.[0]);
                    setProofForm((f) => ({ ...f, proofPhoto: url }));
                  }}
                />
                {proofForm.proofPhoto ? (
                  <img src={proofForm.proofPhoto} className="thumb-lg" alt="Proof preview" />
                ) : (
                  <>
                    <CameraIcon />
                    <div style={{ fontWeight: 600, fontSize: 13, marginTop: 3 }}>Take or upload proof photo</div>
                  </>
                )}
              </label>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Complete Stop with Proof</button>
          </form>
        </Modal>
      )}

      {showBlockModal && (
        <Modal title="Report Blocked Road" onClose={() => setShowBlockModal(false)}>
          <form className="stack-sm" onSubmit={handleSaveBlockReport}>
            <div className="grid-2">
              <div className="field">
                <label>Nearest Stop</label>
                <select className="select" value={blockForm.areaId} onChange={(e) => setBlockForm((f) => ({ ...f, areaId: e.target.value }))}>
                  <option value="">General route area</option>
                  {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Severity</label>
                <select className="select" value={blockForm.severity} onChange={(e) => setBlockForm((f) => ({ ...f, severity: e.target.value }))}>
                  <option value="Low">Low — Passable slowly</option>
                  <option value="Medium">Medium — Detour needed</option>
                  <option value="High">High — Completely blocked</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label>Reason / Landmark</label>
              <textarea
                className="textarea"
                required
                placeholder="e.g. Fallen tree, waterlogging, road digging..."
                value={blockForm.reason}
                onChange={(e) => setBlockForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </div>
            <div className="field">
              <label>Photo (optional)</label>
              <label className="photo-drop">
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const url = await compressImageFile(e.target.files?.[0]);
                    setBlockForm((f) => ({ ...f, photo: url }));
                  }}
                />
                {blockForm.photo ? <img src={blockForm.photo} className="thumb-lg" alt="Blocked road preview" /> : <><CameraIcon /><div style={{ fontWeight: 600, fontSize: 13, marginTop: 3 }}>Upload photo</div></>}
              </label>
            </div>
            <button type="submit" className="btn btn-amber btn-lg">Publish Road Block Alert</button>
          </form>
        </Modal>
      )}

      {showProfileModal && (
        <Modal title="Driver Profile & Change PIN" onClose={() => setShowProfileModal(false)}>
          <form className="stack-sm" onSubmit={handleSaveProfile}>
            <div className="field">
              <label>Full Name</label>
              <input className="input" value={profileForm.name} onChange={(e) => setProfileForm((f) => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="field">
              <label>Mobile Number</label>
              <input className="input tabular" value={profileForm.phone} onChange={(e) => setProfileForm((f) => ({ ...f, phone: e.target.value }))} required />
            </div>
            <div className="divider" style={{ margin: "4px 0" }} />
            <div className="help">Leave PIN fields blank to keep your current PIN.</div>
            <div className="grid-2">
              <div className="field">
                <label>Current PIN</label>
                <input type="password" maxLength={8} className="input tabular" value={profileForm.currentPin} onChange={(e) => setProfileForm((f) => ({ ...f, currentPin: e.target.value }))} />
              </div>
              <div className="field">
                <label>New PIN (4–8 chars)</label>
                <input type="password" maxLength={8} className="input tabular" value={profileForm.newPin} onChange={(e) => setProfileForm((f) => ({ ...f, newPin: e.target.value }))} />
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-lg">Save Changes</button>
          </form>
        </Modal>
      )}
    </>
  );
}
