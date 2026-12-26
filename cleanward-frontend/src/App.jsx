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

  const simulateLocationTick = useCallback((manual = false) => {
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

          // Geofence auto-complete when vehicle passes within configured radius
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
  }, [addToast]);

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

  const handleRefresh = useCallback(() => {
    setCountdown(PING_INTERVAL_SEC);
    simulateLocationTick(true);
  }, [simulateLocationTick]);

  const enqueueOrRun = useCallback((desc, updater) => {
    setState((prev) => {
      const updated = updater(prev);
      if (prev.simulatedOffline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        return {
          ...updated,
          offlineQueue: [
            ...updated.offlineQueue,
            {
              id: `Q-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
              desc,
              createdAt: Date.now()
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

  const handleSyncQueue = useCallback(() => {
    if (offline) {
      addToast("Still offline — turn off Offline Mode to sync.", "warning");
      return;
    }
    const count = state.offlineQueue.length;
    if (!count) {
      addToast("All driver updates are already synced.", "success");
      return;
    }
    setState((p) => ({ ...p, offlineQueue: [] }));
    addToast(`Synced ${count} queued update${count > 1 ? "s" : ""}.`, "success");
  }, [offline, state.offlineQueue.length, addToast]);

  const handleToggleOffline = useCallback((checked) => {
    setState((p) => ({ ...p, simulatedOffline: checked }));
    if (!checked && state.offlineQueue.length > 0) {
      setTimeout(() => {
        setState((p) => {
          const n = p.offlineQueue.length;
          if (n > 0) addToast(`Back online! Auto-synced ${n} queued update${n > 1 ? "s" : ""}.`, "success");
          return { ...p, offlineQueue: [] };
        });
      }, 500);
    }
  }, [state.offlineQueue.length, addToast]);

  const resetDemo = () => {
    localStorage.removeItem(STORAGE_KEY);
    setState(buildDefaultState());
    setCountdown(PING_INTERVAL_SEC);
    setShowInfo(false);
    addToast("Demo workspace reset.", "success");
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
          <div className={`net-pill ${offline ? "offline" : "live"}`}>
            <span className={`dot ${!offline && state.autoLive ? "pulse" : ""}`} />
            <span className="net-label">
              {offline ? `Offline · ${state.offlineQueue.length} queued` : state.autoLive ? `Live · ${countdown}s` : "Paused"}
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
            onSyncQueue={handleSyncQueue}
            onRefresh={handleRefresh}
            addToast={addToast}
          />
        )}
        {state.role === "admin" && (
          <AdminView
            state={state}
            setState={setState}
            nowMs={nowMs}
            onRefresh={handleRefresh}
            addToast={addToast}
          />
        )}

        <footer className="footer-note">
          <span><MagneticWord tag="span">CleanWard React Frontend · PRD v2 (Dec 26, 2026) · Phase 1 & Phase 2</MagneticWord></span>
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
              <button className="btn btn-danger-soft btn-sm" onClick={resetDemo}>Reset Demo Data</button>
              <button className="btn btn-primary btn-sm" onClick={() => setShowInfo(false)}>Done</button>
            </>
          }
        >
          <div className="stack-sm">
            <p style={{ margin: 0, fontSize: 14 }}>
              Built strictly with <strong>React 18 + Vite</strong> from <strong>PRD: Garbage collection tracking website (Version 2 · Dec 26, 2026 · Owner: Rajesh MR)</strong>.
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "var(--text-secondary)" }}>
              <li><strong>Resident:</strong> Public schedule & smart ETA, one-tap <em>Pickup Confirmation</em> prompt, installable PWA + push alert controls, and simulated OTP (<strong>{DEMO_OTP}</strong>) for complaints with 48h SLA tracking.</li>
              <li><strong>Driver:</strong> Demo login <strong>DRV-104 / 1234</strong> with <em>Geofence Auto-Complete</em> (confirm or correct), Offline Mode & sync queue, and vehicle health reports.</li>
              <li><strong>Admin:</strong> Two role logins — <strong>Ward Admin</strong> (<code>admin@ward14.gov.in</code>) and <strong>Senior Officer</strong> (<code>officer@municipal.gov.in</code>) — with overdue-first SLA timers, driver-vs-resident verification, audit log, backup assignment, analytics & CSV export.</li>
            </ul>
            <div className="help">State persists in <code>localStorage</code>. All themes, 3D hover effects, background canvas, mouse trail & preloader are preserved.</div>
          </div>
        </Modal>
      )}

      <ToastStack toasts={toasts} />
    </>
  );
}
