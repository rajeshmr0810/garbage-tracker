import React from "react";
import { ShieldIcon, TruckIcon, PinIcon } from "./Icons.jsx";
import MagneticWord from "./MagneticWord.jsx";
import { t } from "../data/i18n.js";

const PORTALS = [
  {
    id: "resident",
    path: "/resident",
    title: "Resident Portal",
    subtitle: "Public tracking & complaints",
    description:
      "Check today's garbage pickup schedule, live vehicle arrival estimate, notices, instant complaints, overflow reports, and ratings.",
    badge: "No login for schedule",
    badgeClass: "green",
    icon: <PinIcon size={24} />,
    cta: "Enter Resident Portal"
  },
  {
    id: "driver",
    path: "/driver",
    title: "Driver Portal",
    subtitle: "Route navigation & live trip controls",
    description:
      "Sign in with your employee code and PIN to start trips, share live GPS, confirm geofence auto-complete stops, queue offline updates, and report vehicle issues.",
    badge: "Protected PIN login",
    badgeClass: "blue",
    icon: <TruckIcon size={24} />,
    cta: "Enter Driver Portal"
  },
  {
    id: "admin",
    path: "/admin",
    title: "Admin Portal",
    subtitle: "Municipal command & fleet setup",
    description:
      "Sign in as Ward Admin or Senior Officer to add drivers, vehicles, routes, and areas, manage complaints & 48h SLA timers, publish notices, and view analytics.",
    badge: "Role-based access",
    badgeClass: "amber",
    icon: <ShieldIcon size={24} />,
    cta: "Enter Admin Portal"
  }
];

export default function RolePortal({ onSelect, lang = "en" }) {
  const titleKeyMap = {
    resident: "residentPortal",
    driver: "driverPortal",
    admin: "adminPortal"
  };
  return (
    <div style={{ maxWidth: 980, margin: "24px auto 0", padding: "0 8px" }}>
      <div style={{ textAlign: "center", marginBottom: 28 }}>
        <div
          className="badge green"
          style={{ marginBottom: 10, display: "inline-flex" }}
        >
          CleanWard · Separate Role Portals
        </div>
        <h1 style={{ margin: "0 0 8px", fontSize: 30, fontWeight: 800 }}>
          <MagneticWord>{t(lang, "choosePortal")}</MagneticWord>
        </h1>
        <p className="card-sub" style={{ maxWidth: 560, margin: "0 auto", fontSize: 15 }}>
          {t(lang, "selectRoleHint")}
        </p>
      </div>

      <div className="grid-3" style={{ gap: 18 }}>
        {PORTALS.map((portal) => (
          <div
            key={portal.id}
            className="card"
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: 16,
              padding: 22
            }}
          >
            <div>
              <div className="between" style={{ marginBottom: 14 }}>
                <div
                  className="brand-mark"
                  style={{ width: 46, height: 46, borderRadius: 14 }}
                >
                  {portal.icon}
                </div>
                <span className={`badge ${portal.badgeClass}`}>
                  {portal.badge}
                </span>
              </div>
              <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>{t(lang, titleKeyMap[portal.id])}</h2>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--text-muted)",
                  marginBottom: 10
                }}
              >
                {portal.subtitle}
              </div>
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.55 }}>
                {portal.description}
              </p>
            </div>
            <div>
              <button
                type="button"
                className="btn btn-primary btn-lg btn-block"
                onClick={() => onSelect(portal.id)}
              >
                {portal.cta}
              </button>
              <div className="help tabular" style={{ textAlign: "center", marginTop: 8 }}>
                Direct link: <code>{portal.path}</code>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
