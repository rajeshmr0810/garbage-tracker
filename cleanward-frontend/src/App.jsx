import React, { useCallback, useEffect, useState } from "react";
import Preloader from "./components/Preloader.jsx";
import Background from "./components/Background.jsx";
import MagneticWord from "./components/MagneticWord.jsx";
import ThemeSwitcher from "./components/ThemeSwitcher.jsx";
import LanguageSwitcher from "./components/LanguageSwitcher.jsx";
import { LANG_STORAGE_KEY, getInitialLang, t } from "./data/i18n.js";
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
import RolePortal from "./components/RolePortal.jsx";
import {
  PING_INTERVAL_SEC, STORAGE_KEY, appendAudit, buildDefaultState, getRouteStops, isTripStale
} from "./data/seedData.js";
import {
  adminApi, clearToken, driverApi, getToken, publicApi, residentApi
} from "./lib/api.js";
import { connectSocket, disconnectSocket, getSocket } from "./lib/socket.js";

function parsePortalFromPath(pathname) {
  const clean = String(pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (clean === "/resident") return "resident";
  if (clean === "/driver") return "driver";
  if (clean === "/admin") return "admin";
  return null;
}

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
  const [lang, setLang] = useState(getInitialLang);
  const [activePortal, setActivePortal] = useState(() =>
    typeof window !== "undefined" ? parsePortalFromPath(window.location.pathname) : null
  );
  const [state, setState] = useState(() => {
    const initial = loadInitialState();
    const fromUrl = typeof window !== "undefined" ? parsePortalFromPath(window.location.pathname) : null;
    return fromUrl ? { ...initial, role: fromUrl } : initial;
  });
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

  const handleLangChange = useCallback((nextLang) => {
    setLang(nextLang);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage errors
    }
  }, []);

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
        const nextVehicles = routeVehicles.length
          ? routeVehicles.map((rv) => {
              const existing = prev.vehicles.find((x) => x.id === rv.id);
              return existing ? { ...existing, ...rv } : rv;
            })
          : prev.vehicles.filter((x) => !x.assignedRouteId);

        const nextSelectedAreaId = apiAreas.some((a) => a.id === prev.selectedAreaId)
          ? prev.selectedAreaId
          : apiAreas[0]?.id || "";

        return {
          ...prev,
          geofenceAutoComplete:
            cfgRes.data?.geofenceAutoComplete ?? prev.geofenceAutoComplete,
          areas: apiAreas,
          selectedAreaId: nextSelectedAreaId,
          routes: cleanRoutes,
          trips: tripsMap,
          vehicles: getToken("admin") ? prev.vehicles : nextVehicles,
          notices: noticesRes.data || [],
          pickupConfirmations: pcRes.data || [],
          overflowReports: ovfRes.data || [],
          ratings: ratingsRes.data || [],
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
    try {
      const res = await residentApi.getComplaints();
      setState((prev) => ({
        ...prev,
        complaints: res.data || prev.complaints
      }));
    } catch {
      // ignore fetch error when offline
    }
  }, []);

  const refreshDriverRoute = useCallback(async () => {
    if (!getToken("driver")) return;
    try {
      const res = await driverApi.getMyRoute();
      const { driver, route, vehicle, trip, stops, geofenceAutoComplete, vehicleIssues, assignedComplaints } =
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
            ? [
                ...prev.areas.filter((a) => a.routeId !== route?.id),
                ...stops
              ]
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
          vehicleIssues: vehicleIssues || prev.vehicleIssues,
          driverComplaints: Array.isArray(assignedComplaints) ? assignedComplaints : (prev.driverComplaints || [])
        };
      });
    } catch (err) {
      if (err?.status === 401) {
        clearToken("driver");
        setState((prev) => ({
          ...prev,
          session: { ...prev.session, driverId: null }
        }));
      }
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
          routes: cleanRoutes,
          trips: tripsMap,
          vehicles: vehRes.data || [],
          drivers: monRes.data?.drivers || anaRes.data?.drivers || [],
          complaints: cmpRes.data || [],
          notices: notRes.data || [],
          auditLog: audRes.data || [],
          vehicleIssues: monRes.data?.openVehicleIssues || [],
          backupLogs: monRes.data?.backupLogs || [],
          pickupConfirmations: anaRes.data?.pickupVerification?.items || [],
          adminAnalytics: anaRes.data || null,
          pilotChecklist: opsRes.data || []
        };
      });
      setBackendConnected(true);
    } catch (err) {
      if (err?.status === 401) {
        clearToken("admin");
        setState((prev) => ({
          ...prev,
          session: {
            ...prev.session,
            adminEmail: null,
            adminName: null,
            adminRole: null,
            adminWard: null
          }
        }));
      }
    }
  }, []);

  // Initial load on mount
  useEffect(() => {
    refreshPublicState(state.selectedAreaId).then((ok) => {
      if (ok) {
        refreshResidentComplaints();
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
    } else if (state.role === "resident") {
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
        const cur = prev.trips[payload.routeId] || { stopStatuses: {} };
        return {
          ...prev,
          trips: {
            ...prev.trips,
            [payload.routeId]: {
              ...cur,
              active: payload.active ?? true,
              locationSharing: payload.locationSharing ?? true,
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

    sock.on("route:updated", (updatedRoute) => {
      if (!updatedRoute?.id) return;
      setState((prev) => ({
        ...prev,
        routes: prev.routes.some((r) => r.id === updatedRoute.id)
          ? prev.routes.map((r) => (r.id === updatedRoute.id ? { ...r, ...updatedRoute } : r))
          : [...prev.routes, updatedRoute]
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
                  completedAt: hit.completedAt || hit.triggeredAt || Date.now(),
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
        complaints: prev.complaints.map((c) => (c.id === cmp.id ? { ...c, ...cmp } : c)),
        driverComplaints: (prev.driverComplaints || []).map((c) =>
          c.id === cmp.id ? { ...c, ...cmp } : c
        )
      }));
    });

    sock.on("driver:complaint_assigned", (cmp) => {
      if (!cmp?.id) return;
      setState((prev) => ({
        ...prev,
        driverComplaints: [
          cmp,
          ...(prev.driverComplaints || []).filter((c) => c.id !== cmp.id)
        ]
      }));
      const locLabel = cmp.areaName || cmp.ward || "assigned area";
      const alertTitle = `Urgent Return Pickup · ${cmp.id}`;
      const alertBody = `${cmp.issueType} at ${locLabel}${cmp.adminNote ? ` — ${cmp.adminNote}` : ""}`;
      addToast(`🚨 ${alertTitle}: ${alertBody}`, "danger");

      // Audible chime so driver notices immediately
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const playTone = (freq, start, dur) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.18, ctx.currentTime + start);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(ctx.currentTime + start);
            osc.stop(ctx.currentTime + start + dur);
          };
          playTone(880, 0, 0.18);
          playTone(1174, 0.22, 0.26);
        }
      } catch {
        // ignore audio restriction errors
      }

      // Native browser notification if permitted
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(alertTitle, { body: alertBody, icon: "/icon.svg", requireInteraction: true });
        } catch {
          // ignore
        }
      }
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

    sock.on("notice:updated", (notice) => {
      if (!notice?.id) return;
      setState((prev) => ({
        ...prev,
        notices: prev.notices.some((n) => n.id === notice.id)
          ? prev.notices.map((n) => (n.id === notice.id ? notice : n))
          : [notice, ...prev.notices]
      }));
    });

    sock.on("notice:deleted", (payload) => {
      if (!payload?.id) return;
      setState((prev) => ({
        ...prev,
        notices: prev.notices.filter((n) => n.id !== payload.id)
      }));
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

  // Keep socket room subscriptions synced as areas/routes load or change
  useEffect(() => {
    const sock = getSocket();
    if (!sock || !socketConnected) return;
    const wards = Array.from(new Set([
      ...state.areas.map((a) => a.ward),
      ...state.routes.map((r) => r.ward)
    ].filter(Boolean)));
    wards.forEach((w) => sock.emit("subscribe:ward", w));
    state.routes.forEach((r) => sock.emit("subscribe:route", r.id));
  }, [socketConnected, state.areas, state.routes]);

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
          if (!manual && isTripStale(trip) && prev.role !== "driver") {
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
      if (state.role === "resident") await refreshResidentComplaints();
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
          delayReason: q.delayReason,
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
        if (err?.status === 401) {
          clearToken("driver");
          setState((p) => ({ ...p, session: { ...p.session, driverId: null } }));
        }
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

  const resetLocalCache = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState(buildDefaultState());
    setCountdown(PING_INTERVAL_SEC);
    setShowInfo(false);
    refreshPublicState();
    addToast("Local view refreshed from backend.", "success");
  };

  const residentMobileTabs = [
    { id: "today", label: "Today", icon: <TruckIcon /> },
    { id: "schedule", label: "Schedule", icon: <CalendarIcon /> },
    { id: "complaints", label: "Complaints", icon: <AlertIcon />, count: state.complaints.length },
    { id: "overflow", label: "Overflow", icon: <DumpIcon /> },
    { id: "guide", label: "Guide", icon: <CalendarIcon /> },
    { id: "rate", label: "Rate", icon: <StarIcon /> }
  ];

  const activeDriverCmpCount = (state.driverComplaints || []).filter(
    (c) => c.status === "Assigned" || c.status === "Open"
  ).length;
  const driverMobileTabs = [
    { id: "route", label: "Route", icon: <TruckIcon /> },
    { id: "complaints", label: "Alerts", icon: <AlertIcon />, count: activeDriverCmpCount },
    { id: "offline", label: "Queue", icon: <WifiOffIcon />, count: state.offlineQueue.length },
    { id: "health", label: "Health", icon: <WrenchIcon /> }
  ];

  const navigateToPortal = useCallback((portal) => {
    const nextPath = portal ? `/${portal}` : "/";
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setActivePortal(portal);
    if (portal) {
      setState((p) => ({ ...p, role: portal }));
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const portal = parsePortalFromPath(window.location.pathname);
      setActivePortal(portal);
      if (portal) {
        setState((p) => ({ ...p, role: portal }));
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const hasBnav =
    activePortal === "resident" ||
    (activePortal === "driver" && Boolean(state.session.driverId));
  const activeMobileTabs =
    activePortal === "resident"
      ? residentMobileTabs
      : activePortal === "driver" && state.session.driverId
      ? driverMobileTabs
      : [];

  if (loading) {
    return <Preloader onDone={() => setLoading(false)} />;
  }

  const portalLabel =
    activePortal === "resident"
      ? t(lang, "residentPortal")
      : activePortal === "driver"
      ? t(lang, "driverPortal")
      : activePortal === "admin"
      ? t(lang, "adminPortal")
      : null;

  return (
    <>
      <Background themeId={themeId} />
      <header className="topbar">
        <button
          type="button"
          className="brand"
          onClick={() => navigateToPortal(null)}
          style={{ background: "none", border: 0, padding: 0, cursor: "pointer", textAlign: "left" }}
          title="Return to portal selection"
        >
          <div className="brand-mark"><TruckIcon size={20} /></div>
          <div className="brand-text">
            <div className="brand-name">
              <MagneticWord>CleanWard</MagneticWord>
            </div>
            <div className="brand-sub">{portalLabel || "Municipal Collection Tracker"}</div>
          </div>
        </button>

        {activePortal ? (
          <div className="row-wrap" style={{ gap: 8 }}>
            <span className="badge green" style={{ fontSize: 12.5, padding: "6px 12px" }}>
              {portalLabel}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => navigateToPortal(null)}
            >
              {t(lang, "portals")}
            </button>
          </div>
        ) : (
          <div className="badge gray" style={{ fontSize: 12, padding: "6px 12px" }}>
            Select a role to enter
          </div>
        )}

        <div className="topbar-right">
          <div
            className={`net-pill ${offline ? "offline" : "live"}`}
            title={offline ? "Offline" : backendConnected ? "Live tracking active" : "Offline"}
          >
            <span className={`dot ${!offline && state.autoLive ? "pulse" : ""}`} />
            <span className="net-label">
              {offline
                ? `Offline · ${state.offlineQueue.length} queued`
                : backendConnected
                ? state.autoLive
                  ? socketConnected
                    ? "Live GPS · Continuous"
                    : `API Live · ${countdown}s`
                  : "API Paused"
                : "Offline"}
            </span>
          </div>
          <LanguageSwitcher lang={lang} onChange={handleLangChange} />
          <ThemeSwitcher themeId={themeId} onChange={handleThemeChange} />
        </div>
      </header>

      <main className={`shell ${activePortal === "admin" ? "admin-mode" : ""} ${hasBnav ? "has-bnav" : ""}`}>
        {!activePortal && <RolePortal onSelect={navigateToPortal} lang={lang} />}
        {activePortal === "resident" && (
          <ResidentView
            state={state}
            setState={setState}
            nowMs={nowMs}
            lang={lang}
            onRefresh={handleRefresh}
            onToggleAutoLive={() => setState((p) => ({ ...p, autoLive: !p.autoLive }))}
            onInstallApp={handleInstallApp}
            canInstallPrompt={Boolean(deferredInstall)}
            isInstalled={isInstalled}
            backendConnected={backendConnected}
            addToast={addToast}
          />
        )}
        {activePortal === "driver" && (
          <DriverView
            state={state}
            setState={setState}
            nowMs={nowMs}
            lang={lang}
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
        {activePortal === "admin" && (
          <AdminView
            state={state}
            setState={setState}
            nowMs={nowMs}
            lang={lang}
            onRefresh={handleRefresh}
            backendConnected={backendConnected}
            onRefreshAdmin={refreshAdminData}
            addToast={addToast}
          />
        )}

      </main>

      {hasBnav && (
        <nav className="bottom-nav show-mobile" aria-label="Mobile navigation">
          {activeMobileTabs.map((t) => {
            const activeTab = activePortal === "resident" ? state.residentTab : state.driverTab;
            return (
              <button
                key={t.id}
                className={`bnav-btn ${activeTab === t.id ? "active" : ""}`}
                onClick={() =>
                  setState((p) =>
                    activePortal === "resident" ? { ...p, residentTab: t.id } : { ...p, driverTab: t.id }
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

      <ToastStack toasts={toasts} />
    </>
  );
}
