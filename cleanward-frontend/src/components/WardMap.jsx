import React, { useState } from "react";
import { RefreshIcon } from "./Icons.jsx";
import { getRouteStops, getTruckCoords, isTripStale } from "../data/seedData.js";

export default function WardMap({
  state,
  routeId = null,
  highlightAreaId = null,
  showOverflow = false,
  showGeofences = false,
  sizeClass = "",
  title = "Live Ward Map",
  nowMs,
  onRefresh
}) {
  const [zoom, setZoom] = useState(1);
  const [selectedStopId, setSelectedStopId] = useState(null);

  const visibleRoutes = routeId
    ? state.routes.filter((r) => r.id === routeId)
    : state.routes;
  const stopsToShow = routeId ? getRouteStops(state.areas, routeId) : state.areas;
  const selectedStop = selectedStopId
    ? state.areas.find((a) => a.id === selectedStopId)
    : null;

  return (
    <div className="card map-card">
      <div className="map-head">
        <div>
          <div className="card-title" style={{ fontSize: 15 }}>{title}</div>
          <div className="card-sub">Tap any stop marker to inspect details · OSM coordinates ready</div>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={onRefresh}>
          <RefreshIcon /> Refresh
        </button>
      </div>

      <div className={`map-viewport ${sizeClass}`}>
        {selectedStop && (
          <div className="map-tooltip">
            <div style={{ fontWeight: 700 }}>{selectedStop.name}</div>
            <div style={{ opacity: 0.85, marginTop: 2 }}>{selectedStop.street}</div>
            <div style={{ marginTop: 4, fontSize: 11, opacity: 0.9 }}>
              Stop #{selectedStop.order} ·{" "}
              {(state.trips[selectedStop.routeId]?.stopStatuses?.[selectedStop.id]?.status || "pending").toUpperCase()}{" "}
              · Sched {selectedStop.scheduledTime}
            </div>
            <div style={{ fontSize: 10.5, opacity: 0.78, marginTop: 2 }}>
              Geofence: {selectedStop.geofenceRadius || 100}m
              {state.trips[selectedStop.routeId]?.stopStatuses?.[selectedStop.id]?.autoCompleted ? " · Auto-detected" : ""}
            </div>
            <div style={{ fontSize: 10.5, opacity: 0.7, marginTop: 2 }}>
              {selectedStop.lat.toFixed(4)}, {selectedStop.lng.toFixed(4)}
            </div>
          </div>
        )}

        <div className="map-controls">
          <button className="map-ctrl-btn" onClick={() => setZoom((z) => Math.min(1.65, Number((z + 0.15).toFixed(2))))} title="Zoom in">+</button>
          <button className="map-ctrl-btn" onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))} title="Zoom out">−</button>
          <button className="map-ctrl-btn" onClick={() => setZoom(1)} title="Reset zoom" style={{ fontSize: 11 }}>1×</button>
        </div>

        <svg
          className="map-svg"
          viewBox="0 0 680 370"
          style={{ transform: `scale(${zoom})` }}
          role="img"
          aria-label="Interactive garbage collection route map"
        >
          <rect x="0" y="0" width="680" height="370" fill="#eef3ec" />
          <path d="M 35 30 Q 115 10 155 65 Q 130 105 55 95 Z" fill="#cfe6c9" />
          <text x="90" y="65" fontSize="10" fill="#3a6b35" fontWeight="600" textAnchor="middle">Madhavan Park</text>
          <ellipse cx="475" cy="315" rx="70" ry="34" fill="#cde3f3" />
          <text x="475" y="319" fontSize="10" fill="#25638b" fontWeight="600" textAnchor="middle">Byrasandra Lake</text>
          <rect x="520" y="42" width="125" height="60" rx="10" fill="#dfeae0" />
          <text x="582" y="75" fontSize="10" fill="#4f6d55" fontWeight="600" textAnchor="middle">Tilak Nagar Zone</text>
          <rect x="190" y="150" width="85" height="45" rx="8" fill="#e4e8e1" />
          <text x="232" y="176" fontSize="9.5" fill="#5e6b62" textAnchor="middle">Market Block</text>

          <g stroke="#ffffff" strokeWidth="10" strokeLinecap="round">
            <line x1="0" y1="120" x2="680" y2="120" />
            <line x1="0" y1="225" x2="680" y2="225" />
            <line x1="120" y1="0" x2="120" y2="370" />
            <line x1="255" y1="0" x2="255" y2="370" />
            <line x1="395" y1="0" x2="395" y2="370" />
            <line x1="545" y1="0" x2="545" y2="370" />
          </g>
          <g stroke="#d9e2d8" strokeWidth="4" strokeLinecap="round">
            <line x1="0" y1="62" x2="680" y2="62" />
            <line x1="0" y1="295" x2="680" y2="295" />
            <line x1="45" y1="320" x2="610" y2="35" />
            <line x1="65" y1="18" x2="640" y2="345" />
          </g>
          <g fill="#738477" fontSize="9" fontWeight="600">
            <text x="16" y="114">11th Main Rd</text>
            <text x="16" y="219">Bull Temple Rd</text>
            <text x="552" y="195">28th Cross</text>
          </g>

          {visibleRoutes.map((route, rIdx) => {
            const stops = getRouteStops(state.areas, route.id);
            if (stops.length < 2) return null;
            const trip = state.trips[route.id];
            const color = rIdx === 0 ? "#155e36" : "#1d4ed8";
            const allPts = stops.map((s) => `${s.x},${s.y}`).join(" ");
            const truck = getTruckCoords(state.areas, state.trips, route.id);
            const completedPts = stops
              .filter((_, i) => i <= Math.max(0, truck.currentIdx - 1))
              .map((s) => `${s.x},${s.y}`);
            completedPts.push(`${truck.x},${truck.y}`);
            return (
              <g key={route.id}>
                <polyline points={allPts} fill="none" stroke={color} strokeWidth="5" strokeOpacity="0.24" strokeDasharray="8 7" strokeLinecap="round" strokeLinejoin="round" />
                {trip?.active && (
                  <polyline points={completedPts.join(" ")} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
                )}
              </g>
            );
          })}

          {showOverflow &&
            state.overflowReports.map((rep) => {
              const a = state.areas.find((x) => x.id === rep.areaId);
              if (!a) return null;
              return (
                <g key={rep.id} transform={`translate(${a.x + 18}, ${a.y - 18})`}>
                  <circle r="9" fill="#dc2626" stroke="#fff" strokeWidth="2" />
                  <text y="3.5" textAnchor="middle" fill="#fff" fontSize="10" fontWeight="800">!</text>
                </g>
              );
            })}

          {stopsToShow.map((stop) => {
            const stObj = state.trips[stop.routeId]?.stopStatuses?.[stop.id] || { status: "pending" };
            const st = stObj.status;
            const isUser = stop.id === highlightAreaId;
            const isSelected = stop.id === selectedStopId;
            const fill = st === "completed" ? (stObj.needsConfirmation ? "#0d9488" : "#16a34a") : st === "delayed" ? "#d97706" : "#ffffff";
            const stroke = st === "completed" ? (stObj.needsConfirmation ? "#0f766e" : "#14532d") : st === "delayed" ? "#92400e" : "#155e36";
            const textFill = st === "pending" ? "#102016" : "#ffffff";
            const label = stop.name.length > 15 ? `${stop.name.slice(0, 14)}…` : stop.name;
            const fencePx = Math.max(20, Math.min(38, Math.round((stop.geofenceRadius || 100) * 0.28)));
            return (
              <g
                key={stop.id}
                style={{ cursor: "pointer" }}
                onClick={() => setSelectedStopId((cur) => (cur === stop.id ? null : stop.id))}
              >
                {showGeofences && (
                  <circle
                    cx={stop.x}
                    cy={stop.y}
                    r={fencePx}
                    fill={st === "completed" ? "rgba(16,185,129,0.08)" : "rgba(13,148,136,0.06)"}
                    stroke={stObj.needsConfirmation ? "#0d9488" : "rgba(13,148,136,0.45)"}
                    strokeWidth="1.4"
                    strokeDasharray="4 3"
                  />
                )}
                {isUser && <circle cx={stop.x} cy={stop.y} r="22" fill="rgba(29,78,216,0.16)" stroke="#1d4ed8" strokeWidth="2" strokeDasharray="4 3" />}
                {isSelected && <circle cx={stop.x} cy={stop.y} r="18" fill="none" stroke="#102016" strokeWidth="2" />}
                <circle cx={stop.x} cy={stop.y} r="12" fill={fill} stroke={stroke} strokeWidth="2.5" />
                <text x={stop.x} y={stop.y + 4} textAnchor="middle" fontSize="11" fontWeight="800" fill={textFill}>
                  {st === "completed" ? (stObj.needsConfirmation ? "?" : "✓") : stop.order}
                </text>
                <rect x={stop.x - 46} y={stop.y + 15} width="92" height="17" rx="5" fill="rgba(255,255,255,0.9)" stroke="rgba(16,32,22,0.12)" />
                <text x={stop.x} y={stop.y + 27} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#102016">{label}</text>
              </g>
            );
          })}

          {visibleRoutes.map((route, rIdx) => {
            const trip = state.trips[route.id];
            if (!trip?.active) return null;
            const pos = getTruckCoords(state.areas, state.trips, route.id);
            const stale = isTripStale(trip, nowMs);
            const veh = state.vehicles.find((v) => v.id === route.vehicleId);
            const color = stale ? "#475569" : trip.delayMinutes >= 8 ? "#d97706" : rIdx === 0 ? "#14532d" : "#1d4ed8";
            return (
              <g key={`trk-${route.id}`} transform={`translate(${pos.x}, ${pos.y})`}>
                {!stale && (
                  <circle r="24" fill={color} fillOpacity="0.18">
                    <animate attributeName="r" values="16;28;16" dur="2.2s" repeatCount="indefinite" />
                    <animate attributeName="fill-opacity" values="0.28;0.04;0.28" dur="2.2s" repeatCount="indefinite" />
                  </circle>
                )}
                <circle r="16" fill={color} stroke="#fff" strokeWidth="3" />
                <text y="4" textAnchor="middle" fontSize="12" fill="#fff">🚛</text>
                <rect x="-38" y="-34" width="76" height="16" rx="5" fill={color} />
                <text y="-23" textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff">
                  {(veh ? veh.reg.slice(-4) : "TRK") + (stale ? " · STALE" : "")}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="map-attribution">Offline Vector View · Production target: Leaflet + OpenStreetMap</div>
      </div>

      <div className="map-legend">
        <div className="legend-items">
          <span className="legend-item"><span className="legend-swatch" style={{ background: "#16a34a" }} />Completed</span>
          {showGeofences && <span className="legend-item"><span className="legend-swatch" style={{ background: "#0d9488" }} />Geofence Auto</span>}
          <span className="legend-item"><span className="legend-swatch" style={{ background: "#d97706" }} />Delayed</span>
          <span className="legend-item"><span className="legend-swatch" style={{ background: "#fff", border: "2px solid #155e36" }} />Pending</span>
          {highlightAreaId && <span className="legend-item"><span className="legend-swatch" style={{ background: "#1d4ed8" }} />Your Area</span>}
          {showOverflow && <span className="legend-item"><span className="legend-swatch" style={{ background: "#dc2626" }} />Overflow Report</span>}
        </div>
        <span className="tabular" style={{ fontWeight: 600 }}>Zoom {Math.round(zoom * 100)}%</span>
      </div>
    </div>
  );
}
