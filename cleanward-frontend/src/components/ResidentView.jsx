import React, { useEffect, useRef, useState } from "react";
import {
  AlertIcon, BellIcon, CalendarIcon, CameraIcon, DumpIcon, InstallIcon, MegaphoneIcon, PinIcon,
  PlusIcon, RefreshIcon, StarIcon, SwapIcon, ThumbDownIcon, ThumbUpIcon, TruckIcon
} from "./Icons.jsx";
import Modal from "./Modal.jsx";
import WardMap from "./WardMap.jsx";
import WasteGuideTab from "./WasteGuideTab.jsx";
import { t } from "../data/i18n.js";
import {
  SLA_HOURS, appendAudit, compressImageFile, defaultWeek, fmtAgo, fmtClock, fmtClockSec, fmtTime12,
  getComplaintSla, getRouteStops, nextCodeId, predictArrival, sortComplaintsBySla, todayISO
} from "../data/seedData.js";
import { aiApi, publicApi, residentApi } from "../lib/api.js";

const RATING_FLAGS = ["On time", "Missed", "Incomplete pickup", "Spilled waste", "Polite crew"];

export default function ResidentView({
  state,
  setState,
  nowMs,
  lang = "en",
  onRefresh,
  onToggleAutoLive,
  onInstallApp,
  canInstallPrompt,
  isInstalled,
  backendConnected,
  addToast
}) {
  const [complaintFilter, setComplaintFilter] = useState("All");
  const lastStopsAlertDayRef = useRef("");
  const lastEveningAlertDayRef = useRef("");
  const [showComplaintModal, setShowComplaintModal] = useState(false);
  const [showPushModal, setShowPushModal] = useState(false);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [aiPreview, setAiPreview] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);

  const [cForm, setCForm] = useState({
    areaId: state.selectedAreaId,
    routeId: "",
    areaName: "",
    phone: state.session?.residentPhone || "",
    date: todayISO(),
    issueType: "Missed pickup",
    description: "",
    photo: null
  });

  const [oForm, setOForm] = useState({
    areaId: state.selectedAreaId,
    category: "Overflowing bin",
    severity: "Medium",
    description: "",
    gps: null,
    photo: null
  });

  const [rForm, setRForm] = useState({
    areaId: state.selectedAreaId,
    stars: 5,
    flags: ["On time"],
    comment: ""
  });

  const area = state.areas.find((a) => a.id === state.selectedAreaId) || state.areas[0] || null;

  useEffect(() => {
    if (!area?.id) return;
    setOForm((f) => (f.areaId && state.areas.some((a) => a.id === f.areaId) ? f : { ...f, areaId: area.id }));
    setRForm((f) => (f.areaId && state.areas.some((a) => a.id === f.areaId) ? f : { ...f, areaId: area.id }));
  }, [area?.id, state.areas]);
  const route = area ? state.routes.find((r) => r.id === area.routeId) : null;
  const vehicle = route ? state.vehicles.find((v) => v.id === route.vehicleId) : null;
  const driver = route ? state.drivers.find((d) => d.id === route.driverId) : null;
  const trip = area ? state.trips[area.routeId] : null;
  const eta = area ? predictArrival(state, area, nowMs) : null;
  const stops = area ? getRouteStops(state.areas, area.routeId) : [];
  const wardNotices = state.notices.filter(
    (n) => n.active && (n.ward === "All Wards" || (area && n.ward === area.ward))
  );

  // Trigger browser/in-app alerts for 1-2 stops away & evening pickup reminder (deduped per day)
  useEffect(() => {
    if (!area || !state.pushPrefs?.enabled) return;
    const today = todayISO();

    if (
      state.pushPrefs.stopsAwayAlert &&
      eta &&
      eta.state === "live" &&
      eta.stopsAway > 0 &&
      eta.stopsAway <= 2 &&
      lastStopsAlertDayRef.current !== `${today}-${area.id}`
    ) {
      lastStopsAlertDayRef.current = `${today}-${area.id}`;
      const msg = `${vehicle?.reg || "Collection truck"} is ${eta.stopsAway} stop(s) away from ${area.name}!`;
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("CleanWard: Truck Almost Here!", { body: msg, icon: "/icon.svg" });
        } catch {
          // ignore
        }
      }
      addToast(msg, "success");
    }

    if (
      state.pushPrefs.eveningReminder &&
      state.pushPrefs.eveningReminderTime &&
      lastEveningAlertDayRef.current !== `${today}-${area.id}`
    ) {
      const now = new Date(nowMs);
      const [hh, mm] = String(state.pushPrefs.eveningReminderTime).split(":").map(Number);
      if (Number.isFinite(hh) && Number.isFinite(mm) && now.getHours() === hh && now.getMinutes() >= mm && now.getMinutes() <= mm + 5) {
        lastEveningAlertDayRef.current = `${today}-${area.id}`;
        const msg = `Evening reminder: Keep segregated waste ready for tomorrow's pickup at ${fmtTime12(area.scheduledTime)} (${area.name}).`;
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          try {
            new Notification("CleanWard: Tomorrow's Pickup Reminder", { body: msg, icon: "/icon.svg" });
          } catch {
            // ignore
          }
        }
        addToast(msg, "success");
      }
    }
  }, [area, eta, nowMs, state.pushPrefs, vehicle?.reg, addToast]);

  const tabs = [
    { id: "today", label: t(lang, "tabToday"), icon: <TruckIcon /> },
    { id: "schedule", label: t(lang, "tabSchedule"), icon: <CalendarIcon /> },
    { id: "complaints", label: t(lang, "tabComplaints"), icon: <AlertIcon />, count: state.complaints.length },
    { id: "overflow", label: t(lang, "tabOverflow"), icon: <DumpIcon /> },
    { id: "guide", label: t(lang, "tabGuide"), icon: <CalendarIcon /> },
    { id: "rate", label: t(lang, "tabRate"), icon: <StarIcon /> }
  ];

  const openComplaintFlow = () => {
    const defaultRouteId = state.routes?.[0]?.id || "";
    const defaultRoute = state.routes?.[0] || null;
    setAiPreview(null);
    setCForm((f) => ({
      ...f,
      areaId: area?.id || "",
      routeId: f.routeId || defaultRouteId,
      areaName: area ? "" : (f.areaName || defaultRoute?.ward || defaultRoute?.name || ""),
      phone: f.phone || state.session?.residentPhone || ""
    }));
    setShowComplaintModal(true);
  };

  const handleAiClassifyComplaint = async () => {
    const desc = cForm.description.trim();
    if (desc.length < 4) {
      addToast("Type a short description first so AI can classify it.", "warning");
      return;
    }
    setAiBusy(true);
    try {
      const selectedRoute = cForm.routeId
        ? state.routes.find((r) => r.id === cForm.routeId)
        : state.routes?.[0] || null;
      const res = await aiApi.classifyComplaint({
        description: desc,
        issueType: cForm.issueType,
        areaId: area ? (cForm.areaId || area.id) : "",
        routeId: area ? "" : (cForm.routeId || selectedRoute?.id || ""),
        ward: area ? area.ward : (selectedRoute?.ward || cForm.areaName.trim() || "")
      });
      const data = res.data;
      setAiPreview(data);
      if (data?.suggestedIssueType) {
        setCForm((f) => ({ ...f, issueType: data.suggestedIssueType }));
      }
      addToast(`AI classified as "${data.suggestedIssueType}" (${data.priority} priority).`, "success");
    } catch (err) {
      addToast(err.message || "AI classification unavailable right now.", "warning");
    } finally {
      setAiBusy(false);
    }
  };

  const handleSubmitComplaint = async (e) => {
    e.preventDefault();
    const selectedRoute = cForm.routeId
      ? state.routes.find((r) => r.id === cForm.routeId)
      : state.routes?.[0] || null;
    const rawDigits = String(cForm.phone || "").replace(/\D/g, "");
    if (rawDigits.length > 0 && rawDigits.length < 10) {
      addToast("Please enter a valid 10-digit mobile number or leave it blank.", "warning");
      return;
    }
    const cleanPhone = rawDigits.length > 10 ? rawDigits.slice(-10) : rawDigits;
    const payload = {
      areaId: area ? (cForm.areaId || area.id) : "",
      routeId: area ? "" : (cForm.routeId || selectedRoute?.id || ""),
      areaName: area
        ? ""
        : (cForm.areaName.trim() || selectedRoute?.ward || selectedRoute?.name || ""),
      ward: area ? area.ward : (selectedRoute?.ward || cForm.areaName.trim() || ""),
      phone: cleanPhone || undefined,
      date: cForm.date,
      issueType: cForm.issueType,
      description: cForm.description.trim(),
      photo: cForm.photo
    };

    if (!payload.areaId && !payload.routeId && !payload.areaName) {
      addToast("Please select a route/area or enter your location.", "warning");
      return;
    }
    if (payload.description.length < 5) {
      addToast("Please enter a description of at least 5 characters.", "warning");
      return;
    }

    if (backendConnected) {
      try {
        const res = await residentApi.createComplaint(payload);
        const created = res.data;
        setState((prev) => ({
          ...prev,
          residentTab: "complaints",
          session: cleanPhone ? { ...prev.session, residentPhone: cleanPhone } : prev.session,
          complaints: [created, ...prev.complaints.filter((c) => c.id !== created.id)]
        }));
        setCForm({
          areaId: area?.id || "",
          routeId: selectedRoute?.id || "",
          areaName: "",
          phone: cleanPhone || "",
          date: todayISO(),
          issueType: "Missed pickup",
          description: "",
          photo: null
        });
        setShowComplaintModal(false);
        setAiPreview(null);
        addToast(`Complaint ${created.id} submitted! ${created.status === "Assigned" ? `AI auto-assigned to ${created.assignedTo}.` : `${created.slaHours || 48}h SLA timer started.`}`, "success");
      } catch (err) {
        addToast(err.message || "Could not submit complaint.", "danger");
      }
      return;
    }
    const id = nextCodeId(state.complaints, "CMP", 2043);
    const targetArea = payload.areaId ? state.areas.find((a) => a.id === payload.areaId) : null;
    const newItem = {
      id,
      areaId: payload.areaId,
      routeId: payload.routeId,
      areaName: targetArea ? `${targetArea.ward} · ${targetArea.name}` : payload.areaName,
      ward: targetArea?.ward || payload.ward || "General",
      phone: cleanPhone,
      phoneMasked: cleanPhone ? `****${cleanPhone.slice(-4)}` : "",
      date: payload.date,
      issueType: payload.issueType,
      description: payload.description,
      photo: payload.photo,
      status: "Open",
      assignedTo: "",
      adminNote: "",
      rejectReason: "",
      slaHours: SLA_HOURS,
      escalated: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    setState((prev) => ({
      ...prev,
      residentTab: "complaints",
      session: cleanPhone ? { ...prev.session, residentPhone: cleanPhone } : prev.session,
      complaints: [newItem, ...prev.complaints],
      auditLog: appendAudit(prev, {
        actor: cleanPhone ? `Resident · ****${cleanPhone.slice(-4)}` : "Resident",
        role: "resident",
        category: "Complaint",
        target: id,
        detail: `Filed ${cForm.issueType} (${newItem.areaName} · ${SLA_HOURS}h SLA started)`
      })
    }));
    setCForm({
      areaId: area?.id || "",
      routeId: selectedRoute?.id || "",
      areaName: "",
      phone: cleanPhone || "",
      date: todayISO(),
      issueType: "Missed pickup",
      description: "",
      photo: null
    });
    setShowComplaintModal(false);
    addToast(`Complaint ${id} submitted! 48h SLA timer started.`, "success");
  };

  const handlePickupConfirm = async (answer) => {
    if (backendConnected) {
      try {
        const res = await residentApi.submitPickupConfirmation({
          areaId: area.id,
          answer,
          date: todayISO()
        });
        const entry = res.data;
        setState((prev) => ({
          ...prev,
          pickupConfirmations: [
            entry,
            ...(prev.pickupConfirmations || []).filter((pc) => !(pc.areaId === area.id && pc.date === todayISO()))
          ]
        }));
        if (answer === "yes") {
          addToast("Thanks! Pickup confirmed for your street.", "success");
        } else {
          addToast(
            entry.mismatch
              ? "Mismatch flagged to Ward Admin! You can also file a formal complaint."
              : "Marked as missed — tap Report Missed Pickup to add details.",
            "warning"
          );
        }
      } catch (err) {
        addToast(err.message || "Could not save pickup confirmation.", "danger");
      }
      return;
    }
    const driverStatus = trip?.stopStatuses?.[area.id]?.status || "pending";
    const mismatch = answer === "no" && driverStatus === "completed";
    const entry = {
      id: nextCodeId(state.pickupConfirmations, "PC", 104),
      areaId: area.id,
      date: todayISO(),
      answer,
      driverStatus,
      mismatch,
      createdAt: Date.now()
    };
    setState((prev) => ({
      ...prev,
      pickupConfirmations: [
        entry,
        ...(prev.pickupConfirmations || []).filter((pc) => !(pc.areaId === area.id && pc.date === todayISO()))
      ],
      auditLog: mismatch
        ? appendAudit(prev, {
            actor: "Resident Pickup Check",
            role: "resident",
            category: "Complaint",
            target: `${area.name}`,
            detail: "Flagged missed pickup despite driver 'Done' mark (mismatch alerted to Admin)"
          })
        : prev.auditLog
    }));
    if (answer === "yes") {
      addToast("Thanks! Pickup confirmed for your street.", "success");
    } else {
      addToast(
        mismatch
          ? "Mismatch flagged to Ward Admin! You can also file a formal complaint."
          : "Marked as missed — tap Report Missed Pickup to add details.",
        "warning"
      );
    }
  };

  const handleEnablePush = async () => {
    let status = "granted";
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        status = await Notification.requestPermission().catch(() => "denied");
      } else {
        status = Notification.permission;
      }
    }
    const nextEnabled = !state.pushPrefs.enabled;
    const nextPrefs = { ...state.pushPrefs, enabled: nextEnabled };
    setState((prev) => ({
      ...prev,
      pushPrefs: nextPrefs
    }));
    if (backendConnected) {
      residentApi.subscribePush({
        endpoint: `web-local://${area.id}`,
        areaId: area.id,
        enabled: nextEnabled,
        arrival: nextPrefs.arrival,
        delay: nextPrefs.delay,
        holiday: nextPrefs.holiday,
        stopsAwayAlert: nextPrefs.stopsAwayAlert,
        eveningReminder: nextPrefs.eveningReminder,
        eveningReminderTime: nextPrefs.eveningReminderTime
      }).catch(() => {});
    }
    if (nextEnabled) {
      addToast(
        status === "granted"
          ? "Push alerts enabled for arrival & delay notices!"
          : "In-app push alerts enabled (browser notifications blocked or unavailable).",
        "success"
      );
    } else {
      addToast("Push alerts paused.");
    }
  };

  const handleSendTestAlert = async () => {
    const msg = `CleanWard: ${vehicle?.reg || "Truck"} is approaching ${area.name} (${eta.window}).`;
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("CleanWard Arrival Alert", { body: msg, icon: "/icon.svg" });
      } catch {
        // fallback toast below
      }
    }
    if (backendConnected) {
      residentApi.testPush(area.id).catch(() => {});
    }
    addToast(`Push preview: ${msg}`, "success");
  };

  const handleInstallClick = async () => {
    if (canInstallPrompt) {
      const ok = await onInstallApp();
      if (!ok) setShowInstallModal(true);
    } else {
      setShowInstallModal(true);
    }
  };

  const handleCaptureGps = () => {
    const target = state.areas.find((a) => a.id === oForm.areaId) || area;
    const useFallback = (msg) => {
      if (!target) {
        addToast("GPS unavailable and no collection area is configured yet.", "warning");
        return;
      }
      const gps = {
        lat: Number(target.lat) + (Math.random() - 0.5) * 0.0022,
        lng: Number(target.lng) + (Math.random() - 0.5) * 0.0022
      };
      setOForm((f) => ({ ...f, gps }));
      addToast(msg, "warning");
    };
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setOForm((f) => ({
            ...f,
            gps: { lat: pos.coords.latitude, lng: pos.coords.longitude }
          }));
          addToast("Live GPS location captured!", "success");
        },
        () => useFallback("GPS permission denied — pinned near selected area."),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
      );
    } else {
      useFallback("GPS unavailable — pinned near selected area.");
    }
  };

  const handleSubmitOverflow = async (e) => {
    e.preventDefault();
    const target = state.areas.find((a) => a.id === oForm.areaId) || area;
    if (!target) {
      addToast("No collection area is configured yet. Please use File Complaint instead.", "warning");
      return;
    }
    const gps = oForm.gps || { lat: target.lat, lng: target.lng };
    if (backendConnected) {
      try {
        const res = await residentApi.createOverflowReport({
          areaId: target.id,
          category: oForm.category,
          severity: oForm.severity,
          description: oForm.description.trim(),
          lat: gps.lat,
          lng: gps.lng,
          photo: oForm.photo,
          reporterPhone: state.session?.residentPhone || undefined
        });
        const created = res.data;
        setState((prev) => ({
          ...prev,
          overflowReports: [created, ...prev.overflowReports.filter((r) => r.id !== created.id)]
        }));
        setOForm({ areaId: area?.id || "", category: "Overflowing bin", severity: "Medium", description: "", gps: null, photo: null });
        addToast(`Overflow report ${created.id} posted anonymously.`, "success");
      } catch (err) {
        addToast(err.message || "Could not post overflow report.", "danger");
      }
      return;
    }
    const id = nextCodeId(state.overflowReports, "OVF", 310);
    setState((prev) => ({
      ...prev,
      overflowReports: [
        {
          id,
          areaId: target.id,
          category: oForm.category,
          severity: oForm.severity,
          description: oForm.description.trim(),
          lat: gps.lat,
          lng: gps.lng,
          photo: oForm.photo,
          status: "Open",
          confirmations: 1,
          createdAt: Date.now()
        },
        ...prev.overflowReports
      ]
    }));
    setOForm({ areaId: area?.id || "", category: "Overflowing bin", severity: "Medium", description: "", gps: null, photo: null });
    addToast(`Overflow report ${id} posted anonymously.`, "success");
  };

  const handleConfirmOverflow = async (id) => {
    if (backendConnected) {
      try {
        const res = await residentApi.confirmOverflowReport(id);
        setState((prev) => ({
          ...prev,
          overflowReports: prev.overflowReports.map((r) => (r.id === id ? res.data : r))
        }));
        addToast(`Confirmed ${id} — helps prevent duplicate dispatches.`);
      } catch (err) {
        addToast(err.message || "Could not confirm report.", "danger");
      }
      return;
    }
    setState((prev) => ({
      ...prev,
      overflowReports: prev.overflowReports.map((r) =>
        r.id === id ? { ...r, confirmations: r.confirmations + 1 } : r
      )
    }));
    addToast(`Confirmed ${id} — helps prevent duplicate dispatches.`);
  };

  const handleSubmitRating = async (e) => {
    e.preventDefault();
    if (backendConnected) {
      try {
        const res = await residentApi.createRating({
          areaId: rForm.areaId,
          stars: rForm.stars,
          flags: rForm.flags,
          comment: rForm.comment.trim()
        });
        const created = res.data;
        setState((prev) => ({
          ...prev,
          ratings: [created, ...prev.ratings.filter((x) => x.id !== created.id)]
        }));
        setRForm((f) => ({ ...f, comment: "" }));
        addToast("Thank you! Your collection rating was recorded.", "success");
      } catch (err) {
        addToast(err.message || "Could not submit rating.", "danger");
      }
      return;
    }
    setState((prev) => ({
      ...prev,
      ratings: [
        {
          id: `rt-${Date.now()}`,
          areaId: rForm.areaId,
          stars: rForm.stars,
          flags: rForm.flags,
          comment: rForm.comment.trim(),
          createdAt: Date.now()
        },
        ...prev.ratings
      ]
    }));
    setRForm((f) => ({ ...f, comment: "" }));
    addToast("Thank you! Your collection rating was recorded.", "success");
  };

  const toggleFlag = (flag) => {
    setRForm((f) => ({
      ...f,
      flags: f.flags.includes(flag) ? f.flags.filter((x) => x !== flag) : [...f.flags, flag]
    }));
  };

  const heroClass =
    eta?.state === "delayed"
      ? "delayed"
      : eta?.state === "completed"
      ? "completed"
      : eta?.state === "stale"
      ? "stale"
      : "";

  const filteredComplaints = sortComplaintsBySla(
    state.complaints.filter((c) => {
      if (complaintFilter === "All") return true;
      if (complaintFilter === "Overdue") return getComplaintSla(c, nowMs).overdue;
      return c.status === complaintFilter;
    }),
    nowMs
  );
  const myTodayConfirmation = area
    ? (state.pickupConfirmations || []).find(
        (pc) => pc.areaId === area.id && pc.date === todayISO()
      )
    : null;
  const stopStateForArea = (area && trip?.stopStatuses?.[area.id]) || { status: "pending" };
  const areaCompleted = stopStateForArea.status === "completed";
  const week = area ? (state.weeklySchedule[area.id] || defaultWeek(area.scheduledTime)) : [];
  const avgRating = state.ratings.length
    ? (state.ratings.reduce((s, r) => s + r.stars, 0) / state.ratings.length).toFixed(1)
    : "—";

  const openAdminPortal = () => {
    if (typeof window !== "undefined") {
      window.history.pushState({}, "", "/admin");
    }
    setState((p) => ({ ...p, role: "admin" }));
  };

  return (
    <>
      <div className="subnav-wrap">
        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`tab-btn ${state.residentTab === t.id ? "active" : ""}`}
              onClick={() => setState((p) => ({ ...p, residentTab: t.id }))}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.count != null && <span className="tab-count">{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="row-wrap">
          <button className="btn btn-secondary btn-sm" onClick={onToggleAutoLive}>
            {state.autoLive ? "Pause Live" : "Resume Live"}
          </button>
          <span className="badge green">Public Access · No OTP</span>
        </div>
      </div>

      {area && (
        <div className="area-picker">
          <div className="area-picker-left">
            <div className="pin-icon"><PinIcon /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", letterSpacing: ".04em" }}>
                Your Collection Area
              </div>
              <select
                className="select"
                style={{ border: 0, padding: "2px 0", fontWeight: 700, fontSize: 15, minHeight: "auto", background: "transparent" }}
                value={area.id}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setState((p) => ({ ...p, selectedAreaId: nextId }));
                  if (backendConnected) {
                    publicApi.areaSchedule(nextId).then((res) => {
                      if (res.data?.weeklySchedule) {
                        setState((p) => ({
                          ...p,
                          weeklySchedule: { ...p.weeklySchedule, [nextId]: res.data.weeklySchedule }
                        }));
                      }
                    }).catch(() => {});
                  }
                }}
                aria-label="Select your area"
              >
                {state.areas.map((a) => (
                  <option key={a.id} value={a.id}>{a.ward} — {a.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="row-wrap">
            <span className="badge blue">{route?.name || "Unassigned"}</span>
            <span className="badge gray tabular">Sched {fmtTime12(area.scheduledTime)}</span>
          </div>
        </div>
      )}

      {wardNotices.length > 0 && (
        <div className="stack-sm" style={{ marginBottom: 16 }}>
          {wardNotices.map((n) => (
            <div key={n.id} className={`notice ${n.type === "holiday" ? "holiday" : n.type === "alert" ? "alert" : ""}`}>
              <div style={{ flexShrink: 0, marginTop: 1 }}>
                {n.type === "holiday" ? <CalendarIcon /> : <MegaphoneIcon />}
              </div>
              <div style={{ flex: 1 }}>
                <strong>{n.title}</strong>
                <p>{n.message}</p>
              </div>
              <span className={`badge ${n.type === "holiday" ? "blue" : "amber"}`}>{n.ward}</span>
            </div>
          ))}
        </div>
      )}

      {state.residentTab === "today" && !area && (
        <div className="stack">
          <div className="card">
            <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
              <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
                <span className="badge amber" style={{ padding: "8px 10px" }}><TruckIcon size={18} /></span>
                <div>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    {(state.routes || []).length > 0
                      ? "Routes Created — Collection Stops Pending"
                      : "Live Map Ready — Collection Areas Pending"}
                  </h3>
                  <p className="card-sub" style={{ marginTop: 4 }}>
                    {(state.routes || []).length > 0
                      ? "Your municipality has registered the route(s) below. You can file a complaint, report overflow, or explore the map right now. Once stops are pinned in Admin → Areas & Setup, live street-level ETAs appear here."
                      : "Explore the overall map, file a complaint, or check the waste guide right away. Once routes and stops are added at /admin, live truck ETAs appear here."}
                  </p>
                </div>
              </div>
              <div className="row-wrap" style={{ gap: 8 }}>
                <button type="button" className="btn btn-danger-soft btn-sm" onClick={openComplaintFlow}>
                  <AlertIcon /> File Complaint
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={openAdminPortal}>
                  Open Admin Portal
                </button>
              </div>
            </div>
          </div>

          {(state.routes || []).length > 0 && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Configured Collection Routes</h3>
                  <p className="card-sub">
                    {state.routes.length} route{state.routes.length !== 1 ? "s" : ""} registered · Add stops to enable live ETA tracking
                  </p>
                </div>
              </div>
              <div className="grid-2">
                {state.routes.map((r) => {
                  const veh = (state.vehicles || []).find((v) => v.id === r.vehicleId);
                  const drv = (state.drivers || []).find((d) => d.id === r.driverId);
                  const tr = state.trips?.[r.id];
                  const hierarchy = [r.stateName, r.district, r.taluk, r.wardNumber, r.locality]
                    .filter(Boolean)
                    .join(" › ");
                  return (
                    <div key={r.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                      <div className="between">
                        <strong>{r.name}</strong>
                        <span className={`badge ${tr?.active ? "green" : "gray"}`}>
                          {tr?.active ? "Live Trip" : "Scheduled"}
                        </span>
                      </div>
                      <div className="help" style={{ marginTop: 4 }}>{hierarchy || r.ward || "Area not specified"}</div>
                      {(r.origin?.name || r.destination?.name) && (
                        <div className="help" style={{ marginTop: 4, fontWeight: 700, color: "var(--primary)" }}>
                          Path: {r.origin?.name || "Start"} → {r.destination?.name || "End"}
                        </div>
                      )}
                      <div className="help tabular" style={{ marginTop: 6 }}>
                        Start: <strong>{r.startScheduled || "—"}</strong>
                        {veh ? <> · Vehicle: <strong>{veh.reg}</strong></> : null}
                        {drv ? <> · Driver: <strong>{drv.name}</strong></> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <WardMap
            state={state}
            showOverflow
            sizeClass="tall"
            title="Overall Collection Map"
            nowMs={nowMs}
            onRefresh={onRefresh}
          />
        </div>
      )}

      {state.residentTab === "today" && area && (
        <div className="grid-asymmetric">
          <div className="stack">
            <section className={`eta-hero ${heroClass}`}>
              <div className="between" style={{ position: "relative", zIndex: 1, flexWrap: "wrap" }}>
                <div className="eta-eyebrow">
                  <span className={`dot ${eta.state === "live" ? "pulse" : ""}`} />
                  {eta.label}
                </div>
                <span style={{ fontSize: 11.5, background: "rgba(255,255,255,.18)", padding: "3px 9px", borderRadius: 999, fontWeight: 600 }}>
                  {eta.confidence}
                </span>
              </div>
              <div className="eta-time tabular">{eta.window}</div>
              <p className="eta-sub">{eta.sub}</p>
              {eta.delayReason && (
                <p style={{ fontSize: 12.5, margin: "6px 0 0", opacity: 0.9 }}>Reason: {eta.delayReason}</p>
              )}
              <div className="eta-meta-grid">
                <div className="eta-stat">
                  <div className="eta-stat-label">Vehicle</div>
                  <div className="eta-stat-val tabular">{vehicle?.reg || "—"}{vehicle?.backupFor ? " *" : ""}</div>
                </div>
                <div className="eta-stat">
                  <div className="eta-stat-label">Route Progress</div>
                  <div className="eta-stat-val tabular">{eta.completedCount} / {eta.totalStops} stops</div>
                </div>
                <div className="eta-stat">
                  <div className="eta-stat-label">Last Updated</div>
                  <div className="eta-stat-val tabular">{fmtAgo(trip?.lastUpdated, nowMs)}</div>
                </div>
              </div>
              <div className="hero-progress"><div style={{ width: `${eta.pct}%` }} /></div>
              <div className="row-wrap" style={{ marginTop: 14, position: "relative", zIndex: 1 }}>
                <button className="btn btn-white btn-sm" onClick={openComplaintFlow}>
                  <AlertIcon /> Report Missed Pickup
                </button>
                <button className="btn btn-sm" style={{ background: "rgba(255,255,255,.18)", color: "#fff" }} onClick={onRefresh}>
                  <RefreshIcon /> Check Now
                </button>
              </div>
            </section>

            {vehicle?.backupFor && (
              <div className="notice success">
                <div><SwapIcon /></div>
                <div>
                  <strong>Backup Vehicle Active</strong>
                  <p>Route reassigned to {vehicle.reg} ({vehicle.type}) after a breakdown.</p>
                </div>
              </div>
            )}

            <div className={`card compact pickup-confirm-card ${myTodayConfirmation?.mismatch ? "mismatch" : ""}`}>
              <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div className="row-wrap">
                    <strong style={{ fontSize: 14 }}>Was your waste collected today?</strong>
                    {areaCompleted && stopStateForArea.autoCompleted && (
                      <span className="badge blue" style={{ fontSize: 10.5 }}>Geofence passed</span>
                    )}
                  </div>
                  <p className="help" style={{ margin: "3px 0 0" }}>
                    {areaCompleted
                      ? "Your one-tap answer verifies the driver's completion mark and feeds missed-pickup detection."
                      : `Available once the truck passes ${area.name} — you can still tap below if service already passed.`}
                  </p>
                </div>
                {myTodayConfirmation ? (
                  <div className="row-wrap">
                    <span className={`badge ${myTodayConfirmation.answer === "yes" ? "green" : "red"}`}>
                      {myTodayConfirmation.answer === "yes" ? "Confirmed: Collected" : "Flagged: Missed"}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => handlePickupConfirm(myTodayConfirmation.answer === "yes" ? "no" : "yes")}
                    >
                      Change
                    </button>
                    {myTodayConfirmation.answer === "no" && (
                      <button className="btn btn-danger-soft btn-sm" onClick={openComplaintFlow}>
                        <AlertIcon /> File Complaint
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="row-wrap">
                    <button className="btn btn-primary btn-sm" onClick={() => handlePickupConfirm("yes")}>
                      <ThumbUpIcon /> Yes, Collected
                    </button>
                    <button className="btn btn-danger-soft btn-sm" onClick={() => handlePickupConfirm("no")}>
                      <ThumbDownIcon /> No, Missed
                    </button>
                  </div>
                )}
              </div>
              {myTodayConfirmation?.mismatch && (
                <div className="notice alert" style={{ marginTop: 10, padding: "8px 12px" }}>
                  <p><strong>Mismatch Detected:</strong> Driver marked this stop Done, but you reported Missed. Ward Admin has been alerted.</p>
                </div>
              )}
            </div>

            <div className="card compact pwa-bar">
              <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
                <div className="row" style={{ gap: 10 }}>
                  <div className="pin-icon" style={{ width: 34, height: 34, borderRadius: 10 }}><BellIcon /></div>
                  <div>
                    <div className="row-wrap">
                      <strong style={{ fontSize: 13.5 }}>Install App & Push Alerts</strong>
                      {state.pushPrefs.enabled && <span className="badge green" style={{ fontSize: 10.5 }}>Alerts On</span>}
                    </div>
                    <div className="help">Get instant browser notifications for arrivals & delays.</div>
                  </div>
                </div>
                <div className="row-wrap">
                  <button className="btn btn-secondary btn-sm" onClick={() => setShowPushModal(true)}>
                    <BellIcon /> {state.pushPrefs.enabled ? "Alert Settings" : "Enable Alerts"}
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={handleInstallClick} disabled={isInstalled}>
                    <InstallIcon /> {isInstalled ? "Installed" : "Install App"}
                  </button>
                </div>
              </div>
            </div>

            <WardMap
              state={state}
              routeId={area.routeId}
              highlightAreaId={area.id}
              title={`${route?.name || "Ward"} — Live Vehicle Tracking`}
              nowMs={nowMs}
              onRefresh={onRefresh}
            />
          </div>

          <div className="stack">
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Route Stop Order</h3>
                  <p className="card-sub">ETA from continuous live GPS + street order</p>
                </div>
                <span className="badge gray tabular">{fmtClockSec(trip?.lastUpdated)}</span>
              </div>
              <div className="stack-sm">
                {stops.map((s) => {
                  const st = trip?.stopStatuses?.[s.id] || { status: "pending" };
                  const isUser = s.id === area.id;
                  const cls =
                    st.status === "completed"
                      ? "completed"
                      : st.status === "delayed"
                      ? "delayed"
                      : s.order === eta.completedCount + 1
                      ? "current"
                      : "";
                  return (
                    <div key={s.id} className={`stop-item ${cls} ${isUser ? "selected-user" : ""}`}>
                      <div className="stop-num">{st.status === "completed" ? "✓" : s.order}</div>
                      <div>
                        <div className="stop-title">
                          {s.name}
                          {isUser && <span className="badge blue" style={{ fontSize: 10.5, padding: "1px 7px" }}>Your Area</span>}
                        </div>
                        <div className="stop-meta">{s.street} · {s.households} homes</div>
                        {st.note && <div style={{ fontSize: 12, color: "var(--amber)", marginTop: 3 }}>Note: {st.note}</div>}
                      </div>
                      <div className="stop-side" style={{ textAlign: "right" }}>
                        <span className={`badge ${st.status === "completed" ? "green" : st.status === "delayed" ? "amber" : "gray"}`}>
                          {st.status === "completed" ? "Done" : st.status === "delayed" ? "Delayed" : "Pending"}
                        </span>
                        <div className="stop-meta tabular" style={{ marginTop: 4 }}>
                          {st.completedAt ? fmtClock(st.completedAt) : `Sched ${s.scheduledTime}`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card compact">
              <div className="between" style={{ marginBottom: 8 }}>
                <div className="card-title" style={{ fontSize: 14 }}>Assigned Crew</div>
                <span className="badge green">Trip {trip?.active ? "Active" : "Standby"}</span>
              </div>
              <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{driver?.name || "TBD"}</div>
                  <div className="help">{vehicle?.reg || "—"} · {vehicle?.type || ""}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setState((p) => ({ ...p, residentTab: "rate" }))}>
                  <StarIcon /> Rate Service
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {state.residentTab === "schedule" && (
        area ? (
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Weekly Collection Timetable</h3>
                <p className="card-sub">{area.ward} · {area.name} ({area.street})</p>
              </div>
              <span className="badge green">Regular Morning Slot</span>
            </div>
            <div className="week-grid">
              {week.map((d) => (
                <div key={d.day} className={`day-cell ${d.status === "Today" ? "today" : d.status === "Cancelled" ? "holiday" : ""}`}>
                  <div className="day-name">{d.day}</div>
                  <div className="day-type">{d.type}</div>
                  <div className="day-time tabular">{d.time !== "—" ? fmtTime12(d.time) : "—"}</div>
                  <div>
                    <span
                      className={`badge ${d.status === "Completed" ? "green" : d.status === "Today" ? "blue" : d.status === "Cancelled" ? "amber" : "gray"}`}
                      style={{ fontSize: 10.5, padding: "2px 6px" }}
                    >
                      {d.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="card empty">
            <CalendarIcon size={28} />
            <h4>No stop schedules mapped yet</h4>
            <p>Once collection stops are added to a route at <code>/admin</code>, the weekly timetable will appear here.</p>
            {(state.routes || []).length > 0 && (
              <div className="help" style={{ marginTop: 8 }}>
                Registered route start time(s):{" "}
                {state.routes.map((r) => `${r.name} (${r.startScheduled || "—"})`).join(" · ")}
              </div>
            )}
          </div>
        )
      )}

      {state.residentTab === "complaints" && (
        <div className="stack">
          <div className="card">
            <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
              <div>
                <h3 className="card-title">Missed-Pickup Complaints</h3>
                <p className="card-sub">No OTP required. Track status: Open → Assigned → Resolved.</p>
              </div>
              <button className="btn btn-primary" onClick={openComplaintFlow}>
                <PlusIcon /> Report Missed Pickup
              </button>
            </div>
            <div className="row-wrap" style={{ marginTop: 14 }}>
              {["All", "Overdue", "Open", "Assigned", "Resolved", "Rejected"].map((f) => (
                <button
                  key={f}
                  className={`chip-toggle ${complaintFilter === f ? "on" : ""}`}
                  onClick={() => setComplaintFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {filteredComplaints.length === 0 ? (
            <div className="card empty">
              <h4>No complaints match "{complaintFilter}"</h4>
              <button className="btn btn-primary btn-sm" onClick={openComplaintFlow}>File Complaint</button>
            </div>
          ) : (
            filteredComplaints.map((c) => {
              const ca = state.areas.find((a) => a.id === c.areaId);
              const stepIdx = c.status === "Open" ? 0 : c.status === "Assigned" ? 1 : c.status === "Resolved" ? 2 : -1;
              const tone = c.status === "Resolved" ? "green" : c.status === "Assigned" ? "blue" : c.status === "Rejected" ? "red" : "amber";
              const sla = getComplaintSla(c, nowMs);
              return (
                <div key={c.id} className="card">
                  <div className="between" style={{ flexWrap: "wrap" }}>
                    <div>
                      <div className="row-wrap">
                        <strong className="tabular">{c.id}</strong>
                        <span className={`badge ${tone}`}>{c.status}</span>
                        <span className="badge gray">{c.issueType}</span>
                        <span className={`badge tabular ${sla.overdue ? "red" : sla.urgent ? "amber" : sla.closed ? (sla.met ? "green" : "red") : "blue"}`}>
                          SLA: {sla.label}
                        </span>
                        {c.aiTriage?.priority && (
                          <span className={`badge ${c.aiTriage.priority === "High" ? "red" : c.aiTriage.priority === "Medium" ? "amber" : "gray"}`} style={{ fontSize: 10.5 }}>
                            AI: {c.aiTriage.priority} Priority
                          </span>
                        )}
                        {c.aiTriage?.autoAssigned && (
                          <span className="badge green" style={{ fontSize: 10.5 }}>
                            AI Auto-Assigned
                          </span>
                        )}
                      </div>
                      <div className="help" style={{ marginTop: 3 }}>
                        {ca ? `${ca.ward} · ${ca.name}` : (c.areaName || c.ward || "General Area")} · Filed {fmtAgo(c.createdAt, nowMs)} · Date {c.date}
                      </div>
                    </div>
                    {c.photo && <img src={c.photo} alt="Complaint evidence" className="thumb" />}
                  </div>
                  <p style={{ margin: "10px 0 0", fontSize: 14 }}>{c.description}</p>
                  {c.assignedTo && <div className="help" style={{ marginTop: 6 }}>Assigned to: <strong>{c.assignedTo}</strong></div>}
                  {c.adminNote && <div className="notice success" style={{ marginTop: 10, padding: "9px 12px" }}><p><strong>Ward Admin Update:</strong> {c.adminNote}</p></div>}
                  {c.rejectReason && <div className="notice alert" style={{ marginTop: 10, padding: "9px 12px" }}><p><strong>Rejection Reason:</strong> {c.rejectReason}</p></div>}
                  {c.status !== "Rejected" && (
                    <div className="stepper">
                      <div className={`step-node ${stepIdx > 0 ? "done" : "active"}`}><span className="step-circle">{stepIdx > 0 ? "✓" : "1"}</span> Open</div>
                      <div className={`step-line ${stepIdx >= 1 ? "done" : ""}`} />
                      <div className={`step-node ${stepIdx > 1 ? "done" : stepIdx === 1 ? "active" : ""}`}><span className="step-circle">{stepIdx > 1 ? "✓" : "2"}</span> Assigned</div>
                      <div className={`step-line ${stepIdx >= 2 ? "done" : ""}`} />
                      <div className={`step-node ${stepIdx === 2 ? "done" : ""}`}><span className="step-circle">{stepIdx === 2 ? "✓" : "3"}</span> Resolved</div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {state.residentTab === "overflow" && (
        <div className="grid-asymmetric">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Report Overflowing Bin / Dumping</h3>
                <p className="card-sub">Attach a photo and GPS location. Reporter identity stays hidden on public reports.</p>
              </div>
            </div>
            <form className="stack-sm" onSubmit={handleSubmitOverflow}>
              <div className="grid-2">
                <div className="field">
                  <label>Locality</label>
                  <select className="select" value={oForm.areaId} onChange={(e) => setOForm((f) => ({ ...f, areaId: e.target.value }))} disabled={state.areas.length === 0}>
                    {state.areas.length === 0 ? (
                      <option value="">No areas configured yet</option>
                    ) : (
                      state.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)
                    )}
                  </select>
                </div>
                <div className="field">
                  <label>Category</label>
                  <select className="select" value={oForm.category} onChange={(e) => setOForm((f) => ({ ...f, category: e.target.value }))}>
                    <option>Overflowing bin</option>
                    <option>Roadside dumping</option>
                    <option>Construction debris</option>
                    <option>Mixed waste pile</option>
                    <option>Dead animal / hazard</option>
                    <option>Other</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Severity</label>
                <select className="select" value={oForm.severity} onChange={(e) => setOForm((f) => ({ ...f, severity: e.target.value }))}>
                  <option value="Medium">Medium — Same-day clearing</option>
                  <option value="High">High — Blocking road / health risk</option>
                  <option value="Low">Low — Minor accumulation</option>
                </select>
              </div>
              <div className="field">
                <label>Description</label>
                <textarea className="textarea" required minLength={4} value={oForm.description} onChange={(e) => setOForm((f) => ({ ...f, description: e.target.value }))} placeholder="Describe landmark or bin status..." />
              </div>
              <div className="field">
                <label>GPS Location (with your permission)</label>
                <div className="row-wrap">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleCaptureGps}><PinIcon /> Capture GPS Pin</button>
                  <span className="help tabular">
                    {oForm.gps ? (
                      <>
                        Captured: {oForm.gps.lat.toFixed(5)}, {oForm.gps.lng.toFixed(5)}{" "}
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${oForm.gps.lat},${oForm.gps.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontWeight: 700, marginLeft: 4 }}
                        >
                          View on Maps ↗
                        </a>
                      </>
                    ) : (
                      "Not captured yet"
                    )}
                  </span>
                </div>
              </div>
              <div className="field">
                <label>Photo Evidence</label>
                <label className="photo-drop">
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={async (e) => {
                      const url = await compressImageFile(e.target.files?.[0]);
                      setOForm((f) => ({ ...f, photo: url }));
                    }}
                  />
                  {oForm.photo ? <img src={oForm.photo} className="thumb-lg" alt="Overflow preview" /> : <><CameraIcon /><div style={{ fontWeight: 600, fontSize: 13.5, marginTop: 4 }}>Upload photo</div></>}
                </label>
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={state.areas.length === 0}>
                {state.areas.length === 0 ? "Areas Pending Setup" : "Submit Anonymous Report"}
              </button>
            </form>
          </div>
          <div className="stack">
            <WardMap state={state} showOverflow sizeClass="compact" title="Reported Hotspots Map" nowMs={nowMs} onRefresh={onRefresh} />
            <div className="card">
              <h3 className="card-title" style={{ marginBottom: 10 }}>Nearby Public Reports</h3>
              <div className="stack-sm">
                {state.overflowReports.map((r) => (
                  <div key={r.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                    <div className="between">
                      <div className="row-wrap">
                        <strong className="tabular">{r.id}</strong>
                        <span className={`badge ${r.severity === "High" ? "red" : "amber"}`}>{r.severity}</span>
                        <span className={`badge ${r.status === "Resolved" ? "green" : "blue"}`}>{r.status}</span>
                        {r.aiTriage?.status && (
                          <span className={`badge ${r.aiTriage.status === "ai_flagged" || r.aiTriage.status === "detected" ? "amber" : r.aiTriage.status === "ai_checked" ? "green" : "gray"}`} style={{ fontSize: 10.5 }}>
                            {r.aiTriage.status === "ai_flagged" || r.aiTriage.status === "detected"
                              ? "AI Flagged"
                              : r.aiTriage.status === "ai_checked"
                              ? "AI Checked"
                              : "Manual Review"}
                          </span>
                        )}
                      </div>
                      <span className="help">{fmtAgo(r.createdAt, nowMs)}</span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13.5, marginTop: 5 }}>
                      {r.category} · {state.areas.find((a) => a.id === r.areaId)?.name || ""}
                    </div>
                    <p className="help" style={{ margin: "3px 0 8px" }}>{r.description}</p>
                    {r.aiTriage?.nearbyDuplicate && (
                      <div className="help" style={{ color: "var(--amber)", marginBottom: 6, fontSize: 12 }}>
                        ✨ AI Cluster Alert: Similar report <strong>{r.aiTriage.nearbyDuplicate.id}</strong> is {r.aiTriage.nearbyDuplicate.distanceMeters}m away.
                      </div>
                    )}
                    <div className="between">
                      <span className="help tabular">
                        GPS {Number.isFinite(Number(r.lat)) ? Number(r.lat).toFixed(4) : "—"}, {Number.isFinite(Number(r.lng)) ? Number(r.lng).toFixed(4) : "—"} · Reporter hidden
                      </span>
                      <button className="btn btn-secondary btn-sm" onClick={() => handleConfirmOverflow(r.id)}>👍 Me too ({r.confirmations})</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {state.residentTab === "guide" && (
        <WasteGuideTab
          state={state}
          area={area}
          backendConnected={backendConnected}
          nowMs={nowMs}
          addToast={addToast}
        />
      )}

      {state.residentTab === "rate" && (
        <div className="grid-asymmetric">
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Rate Today's Collection</h3>
                <p className="card-sub">Flag missed or incomplete service to improve ward accountability.</p>
              </div>
            </div>
            <form className="stack-sm" onSubmit={handleSubmitRating}>
              <div className="field">
                <label>Area</label>
                <select className="select" value={rForm.areaId} onChange={(e) => setRForm((f) => ({ ...f, areaId: e.target.value }))} disabled={state.areas.length === 0}>
                  {state.areas.length === 0 ? (
                    <option value="">No areas configured yet</option>
                  ) : (
                    state.areas.map((a) => <option key={a.id} value={a.id}>{a.ward} — {a.name}</option>)
                  )}
                </select>
              </div>
              <div className="field">
                <label>Overall Rating</label>
                <div className="stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" className={`star-btn ${rForm.stars >= n ? "on" : ""}`} onClick={() => setRForm((f) => ({ ...f, stars: n }))}>★</button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>Quick Flags</label>
                <div className="row-wrap">
                  {RATING_FLAGS.map((fl) => (
                    <button key={fl} type="button" className={`chip-toggle ${rForm.flags.includes(fl) ? "on" : ""}`} onClick={() => toggleFlag(fl)}>{fl}</button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>Comments (optional)</label>
                <textarea className="textarea" value={rForm.comment} onChange={(e) => setRForm((f) => ({ ...f, comment: e.target.value }))} placeholder="Share feedback..." />
              </div>
              <button type="submit" className="btn btn-primary btn-lg" disabled={state.areas.length === 0}>
                {state.areas.length === 0 ? "Areas Pending Setup" : "Submit Feedback"}
              </button>
            </form>
          </div>
          <div className="card">
            <div className="card-header">
              <div><h3 className="card-title">Recent Ward Ratings</h3><p className="card-sub">{state.ratings.length} submissions</p></div>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#d97706" }} className="tabular">★ {avgRating}</div>
            </div>
            <div className="stack-sm">
              {state.ratings.slice(0, 6).map((r) => (
                <div key={r.id} className="card compact" style={{ background: "var(--surface-muted)" }}>
                  <div className="between">
                    <strong>{state.areas.find((a) => a.id === r.areaId)?.name || "Ward"}</strong>
                    <span style={{ color: "#d97706", fontWeight: 700 }}>{"★".repeat(r.stars)}{"☆".repeat(5 - r.stars)}</span>
                  </div>
                  {r.flags.length > 0 && <div className="row-wrap" style={{ marginTop: 5 }}>{r.flags.map((fl) => <span key={fl} className="badge gray">{fl}</span>)}</div>}
                  {r.comment && <p className="help" style={{ margin: "6px 0 0" }}>{r.comment}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showComplaintModal && (
        <Modal title="Report Missed Pickup" onClose={() => setShowComplaintModal(false)}>
          <form className="stack-sm" onSubmit={handleSubmitComplaint}>
            <div className="field">
              <label>Mobile Number (optional — for updates only, no OTP needed)</label>
              <div className="row">
                <span className="badge gray" style={{ padding: "10px 11px" }}>+91</span>
                <input
                  type="tel"
                  maxLength={10}
                  className="input tabular"
                  placeholder="Optional 10-digit mobile number"
                  value={cForm.phone || ""}
                  onChange={(e) => setCForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, "") }))}
                />
              </div>
            </div>
            <div className="grid-2">
              {state.areas.length > 0 ? (
                <div className="field">
                  <label>Area / Locality</label>
                  <select className="select" value={cForm.areaId} onChange={(e) => setCForm((f) => ({ ...f, areaId: e.target.value }))}>
                    {state.areas.map((a) => <option key={a.id} value={a.id}>{a.ward} — {a.name}</option>)}
                  </select>
                </div>
              ) : state.routes.length > 0 ? (
                <div className="field">
                  <label>Route / Ward</label>
                  <select
                    className="select"
                    value={cForm.routeId || state.routes[0]?.id || ""}
                    onChange={(e) => {
                      const nextRoute = state.routes.find((r) => r.id === e.target.value);
                      setCForm((f) => ({
                        ...f,
                        routeId: e.target.value,
                        areaName: nextRoute?.ward || nextRoute?.name || f.areaName
                      }));
                    }}
                  >
                    {state.routes.map((r) => (
                      <option key={r.id} value={r.id}>{r.ward || r.name} — {r.name}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="field">
                  <label>Area / Ward / Location</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. Ward 29, Jannapura, Bhadravathi"
                    value={cForm.areaName}
                    onChange={(e) => setCForm((f) => ({ ...f, areaName: e.target.value }))}
                  />
                </div>
              )}
              <div className="field">
                <label>Missed Date</label>
                <input type="date" className="input" value={cForm.date} onChange={(e) => setCForm((f) => ({ ...f, date: e.target.value }))} required />
              </div>
            </div>
            {state.areas.length === 0 && state.routes.length > 0 && (
              <div className="field">
                <label>Street / Locality Details (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. Jannapura Main Road, near bus stand"
                  value={cForm.areaName}
                  onChange={(e) => setCForm((f) => ({ ...f, areaName: e.target.value }))}
                />
              </div>
            )}
            <div className="field">
              <label>Issue Type</label>
              <select className="select" value={cForm.issueType} onChange={(e) => setCForm((f) => ({ ...f, issueType: e.target.value }))}>
                <option>Missed pickup</option>
                <option>Incomplete collection</option>
                <option>Delayed arrival</option>
                <option>Waste spilled during loading</option>
                <option>Rude staff</option>
                <option>Other</option>
              </select>
            </div>
            <div className="field">
              <div className="between" style={{ marginBottom: 4 }}>
                <label style={{ margin: 0 }}>Description</label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={aiBusy || !backendConnected || cForm.description.trim().length < 4}
                  onClick={handleAiClassifyComplaint}
                >
                  {aiBusy ? "Analyzing…" : "✨ AI Auto-Classify"}
                </button>
              </div>
              <textarea className="textarea" required minLength={5} value={cForm.description} onChange={(e) => setCForm((f) => ({ ...f, description: e.target.value }))} placeholder="House number, lane landmark, and what happened..." />
            </div>
            {aiPreview && (
              <div className={`notice ${aiPreview.duplicateOf ? "alert" : "success"}`} style={{ padding: "9px 12px" }}>
                <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                  <strong>✨ AI Triage ({aiPreview.priority} Priority · {aiPreview.recommendedSlaHours}h SLA)</strong>
                  <p style={{ margin: "3px 0 0" }}>{aiPreview.summary}</p>
                  {aiPreview.duplicateOf && (
                    <p style={{ margin: "3px 0 0", fontWeight: 600 }}>
                      Possible duplicate of open ticket {aiPreview.duplicateOf.id} ({aiPreview.duplicateOf.status}).
                    </p>
                  )}
                </div>
              </div>
            )}
            <div className="field">
              <label>Photo (optional)</label>
              <label className="photo-drop">
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const url = await compressImageFile(e.target.files?.[0]);
                    setCForm((f) => ({ ...f, photo: url }));
                  }}
                />
                {cForm.photo ? <img src={cForm.photo} className="thumb-lg" alt="Complaint photo" /> : <><CameraIcon /><div style={{ fontWeight: 600, fontSize: 13, marginTop: 3 }}>Add photo (deleted 6 months after close)</div></>}
              </label>
            </div>
            <button type="submit" className="btn btn-primary btn-lg btn-block">Submit Complaint</button>
          </form>
        </Modal>
      )}
      {showPushModal && area && (
        <Modal title="Push Alert Preferences" onClose={() => setShowPushModal(false)}>
          <div className="stack-sm">
            <p className="card-sub" style={{ margin: 0 }}>
              Free browser push notifications for <strong>{area.name}</strong> before paid SMS/WhatsApp alerts arrive.
            </p>
            <label className="switch green">
              <input type="checkbox" checked={state.pushPrefs.enabled} onChange={handleEnablePush} />
              <span className="switch-track" />
              <span>Enable Web Push Alerts</span>
            </label>
            <div className="divider" style={{ margin: "6px 0" }} />
            {[
              { key: "arrival", label: "Vehicle nearby (~10 min before arrival)" },
              { key: "stopsAwayAlert", label: t(lang, "stopsAwayAlert") },
              { key: "eveningReminder", label: t(lang, "eveningReminder") },
              { key: "delay", label: "Route delay advisories" },
              { key: "holiday", label: "Holiday & festival reschedules" }
            ].map((pref) => (
              <label key={pref.key} className="row" style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 10, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  style={{ width: 16, height: 16, accentColor: "var(--primary)" }}
                  checked={Boolean(state.pushPrefs[pref.key])}
                  disabled={!state.pushPrefs.enabled}
                  onChange={(e) => {
                    const nextPrefs = { ...state.pushPrefs, [pref.key]: e.target.checked };
                    setState((p) => ({ ...p, pushPrefs: nextPrefs }));
                    if (backendConnected && nextPrefs.enabled) {
                      residentApi.subscribePush({
                        endpoint: `web-local://${area.id}`,
                        areaId: area.id,
                        enabled: true,
                        arrival: nextPrefs.arrival,
                        delay: nextPrefs.delay,
                        holiday: nextPrefs.holiday,
                        stopsAwayAlert: nextPrefs.stopsAwayAlert,
                        eveningReminder: nextPrefs.eveningReminder,
                        eveningReminderTime: nextPrefs.eveningReminderTime
                      }).catch(() => {});
                    }
                  }}
                />
                <span style={{ fontSize: 13.5 }}>{pref.label}</span>
              </label>
            ))}
            {state.pushPrefs.enabled && state.pushPrefs.eveningReminder && (
              <div className="field" style={{ padding: "0 4px" }}>
                <label>Evening Reminder Time</label>
                <input
                  type="time"
                  className="input tabular"
                  value={state.pushPrefs.eveningReminderTime || "19:00"}
                  onChange={(e) =>
                    setState((p) => ({
                      ...p,
                      pushPrefs: { ...p.pushPrefs, eveningReminderTime: e.target.value }
                    }))
                  }
                />
              </div>
            )}
            <div className="row-wrap" style={{ marginTop: 6 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleSendTestAlert}>
                <BellIcon /> Send Test Alert
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowPushModal(false)}>Done</button>
            </div>
          </div>
        </Modal>
      )}

      {showInstallModal && (
        <Modal title="Install CleanWard (Add to Home Screen)" onClose={() => setShowInstallModal(false)}>
          <div className="stack-sm">
            <p className="card-sub" style={{ margin: 0 }}>
              CleanWard includes a Web App Manifest & Service Worker for fast low-end phone access and offline caching.
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "var(--text-secondary)" }}>
              <li><strong>Android (Chrome):</strong> Tap the <strong>⋮ menu</strong> → <em>Add to Home screen</em> / <em>Install app</em>.</li>
              <li><strong>iPhone (Safari):</strong> Tap the <strong>Share</strong> icon → <em>Add to Home Screen</em>.</li>
              <li><strong>Desktop (Chrome/Edge):</strong> Click the <strong>Install</strong> icon in the address bar.</li>
            </ul>
            <div className="help">No app store download or paid native build required.</div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowInstallModal(false)}>Got it</button>
          </div>
        </Modal>
      )}
    </>
  );
}
