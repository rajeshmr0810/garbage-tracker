import React, { useCallback, useEffect, useState } from "react";
import Preloader from "./components/Preloader.jsx";
import MouseTrail from "./components/MouseTrail.jsx";
import Background from "./components/Background.jsx";
import MagneticWord from "./components/MagneticWord.jsx";
import ThemeSwitcher from "./components/ThemeSwitcher.jsx";
import {
  THEME_STORAGE_KEY, getInitialThemeId, getThemeById
} from "./data/themes.js";
import {
  AlertIcon, CalendarIcon, DumpIcon, StarIcon, TruckIcon,
  WifiOffIcon, WrenchIcon
} from "./components/Icons.jsx";
import Modal from "./components/Modal.jsx";
import ToastStack from "./components/Toast.jsx";
import ResidentView from "./components/ResidentView.jsx";
import DriverView from "./components/DriverView.jsx";
import AdminView from "./components/AdminView.jsx";
import {
  DEMO_OTP, PING_INTERVAL_SEC, STORAGE_KEY, appendAudit, buildDefaultState, getRouteStops, isTripStale
} from "./data/seedData.js";
import {
  adminApi, driverApi, getToken, publicApi, residentApi
} from "./lib/api.js";
import { connectSocket, disconnectSocket } from "./lib/socket.js";

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildDefaultState();
    const parsed = JSON.parse(raw);
    const def = buildDefaultState();
    return {
      ...def,
      ...parsed,
      session: { ...def.session, ...(parsed.session || {}) },
      pushPrefs: { ...def.pushPrefs, ...(parsed.pushPrefs || {}) }
    };
  } catch {
    return buildDefaultState();
  }
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [themeId, setThemeId] = useState(getInitialThemeId);
  const [state, setState] = useState(loadInitialState);
  const [nowMs, setNowMs] = useState(Date.now());
  const [countdown, setCountdown] = useState(PING_INTERVAL_SEC);
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [backendConnected, setBackendConnected] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [showInfo, setShowInfo] = useState(false);
  const [deferredInstall, setDeferredInstall] = useState(null);
  const [isInstalled, setIsInstalled] = useState(false);

  const offline = state.simulatedOffline || browserOffline;

  const addToast = useCallback((message, kind = "default") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = themeId;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId);
    } catch {
      // ignore storage errors
    }
  }, [themeId]);

  const handleThemeChange = useCallback((nextId) => {
    setThemeId(nextId);
    addToast(`Switched to ${getThemeById(nextId).label} theme.`, "success");
  }, [addToast]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      addToast("Storage full — older photo previews may not persist.", "warning");
    }
  }, [state, addToast]);

  // ── Backend Hydration Helpers ────────────────────────────
  const refreshPublicState = useCallback(async (selectedAreaIdOverride = null) => {
    try {
      const [cfgRes, areasRes, routesRes, noticesRes, pcRes, ovfRes, ratingsRes] =
        await Promise.all([
          publicApi.config(),
          publicApi.areas(),
          publicApi.routes(),
          publicApi.notices(),
          residentApi.getPickupConfirmations(),
          residentApi.getOverflowReports(),
          residentApi.getRatings()
        ]);

      const apiAreas = (areasRes.data || []).map(({ route: _r, ...rest }) => rest);
      const apiRoutes = routesRes.data || [];
      const tripsMap = {};
      const routeVehicles = [];
      apiRoutes.forEach((r) => {
        if (r.trip) {
          const { stale: _s, ...cleanTrip } = r.trip;
          tripsMap[r.id] = cleanTrip;
        }
        if (r.vehicle) routeVehicles.push(r.vehicle);
      });
      const cleanRoutes = apiRoutes.map(({ vehicle: _v, stops: _st, truckCoords: _tc, trip: _t, ...rest }) => rest);

      const areaIdToLoad = selectedAreaIdOverride || apiAreas[0]?.id;
      let scheduleData = null;
      if (areaIdToLoad) {
        try {
          const schRes = await publicApi.areaSchedule(areaIdToLoad);
          scheduleData = schRes.data;
        } catch {
          // ignore
        }
      }

      setState((prev) => {
        const mergedVehicles = [...prev.vehicles];
        routeVehicles.forEach((rv) => {
          const idx = mergedVehicles.findIndex((x) => x.id === rv.id);
          if (idx >= 0) mergedVehicles[idx] = { ...mergedVehicles[idx], ...rv };
          else mergedVehicles.push(rv);
        });

        const nextSelectedAreaId = apiAreas.some((a) => a.id === prev.selectedAreaId)
          ? prev.selectedAreaId
          : apiAreas[0]?.id || prev.selectedAreaId;

        return {
          ...prev,
          geofenceAutoComplete:
            cfgRes.data?.geofenceAutoComplete ?? prev.geofenceAutoComplete,
          areas: apiAreas.length ? apiAreas : prev.areas,
          selectedAreaId: nextSelectedAreaId,
          routes: cleanRoutes.length ? cleanRoutes : prev.routes,
          trips: Object.keys(tripsMap).length ? { ...prev.trips, ...tripsMap } : prev.trips,
          vehicles: mergedVehicles,
          notices: noticesRes.data || prev.notices,
          pickupConfirmations: pcRes.data || prev.pickupConfirmations,
          overflowReports: ovfRes.data || prev.overflowReports,
          ratings: ratingsRes.data || prev.ratings,
          weeklySchedule:
            scheduleData?.area?.id
              ? { ...prev.weeklySchedule, [scheduleData.area.id]: scheduleData.weeklySchedule }
              : prev.weeklySchedule
        };
      });

      setBackendConnected(true);
      setNowMs(Date.now());
      return true;
    } catch {
      setBackendConnected(false);
      return false;
    }
  }, []);

  const refreshResidentComplaints = useCallback(async () => {
    if (!getToken("resident")) return;
    try {
      const res = await residentApi.getComplaints();
      setState((prev) => ({
        ...prev,
        complaints: res.data || prev.complaints
      }));
    } catch {
      // ignore if token expired or offline
    }
  }, []);

  const refreshDriverRoute = useCallback(async () => {
    if (!getToken("driver")) return;
    try {
      const res = await driverApi.getMyRoute();
      const { driver, route, vehicle, trip, stops, geofenceAutoComplete, vehicleIssues } =
        res.data || {};
      setState((prev) => {
        const nextDrivers = driver
          ? prev.drivers.some((d) => d.id === driver.id)
            ? prev.drivers.map((d) => (d.id === driver.id ? { ...d, ...driver } : d))
            : [...prev.drivers, driver]
          : prev.drivers;

        const nextRoutes = route
          ? prev.routes.some((r) => r.id === route.id)
            ? prev.routes.map((r) => (r.id === route.id ? { ...r, ...route } : r))
            : [...prev.routes, route]
          : prev.routes;

        const nextVehicles = vehicle
          ? prev.vehicles.some((v) => v.id === vehicle.id)
            ? prev.vehicles.map((v) => (v.id === vehicle.id ? { ...v, ...vehicle } : v))
            : [...prev.vehicles, vehicle]
          : prev.vehicles;

        const nextAreas =
          stops && stops.length
            ? prev.areas.map((a) => stops.find((s) => s.id === a.id) || a)
            : prev.areas;

        return {
          ...prev,
          drivers: nextDrivers,
          routes: nextRoutes,
          vehicles: nextVehicles,
          areas: nextAreas,
          trips: route && trip ? { ...prev.trips, [route.id]: trip } : prev.trips,
          geofenceAutoComplete:
            geofenceAutoComplete != null ? geofenceAutoComplete : prev.geofenceAutoComplete,
          vehicleIssues: vehicleIssues || prev.vehicleIssues
        };
      });
    } catch {
      // ignore
    }
  }, []);

  const refreshAdminData = useCallback(async () => {
    if (!getToken("admin")) return;
    try {
      const [monRes, cmpRes, vehRes, notRes, audRes, anaRes, opsRes] = await Promise.all([
        adminApi.getMonitor(),
        adminApi.getComplaints(),
        adminApi.getVehicles(),
        adminApi.getNotices(),
        adminApi.getAuditLog({ limit: 120 }),
        adminApi.getAnalytics(),
        adminApi.getPilotChecklist()
      ]);

      setState((prev) => {
        const monRoutes = monRes.data?.routes || [];
        const tripsMap = { ...prev.trips };
        const cleanRoutes = monRoutes.map(({ driver: _d, vehicle: _v, truckCoords: _tc, stats: _st, trip, ...rest }) => {
          if (trip) {
            const { stale: _s, ...cleanTrip } = trip;
            tripsMap[rest.id] = cleanTrip;
          }
          return rest;
        });

        return {
          ...prev,
          routes: cleanRoutes.length ? cleanRoutes : prev.routes,
          trips: tripsMap,
          vehicles: vehRes.data || prev.vehicles,
          drivers: anaRes.data?.drivers || prev.drivers,
          complaints: cmpRes.data || prev.complaints,
          notices: notRes.data || prev.notices,
          auditLog: audRes.data || prev.auditLog,
          vehicleIssues: monRes.data?.openVehicleIssues
            ? (() => {
                const map = new Map(prev.vehicleIssues.map((x) => [x.id, x]));
                monRes.data.openVehicleIssues.forEach((x) => map.set(x.id, x));
                return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
              })()
            : prev.vehicleIssues,
          backupLogs: monRes.data?.backupLogs || prev.backupLogs,
          pickupConfirmations: anaRes.data?.pickupVerification?.items || prev.pickupConfirmations,
          adminAnalytics: anaRes.data || prev.adminAnalytics,
          pilotChecklist: opsRes.data || prev.pilotChecklist
        };
      });
      setBackendConnected(true);
    } catch {
      // ignore
    }
  }, []);

  // Initial load on mount
  useEffect(() => {
    refreshPublicState(state.selectedAreaId).then((ok) => {
      if (ok) {
        if (getToken("resident")) refreshResidentComplaints();
        if (getToken("driver")) refreshDriverRoute();
        if (getToken("admin")) refreshAdminData();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch role-specific data when switching roles
  useEffect(() => {
    if (!backendConnected) return;
    if (state.role === "admin" && state.session.adminEmail && getToken("admin")) {
      refreshAdminData();
    } else if (state.role === "driver" && state.session.driverId && getToken("driver")) {
      refreshDriverRoute();
    } else if (state.role === "resident" && getToken("resident")) {
      refreshResidentComplaints();
    }
  }, [
    state.role,
    state.session.adminEmail,
    state.session.driverId,
    backendConnected,
    refreshAdminData,
    refreshDriverRoute,
    refreshResidentComplaints
  ]);

  // Real-time Socket.IO connection & event handlers
  useEffect(() => {
    if (offline) {
      disconnectSocket();
      setSocketConnected(false);
      return;
    }

    const activeToken =
      state.role === "admin"
        ? getToken("admin")
        : state.role === "driver"
        ? getToken("driver")
        : getToken("resident") || getToken("admin") || getToken("driver");

    const sock = connectSocket(activeToken);

    const subscribeAll = () => {
      setSocketConnected(true);
      const wards = Array.from(new Set(state.areas.map((a) => a.ward)));
      wards.forEach((w) => sock.emit("subscribe:ward", w));
      state.routes.forEach((r) => sock.emit("subscribe:route", r.id));
    };

    sock.on("connect", subscribeAll);
    sock.on("disconnect", () => setSocketConnected(false));

    sock.on("trip:location", (payload) => {
      if (!payload?.routeId) return;
      setState((prev) => {
        const cur = prev.trips[payload.routeId];
        if (!cur) return prev;
        return {
          ...prev,
          trips: {
            ...prev.trips,
            [payload.routeId]: {
              ...cur,
              lastLat: payload.lat ?? cur.lastLat,
              lastLng: payload.lng ?? cur.lastLng,
              progress: payload.progress ?? cur.progress,
              lastUpdated: payload.lastUpdated || Date.now()
            }
          }
        };
      });
      setNowMs(Date.now());
    });

    sock.on("trip:stale", (stale) => {
      if (!stale?.routeName) return;
      addToast(`Stale GPS alert: ${stale.routeName} — showing fixed schedule fallback.`, "warning");
    });

    sock.on("server:heartbeat", (hb) => {
      if (hb?.serverTimeMs) {
        setNowMs(hb.serverTimeMs);
        setCountdown(hb.intervalSec || PING_INTERVAL_SEC);
      }
    });

    sock.on("trip:status", (payload) => {
      if (!payload?.routeId || !payload?.trip) return;
      setState((prev) => ({
        ...prev,
        trips: {
          ...prev.trips,
          [payload.routeId]: { ...prev.trips[payload.routeId], ...payload.trip }
        }
      }));
    });

    sock.on("stop:updated", (payload) => {
      if (!payload?.routeId || !payload?.areaId || !payload?.stopState) return;
      setState((prev) => {
        const cur = prev.trips[payload.routeId];
        if (!cur) return prev;
        return {
          ...prev,
          trips: {
            ...prev.trips,
            [payload.routeId]: {
              ...cur,
              stopStatuses: {
                ...cur.stopStatuses,
                [payload.areaId]: payload.stopState
              }
            }
          }
        };
      });
    });

    sock.on("geofence:triggered", (hit) => {
      if (!hit?.routeId || !hit?.stopId) return;
      setState((prev) => {
        const cur = prev.trips[hit.routeId];
        if (!cur) return prev;
        return {
          ...prev,
          trips: {
            ...prev.trips,
            [hit.routeId]: {
              ...cur,
              lastUpdated: Date.now(),
              stopStatuses: {
                ...cur.stopStatuses,
                [hit.stopId]: {
                  status: "completed",
                  completedAt: hit.triggeredAt || Date.now(),
                  note: `Auto-marked inside ${hit.radiusMeters || 100}m geofence`,
                  autoCompleted: true,
                  needsConfirmation: true
                }
              }
            }
          }
        };
      });
      addToast(`Geofence auto-completed: ${hit.stopName} (${hit.radiusMeters}m zone).`, "success");
    });

    sock.on("complaint:created", (cmp) => {
      if (!cmp?.id) return;
      setState((prev) => {
        if (prev.complaints.some((c) => c.id === cmp.id)) return prev;
        return { ...prev, complaints: [cmp, ...prev.complaints] };
      });
    });

    sock.on("complaint:updated", (cmp) => {
      if (!cmp?.id) return;
      setState((prev) => ({
        ...prev,
        complaints: prev.complaints.map((c) => (c.id === cmp.id ? { ...c, ...cmp } : c))
      }));
    });

    sock.on("complaint:escalated", (cmp) => {
      if (!cmp?.id) return;
      setState((prev) => ({
        ...prev,
        complaints: prev.complaints.map((c) => (c.id === cmp.id ? { ...c, ...cmp } : c))
      }));
    });

    sock.on("pickup:mismatch", (pc) => {
      if (!pc?.id) return;
      setState((prev) => ({
        ...prev,
        pickupConfirmations: [
          pc,
          ...(prev.pickupConfirmations || []).filter((x) => x.id !== pc.id)
        ]
      }));
      addToast(`Mismatch alert: ${pc.areaName || pc.areaId} reported missed!`, "warning");
    });

    sock.on("overflow:created", (report) => {
      if (!report?.id) return;
      setState((prev) => {
        if (prev.overflowReports.some((r) => r.id === report.id)) return prev;
        return { ...prev, overflowReports: [report, ...prev.overflowReports] };
      });
    });

    sock.on("overflow:updated", (report) => {
      if (!report?.id) return;
      setState((prev) => ({
        ...prev,
        overflowReports: prev.overflowReports.map((r) => (r.id === report.id ? { ...r, ...report } : r))
      }));
    });

    sock.on("vehicle:issue_created", (issue) => {
      if (!issue?.id) return;
      setState((prev) => {
        if (prev.vehicleIssues.some((vi) => vi.id === issue.id)) return prev;
        return { ...prev, vehicleIssues: [issue, ...prev.vehicleIssues] };
      });
    });

    sock.on("vehicle:backup_assigned", (log) => {
      if (log?.text) {
        setState((prev) => ({ ...prev, backupLogs: [log, ...prev.backupLogs] }));
      }
      refreshPublicState();
      if (getToken("admin")) refreshAdminData();
    });

    sock.on("notice:published", (notice) => {
      if (!notice?.id) return;
      setState((prev) => {
        if (prev.notices.some((n) => n.id === notice.id)) return prev;
        return { ...prev, notices: [notice, ...prev.notices] };
      });
    });

    sock.on("audit:entry", (entry) => {
      if (!entry?.id) return;
      setState((prev) => {
        if ((prev.auditLog || []).some((a) => a.id === entry.id)) return prev;
        return { ...prev, auditLog: [entry, ...(prev.auditLog || [])].slice(0, 120) };
      });
    });

    return () => {
      sock.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, state.role, state.session.adminEmail, state.session.driverId, state.session.residentPhone]);

  const simulateLocationTick = useCallback((manual = false) => {
    if (backendConnected && !manual) {
      refreshPublicState();
      return;
    }

    const autoDoneStops = [];
    setState((prev) => {
      const nextTrips = { ...prev.trips };
      let nextAudit = prev.auditLog || [];
      let changed = false;
      prev.routes.forEach((route) => {
        const trip = nextTrips[route.id];
        if (trip && trip.active && trip.locationSharing) {
          if (route.id === "r2" && !manual && isTripStale(trip) && prev.role !== "driver") {
            return;
          }
          const nextProgress = (trip.progress || 0) + (manual ? 0.14 : 0.08);
          const stops = getRouteStops(prev.areas, route.id);
          const nextPending = stops.find(
            (s) => (trip.stopStatuses?.[s.id]?.status || "pending") === "pending"
          );

          if (prev.geofenceAutoComplete && nextPending && nextProgress >= 0.90) {
            const radius = nextPending.geofenceRadius || 100;
            nextTrips[route.id] = {
              ...trip,
              progress: 0.08,
              lastUpdated: Date.now(),
              stopStatuses: {
                ...trip.stopStatuses,
                [nextPending.id]: {
                  status: "completed",
                  completedAt: Date.now(),
                  note: `Auto-marked inside ${radius}m geofence`,
                  autoCompleted: true,
                  needsConfirmation: true
                }
              }
            };
            autoDoneStops.push(`${nextPending.name} (${radius}m zone)`);
            nextAudit = appendAudit({ ...prev, auditLog: nextAudit }, {
              actor: "Geofence Engine",
              role: "system",
              category: "Route",
              target: `${route.id} · ${nextPending.name}`,
              detail: `Auto-completed stop inside ${radius}m geofence (awaiting driver confirm)`
            });
          } else {
            nextTrips[route.id] = {
              ...trip,
              progress: Math.min(0.95, nextProgress),
              lastUpdated: Date.now()
            };
          }
          changed = true;
        }
      });
      return changed ? { ...prev, trips: nextTrips, auditLog: nextAudit } : prev;
    });
    setNowMs(Date.now());
    if (autoDoneStops.length > 0) {
      addToast(`Geofence auto-completed: ${autoDoneStops.join(", ")} — driver can confirm or correct.`, "success");
    } else if (manual) {
      addToast("Live GPS location refreshed.", "success");
    }
  }, [addToast, backendConnected, refreshPublicState]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
      if (state.autoLive && !offline) {
        setCountdown((c) => {
          if (c <= 1) {
            simulateLocationTick(false);
            return PING_INTERVAL_SEC;
          }
          return c - 1;
        });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [state.autoLive, offline, simulateLocationTick]);

  useEffect(() => {
    const onOnline = () => setBrowserOffline(false);
    const onOffline = () => setBrowserOffline(true);
    const onInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredInstall(e);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredInstall(null);
      addToast("CleanWard installed to your home screen!", "success");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [addToast]);

  const handleInstallApp = useCallback(async () => {
    if (!deferredInstall) return false;
    deferredInstall.prompt();
    const result = await deferredInstall.userChoice.catch(() => null);
    if (result?.outcome === "accepted") {
      setIsInstalled(true);
      setDeferredInstall(null);
      return true;
    }
    return false;
  }, [deferredInstall]);

  const handleRefresh = useCallback(async () => {
    setCountdown(PING_INTERVAL_SEC);
    const ok = await refreshPublicState(state.selectedAreaId);
    if (ok) {
      if (state.role === "admin" && getToken("admin")) await refreshAdminData();
      if (state.role === "driver" && getToken("driver")) await refreshDriverRoute();
      if (state.role === "resident" && getToken("resident")) await refreshResidentComplaints();
      addToast("Synced live data from backend.", "success");
    } else {
      simulateLocationTick(true);
    }
  }, [
    refreshPublicState,
    refreshAdminData,
    refreshDriverRoute,
    refreshResidentComplaints,
    simulateLocationTick,
    state.selectedAreaId,
    state.role,
    addToast
  ]);

  const enqueueOrRun = useCallback((desc, updater, syncEvent = null) => {
    setState((prev) => {
      const updated = updater(prev);
      if (prev.simulatedOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        const qid = `Q-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
        return {
          ...updated,
          offlineQueue: [
            ...updated.offlineQueue,
            {
              id: qid,
              idempotencyKey: qid,
              desc,
              createdAt: Date.now(),
              ...(syncEvent || {})
            }
          ]
        };
      }
      return updated;
    });
    if (offline) {
      addToast(`Saved offline: ${desc} (queued to sync)`, "warning");
    }
  }, [offline, addToast]);

  const handleSyncQueue = useCallback(async (queueOverride = null) => {
    const queue = queueOverride || state.offlineQueue;
    if (!queueOverride && offline) {
      addToast("Still offline — turn off Offline Mode to sync.", "warning");
      return;
    }
    const count = queue.length;
    if (!count) {
      addToast("All driver updates are already synced.", "success");
      return;
    }

    if (getToken("driver")) {
      try {
        const payload = queue.map((q) => ({
          idempotencyKey: q.idempotencyKey || q.id,
          type: q.type || "generic",
          areaId: q.areaId,
          status: q.status,
          note: q.note,
          delayMinutes: q.delayMinutes,
          lat: q.lat,
          lng: q.lng,
          createdAt: q.createdAt
        }));
        const res = await driverApi.syncQueue(payload);
        setState((p) => ({ ...p, offlineQueue: [] }));
        await refreshDriverRoute();
        const appliedCount = res.data?.applied?.length ?? count;
        addToast(`Synced ${appliedCount} queued update${appliedCount !== 1 ? "s" : ""} to backend.`, "success");
        return;
      } catch (err) {
        addToast(`Sync failed: ${err.message}`, "danger");
        return;
      }
    }

    setState((p) => ({ ...p, offlineQueue: [] }));
    addToast(`Synced ${count} queued update${count > 1 ? "s" : ""}.`, "success");
  }, [offline, state.offlineQueue, addToast, refreshDriverRoute]);

  const handleToggleOffline = useCallback((checked) => {
    setState((p) => ({ ...p, simulatedOffline: checked }));
    if (!checked && state.offlineQueue.length > 0) {
      const snapshot = [...state.offlineQueue];
      setTimeout(() => {
        handleSyncQueue(snapshot);
      }, 450);
    }
  }, [state.offlineQueue, handleSyncQueue]);

  const resetDemo = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState(buildDefaultState());
    setCountdown(PING_INTERVAL_SEC);
    setShowInfo(false);
    refreshPublicState();
    addToast("Local view reset and refreshed from backend.", "success");
  };

  const residentMobileTabs = [
    { id: "today", label: "Today", icon: <TruckIcon /> },
    { id: "schedule", label: "Schedule", icon: <CalendarIcon /> },
    { id: "complaints", label: "Complaints", icon: <AlertIcon />, count: state.complaints.length },
    { id: "overflow", label: "Overflow", icon: <DumpIcon /> },
    { id: "rate", label: "Rate", icon: <StarIcon /> }
  ];

  const driverMobileTabs = [
    { id: "route", label: "Route", icon: <TruckIcon /> },
    { id: "offline", label: "Queue", icon: <WifiOffIcon />, count: state.offlineQueue.length },
    { id: "health", label: "Health", icon: <WrenchIcon /> }
  ];

  const hasBnav = state.role === "resident" || (state.role === "driver" && Boolean(state.session.driverId));
  const activeMobileTabs = state.role === "resident" ? residentMobileTabs : state.role === "driver" && state.session.driverId ? driverMobileTabs : [];

  if (loading) {
    return <Preloader onDone={() => setLoading(false)} />;
  }

  return (
    <>
      <MouseTrail themeId={themeId} />
      <Background themeId={themeId} />
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><TruckIcon size={20} /></div>
          <div className="brand-text">
            <div className="brand-name">
              <MagneticWord>CleanWard</MagneticWord>
            </div>
            <div className="brand-sub">React · Municipal Collection Tracker</div>
          </div>
        </div>

        <nav className="role-switcher" aria-label="Switch user role">
          {["resident", "driver", "admin"].map((role) => (
            <button
              key={role}
              className={`role-btn ${state.role === role ? "active" : ""}`}
              onClick={() => {
                setState((p) => ({ ...p, role }));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <MagneticWord>{role[0].toUpperCase() + role.slice(1)}</MagneticWord>
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <div
            className={`net-pill ${offline ? "offline" : "live"}`}
            title={
              backendConnected
                ? socketConnected
                  ? "Connected to backend API & live Socket.IO"
                  : "Connected to backend API (HTTP polling)"
                : "Backend unreachable — showing local fallback data"
            }
          >
            <span className={`dot ${!offline && state.autoLive ? "pulse" : ""}`} />
            <span className="net-label">
              {offline
                ? `Offline · ${state.offlineQueue.length} queued`
                : backendConnected
                ? state.autoLive
                  ? `${socketConnected ? "Live WS" : "API Live"} · ${countdown}s`
                  : "API Paused"
                : state.autoLive
                ? `Demo · ${countdown}s`
                : "Paused"}
            </span>
          </div>
          <ThemeSwitcher themeId={themeId} onChange={handleThemeChange} />
        </div>
      </header>

      <main className={`shell ${state.role === "admin" ? "admin-mode" : ""} ${hasBnav ? "has-bnav" : ""}`}>
        {state.role === "resident" && (
          <ResidentView
            state={state}
            setState={setState}
            nowMs={nowMs}
            onRefresh={handleRefresh}
            onToggleAutoLive={() => setState((p) => ({ ...p, autoLive: !p.autoLive }))}
            onInstallApp={handleInstallApp}
            canInstallPrompt={Boolean(deferredInstall)}
            isInstalled={isInstalled}
            backendConnected={backendConnected}
            onRefreshComplaints={refreshResidentComplaints}
            addToast={addToast}
          />
        )}
        {state.role === "driver" && (
          <DriverView
            state={state}
            setState={setState}
            nowMs={nowMs}
            offline={offline}
            enqueueOrRun={enqueueOrRun}
            onToggleOffline={handleToggleOffline}
            onSyncQueue={() => handleSyncQueue()}
            onRefresh={handleRefresh}
            backendConnected={backendConnected}
            onRefreshDriverRoute={refreshDriverRoute}
            addToast={addToast}
          />
        )}
        {state.role === "admin" && (
          <AdminView
            state={state}
            setState={setState}
            nowMs={nowMs}
            onRefresh={handleRefresh}
            backendConnected={backendConnected}
            onRefreshAdmin={refreshAdminData}
            addToast={addToast}
          />
        )}

        <footer className="footer-note">
          <span><MagneticWord tag="span">CleanWard React Frontend · PRD v2 (Dec 26, 2026) · Connected to Node/Express/Socket.IO API</MagneticWord></span>
          <div className="row-wrap">
            <button className="btn btn-ghost btn-sm" onClick={() => setShowInfo(true)}><MagneticWord>Scope & Demo Tips</MagneticWord></button>
            <button className="btn btn-ghost btn-sm" onClick={resetDemo}><MagneticWord>Reset Demo</MagneticWord></button>
          </div>
        </footer>
      </main>

      {hasBnav && (
        <nav className="bottom-nav show-mobile" aria-label="Mobile navigation">
          {activeMobileTabs.map((t) => {
            const activeTab = state.role === "resident" ? state.residentTab : state.driverTab;
            return (
              <button
                key={t.id}
                className={`bnav-btn ${activeTab === t.id ? "active" : ""}`}
                onClick={() =>
                  setState((p) =>
                    state.role === "resident" ? { ...p, residentTab: t.id } : { ...p, driverTab: t.id }
                  )
                }
              >
                {t.icon}
                <span><MagneticWord>{t.label}</MagneticWord></span>
                {t.count > 0 && <span className="bnav-dot">{t.count}</span>}
              </button>
            );
          })}
        </nav>
      )}

      {showInfo && (
        <Modal
          title="About CleanWard (PRD Version 2)"
          onClose={() => setShowInfo(false)}
          footer={
            <>
              <button className="btn btn-danger-soft btn-sm" onClick={resetDemo}>Reset Local Cache</button>
              <button className="btn btn-primary btn-sm" onClick={() => setShowInfo(false)}>Done</button>
            </>
          }
        >
          <div className="stack-sm">
            <p style={{ margin: 0, fontSize: 14 }}>
              Built strictly with <strong>React 18 + Vite</strong> connected to the <strong>CleanWard Node.js + Express + Socket.IO backend</strong> (<code>/api/v1</code>).
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "var(--text-secondary)" }}>
              <li><strong>Resident:</strong> Public schedule & smart ETA, one-tap <em>Pickup Confirmation</em> prompt, installable PWA + push alert controls, and backend Phone OTP (<strong>{DEMO_OTP}</strong>) for complaints with 48h SLA tracking.</li>
              <li><strong>Driver:</strong> Demo login <strong>DRV-104 / 1234</strong> with server-side <em>Geofence Auto-Complete</em>, Offline Mode & idempotent <code>/driver/sync</code> queue, and vehicle health reports.</li>
              <li><strong>Admin:</strong> Two role logins — <strong>Ward Admin</strong> (<code>admin@ward14.gov.in</code>) and <strong>Senior Officer</strong> (<code>officer@municipal.gov.in</code>) — with overdue-first SLA timers, driver-vs-resident verification, audit log, backup assignment, analytics & CSV export.</li>
            </ul>
            <div className="help">
              Status: <strong>{backendConnected ? (socketConnected ? "Connected (HTTP + WebSocket)" : "Connected (HTTP)") : "Backend offline — using local fallback"}</strong>.
            </div>
          </div>
        </Modal>
      )}

      <ToastStack toasts={toasts} />
    </>
  );
}
