import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { PinIcon, RefreshIcon } from "./Icons.jsx";
import { getDistanceMeters, getRouteStops, isTripStale } from "../data/seedData.js";
import {
  DEFAULT_WORLD_CENTER,
  DEFAULT_WORLD_ZOOM,
  GLOBAL_OVERVIEW_CENTER,
  GLOBAL_OVERVIEW_ZOOM,
  MAP_LAYERS,
  searchPlaces
} from "../lib/geocoding.js";

function formatDist(meters) {
  if (!Number.isFinite(meters)) return "";
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

function getTruckLatLng(areas, trips, routeId) {
  const stops = getRouteStops(areas, routeId);
  const trip = trips?.[routeId];

  const firstIncomplete = stops.findIndex(
    (s) => (trip?.stopStatuses?.[s.id]?.status || "pending") !== "completed"
  );
  const currentIdx = stops.length ? (firstIncomplete === -1 ? stops.length - 1 : firstIncomplete) : 0;

  // Always prefer real live GPS coordinates from the driver, even before stops are pinned
  if (
    trip &&
    trip.lastLat != null &&
    trip.lastLng != null &&
    Number.isFinite(Number(trip.lastLat)) &&
    Number.isFinite(Number(trip.lastLng)) &&
    !(Number(trip.lastLat) === 0 && Number(trip.lastLng) === 0)
  ) {
    return {
      lat: Number(trip.lastLat),
      lng: Number(trip.lastLng),
      currentIdx,
      isLiveGps: true
    };
  }

  if (!stops.length) return null;

  if (stops.length === 1 || firstIncomplete === -1) {
    const s = stops[currentIdx];
    return { lat: s.lat, lng: s.lng, currentIdx, isLiveGps: false };
  }

  const rawSeg = Math.max(0, firstIncomplete - 0.55 + ((trip?.progress || 0) % 0.45));
  const clamped = Math.min(stops.length - 1, Math.max(0, rawSeg));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(stops.length - 1, i0 + 1);
  const frac = clamped - i0;
  return {
    lat: stops[i0].lat + (stops[i1].lat - stops[i0].lat) * frac,
    lng: stops[i0].lng + (stops[i1].lng - stops[i0].lng) * frac,
    currentIdx,
    isLiveGps: false
  };
}

function mapsSearchUrl(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

function mapsDirectionsUrl(destLat, destLng, origin = null) {
  const base = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${destLat},${destLng}`)}`;
  if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
    return `${base}&origin=${encodeURIComponent(`${origin.lat},${origin.lng}`)}`;
  }
  return base;
}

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
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const layerGroupRef = useRef(null);
  const userGroupRef = useRef(null);
  const lastStopsKeyRef = useRef("");

  const [layerKey, setLayerKey] = useState("street");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [userLocation, setUserLocation] = useState(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState("");
  const [zoomPct, setZoomPct] = useState(DEFAULT_WORLD_ZOOM);

  const visibleRoutes = routeId
    ? state.routes.filter((r) => r.id === routeId)
    : state.routes;
  const stopsToShow = routeId ? getRouteStops(state.areas, routeId) : state.areas;

  const nearestStop =
    userLocation && stopsToShow.length
      ? stopsToShow
          .map((s) => ({
            stop: s,
            dist: getDistanceMeters(userLocation.lat, userLocation.lng, s.lat, s.lng)
          }))
          .sort((a, b) => a.dist - b.dist)[0]
      : null;

  // Initialize Leaflet map once — neutral wide view when no stops exist yet
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const first = stopsToShow[0];
    const map = L.map(containerRef.current, {
      center: first ? [first.lat, first.lng] : DEFAULT_WORLD_CENTER,
      zoom: first ? 14 : DEFAULT_WORLD_ZOOM,
      minZoom: 2,
      maxZoom: 20,
      worldCopyJump: true,
      zoomControl: false,
      scrollWheelZoom: true
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    const initLayer = MAP_LAYERS.street;
    tileRef.current = L.tileLayer(initLayer.url, {
      attribution: initLayer.attribution,
      subdomains: initLayer.subdomains || [],
      maxZoom: initLayer.maxZoom || 20
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    userGroupRef.current = L.layerGroup().addTo(map);
    map.on("zoomend", () => setZoomPct(map.getZoom()));

    mapRef.current = map;
    const resizeTimer = setTimeout(() => {
      if (mapRef.current === map) map.invalidateSize();
    }, 150);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerGroupRef.current = null;
      userGroupRef.current = null;
      lastStopsKeyRef.current = "";
    };
  }, []);

  // Switch Map / Satellite / Terrain / Classic layers cleanly (recreates layer for subdomains & attribution)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const layer = MAP_LAYERS[layerKey] || MAP_LAYERS.street;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    tileRef.current = L.tileLayer(layer.url, {
      attribution: layer.attribution,
      subdomains: layer.subdomains || [],
      maxZoom: layer.maxZoom || 20
    }).addTo(map);
    tileRef.current.bringToBack();
  }, [layerKey]);

  // Draw routes, geofence circles, stop pins, overflow markers & live trucks
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];

    // Route polylines + assigned From → To endpoint markers
    const endpointKeys = [];
    visibleRoutes.forEach((route, rIdx) => {
      const stops = getRouteStops(state.areas, route.id);
      const hasOrigin =
        route.origin &&
        route.origin.lat != null &&
        route.origin.lng != null &&
        Number.isFinite(Number(route.origin.lat)) &&
        Number.isFinite(Number(route.origin.lng));
      const hasDest =
        route.destination &&
        route.destination.lat != null &&
        route.destination.lng != null &&
        Number.isFinite(Number(route.destination.lat)) &&
        Number.isFinite(Number(route.destination.lng));

      const trip = state.trips[route.id];
      const palette = ["#059669", "#2563eb", "#d97706", "#7c3aed", "#db2777"];
      const color = palette[rIdx % palette.length];
      const latlngs = [
        ...(hasOrigin ? [[Number(route.origin.lat), Number(route.origin.lng)]] : []),
        ...stops.map((s) => [s.lat, s.lng]),
        ...(hasDest ? [[Number(route.destination.lat), Number(route.destination.lng)]] : [])
      ];

      if (latlngs.length >= 2) {
        L.polyline(latlngs, {
          color,
          weight: 4,
          opacity: 0.55,
          dashArray: "8 8",
          lineCap: "round",
          lineJoin: "round"
        }).addTo(group);
      }

      if (hasOrigin) {
        const oLat = Number(route.origin.lat);
        const oLng = Number(route.origin.lng);
        bounds.push([oLat, oLng]);
        endpointKeys.push(`${route.id}:O:${oLat}:${oLng}`);
        const originIcon = L.divIcon({
          className: "cw-marker-wrap",
          html: `<div style="background:#059669;color:#fff;font-size:10px;font-weight:800;padding:3px 7px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3);white-space:nowrap;">FROM</div>`,
          iconSize: [48, 22],
          iconAnchor: [24, 11]
        });
        L.marker([oLat, oLng], { icon: originIcon, zIndexOffset: 220 })
          .bindPopup(`
            <div class="cw-popup">
              <div class="cw-popup-title" style="color:#059669;">Start (From): ${route.origin.name}</div>
              <div class="cw-popup-sub">${route.name}</div>
              <div class="cw-popup-sub tabular">${oLat.toFixed(5)}, ${oLng.toFixed(5)}</div>
              <div class="cw-popup-links">
                <a href="${mapsSearchUrl(oLat, oLng)}" target="_blank" rel="noopener noreferrer">View Pin ↗</a>
              </div>
            </div>
          `)
          .addTo(group);
      }

      if (hasDest) {
        const dLat = Number(route.destination.lat);
        const dLng = Number(route.destination.lng);
        bounds.push([dLat, dLng]);
        endpointKeys.push(`${route.id}:D:${dLat}:${dLng}`);
        const destIcon = L.divIcon({
          className: "cw-marker-wrap",
          html: `<div style="background:#1d4ed8;color:#fff;font-size:10px;font-weight:800;padding:3px 8px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.3);white-space:nowrap;">TO</div>`,
          iconSize: [36, 22],
          iconAnchor: [18, 11]
        });
        L.marker([dLat, dLng], { icon: destIcon, zIndexOffset: 220 })
          .bindPopup(`
            <div class="cw-popup">
              <div class="cw-popup-title" style="color:#1d4ed8;">Destination (To): ${route.destination.name}</div>
              <div class="cw-popup-sub">${route.name}</div>
              <div class="cw-popup-sub tabular">${dLat.toFixed(5)}, ${dLng.toFixed(5)}</div>
              <div class="cw-popup-links">
                <a href="${mapsDirectionsUrl(dLat, dLng, hasOrigin ? { lat: Number(route.origin.lat), lng: Number(route.origin.lng) } : userLocation)}" target="_blank" rel="noopener noreferrer">Directions ↗</a>
              </div>
            </div>
          `)
          .addTo(group);
      }

      if (trip?.active && stops.length >= 2) {
        const truckPos = getTruckLatLng(state.areas, state.trips, route.id);
        if (truckPos) {
          const completedLatLngs = stops
            .filter((_, i) => i <= Math.max(0, truckPos.currentIdx - 1))
            .map((s) => [s.lat, s.lng]);
          completedLatLngs.push([truckPos.lat, truckPos.lng]);

          L.polyline(completedLatLngs, {
            color,
            weight: 5,
            opacity: 0.92,
            lineCap: "round",
            lineJoin: "round"
          }).addTo(group);
        }
      }
    });

    // Overflow report markers
    if (showOverflow) {
      (state.overflowReports || []).forEach((rep) => {
        const a = state.areas.find((x) => x.id === rep.areaId);
        const lat = Number.isFinite(Number(rep.lat)) ? Number(rep.lat) : a?.lat;
        const lng = Number.isFinite(Number(rep.lng)) ? Number(rep.lng) : a?.lng;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        const icon = L.divIcon({
          className: "cw-marker-wrap",
          html: `<div class="cw-overflow-pin">!</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        L.marker([lat, lng], { icon, zIndexOffset: 250 })
          .bindPopup(`
            <div class="cw-popup">
              <div class="cw-popup-title" style="color:#be123c;">${rep.id} · ${rep.category}</div>
              <div class="cw-popup-meta">Severity: <strong>${rep.severity}</strong> · ${rep.confirmations} confirm(s)</div>
              ${rep.description ? `<div class="cw-popup-sub">${rep.description}</div>` : ""}
              <div class="cw-popup-links">
                <a href="${mapsDirectionsUrl(lat, lng, userLocation)}" target="_blank" rel="noopener noreferrer">Directions ↗</a>
              </div>
            </div>
          `)
          .addTo(group);
      });
    }

    // Stop markers & geofence circles
    stopsToShow.forEach((stop) => {
      const stObj = state.trips[stop.routeId]?.stopStatuses?.[stop.id] || { status: "pending" };
      const st = stObj.status;
      const isUser = stop.id === highlightAreaId;
      const statusClass =
        st === "completed"
          ? stObj.needsConfirmation
            ? "geo"
            : "done"
          : st === "delayed"
          ? "delayed"
          : "pending";
      const symbol = st === "completed" ? (stObj.needsConfirmation ? "?" : "✓") : stop.order;
      bounds.push([stop.lat, stop.lng]);

      if (showGeofences) {
        L.circle([stop.lat, stop.lng], {
          radius: stop.geofenceRadius || 100,
          color: stObj.needsConfirmation ? "#0d9488" : "#059669",
          weight: 1.5,
          dashArray: "5 4",
          fillColor: st === "completed" ? "#10b981" : "#0d9488",
          fillOpacity: 0.12
        }).addTo(group);
      }

      const icon = L.divIcon({
        className: "cw-marker-wrap",
        html: `<div class="cw-stop-pin ${statusClass} ${isUser ? "user-area" : ""}">${symbol}</div>`,
        iconSize: [isUser ? 34 : 28, isUser ? 34 : 28],
        iconAnchor: [isUser ? 17 : 14, isUser ? 17 : 14]
      });

      L.marker([stop.lat, stop.lng], { icon, zIndexOffset: isUser ? 200 : 100 })
        .bindPopup(`
          <div class="cw-popup">
            <div class="cw-popup-title">${stop.name}</div>
            <div class="cw-popup-sub">${stop.ward} · ${stop.street}</div>
            <div class="cw-popup-meta">
              Stop #${stop.order} · ${st.toUpperCase()} · Sched ${stop.scheduledTime}
            </div>
            <div class="cw-popup-sub">
              Geofence: ${stop.geofenceRadius || 100}m${stObj.autoCompleted ? " · Auto-detected" : ""}
            </div>
            <div class="cw-popup-sub tabular">${stop.lat.toFixed(5)}, ${stop.lng.toFixed(5)}</div>
            <div class="cw-popup-links">
              <a href="${mapsDirectionsUrl(stop.lat, stop.lng, userLocation)}" target="_blank" rel="noopener noreferrer">Directions ↗</a>
              <a href="${mapsSearchUrl(stop.lat, stop.lng)}" target="_blank" rel="noopener noreferrer">View Pin ↗</a>
            </div>
          </div>
        `)
        .addTo(group);
    });

    // Live truck markers (shown for active trips or any route with live GPS coords)
    const liveTruckKeys = [];
    visibleRoutes.forEach((route, rIdx) => {
      const trip = state.trips[route.id];
      if (!trip?.active) return;
      const pos = getTruckLatLng(state.areas, state.trips, route.id);
      if (!pos) return;
      const stale = isTripStale(trip, nowMs);
      const veh = state.vehicles.find((v) => v.id === route.vehicleId);
      const bg = stale
        ? "#475569"
        : trip.delayMinutes >= 8
        ? "#d97706"
        : rIdx === 0
        ? "#065f46"
        : "#1d4ed8";
      const label = (veh ? veh.reg.slice(-4) : "TRK") + (stale ? " · STALE" : "");
      bounds.push([pos.lat, pos.lng]);
      if (pos.isLiveGps) {
        liveTruckKeys.push(`${route.id}:live`);
      }

      const icon = L.divIcon({
        className: "cw-marker-wrap",
        html: `
          <div class="cw-truck-pin ${stale ? "stale" : ""}" style="--trk-color:${bg};">
            <span class="cw-truck-tag">${label}</span>
            <span class="cw-truck-dot">🚛</span>
          </div>`,
        iconSize: [78, 52],
        iconAnchor: [39, 36]
      });

      L.marker([pos.lat, pos.lng], { icon, zIndexOffset: 400 })
        .bindPopup(`
          <div class="cw-popup">
            <div class="cw-popup-title">🚛 ${veh?.reg || "Collection Vehicle"}</div>
            <div class="cw-popup-sub">${route.name}</div>
            <div class="cw-popup-meta">
              ${stale ? "⚠️ GPS stale — schedule fallback" : pos.isLiveGps ? "🟢 Live GPS signal" : "📍 Route estimate"}
              ${trip.delayMinutes ? ` · +${trip.delayMinutes}m delay` : ""}
            </div>
            <div class="cw-popup-sub tabular">${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}</div>
            <div class="cw-popup-links">
              <a href="${mapsDirectionsUrl(pos.lat, pos.lng, userLocation)}" target="_blank" rel="noopener noreferrer">Navigate ↗</a>
            </div>
          </div>
        `)
        .addTo(group);
    });

    // Auto-fit whenever the set of stops, From/To endpoints, or live truck changes
    const stopsKey = `${stopsToShow.map((s) => `${s.id}:${s.lat}:${s.lng}`).join("|")}||${endpointKeys.join(",")}||${liveTruckKeys.join(",")}`;
    if (stopsKey !== lastStopsKeyRef.current) {
      lastStopsKeyRef.current = stopsKey;
      if (bounds.length > 0) {
        map.fitBounds(bounds, { padding: [42, 42], maxZoom: 15 });
      }
    }
  }, [
    state.areas,
    state.routes,
    state.trips,
    state.vehicles,
    state.overflowReports,
    routeId,
    highlightAreaId,
    showOverflow,
    showGeofences,
    nowMs,
    userLocation
  ]);

  // Draw user live GPS location marker & accuracy circle
  useEffect(() => {
    const map = mapRef.current;
    const group = userGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (!userLocation) return;

    L.circle([userLocation.lat, userLocation.lng], {
      radius: Math.max(20, Math.min(400, userLocation.accuracy || 40)),
      color: "#2563eb",
      weight: 1,
      opacity: 0.45,
      fillColor: "#3b82f6",
      fillOpacity: 0.14
    }).addTo(group);

    const icon = L.divIcon({
      className: "cw-marker-wrap",
      html: `<div class="cw-user-dot"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });

    L.marker([userLocation.lat, userLocation.lng], { icon, zIndexOffset: 500 })
      .bindPopup(`<div class="cw-popup"><div class="cw-popup-title">Your Live Location</div><div class="cw-popup-sub tabular">${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}</div></div>`)
      .addTo(group);

    map.flyTo([userLocation.lat, userLocation.lng], Math.max(map.getZoom(), 14), { duration: 0.6 });
  }, [userLocation]);

  const hasActiveTruckPos = visibleRoutes.some((r) => {
    const t = state.trips[r.id];
    return t?.active && Boolean(getTruckLatLng(state.areas, state.trips, r.id));
  });

  const handleFit = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts = stopsToShow.map((s) => [s.lat, s.lng]);
    visibleRoutes.forEach((r) => {
      if (!state.trips[r.id]?.active) return;
      const pos = getTruckLatLng(state.areas, state.trips, r.id);
      if (pos) pts.push([pos.lat, pos.lng]);
    });
    if (userLocation) pts.push([userLocation.lat, userLocation.lng]);
    if (pts.length > 0) {
      map.fitBounds(pts, { padding: [52, 52], maxZoom: 15 });
    } else {
      map.flyTo(DEFAULT_WORLD_CENTER, DEFAULT_WORLD_ZOOM, { duration: 0.6 });
    }
  };

  const handleIndiaOverview = () => {
    setSearchResults([]);
    mapRef.current?.flyTo(DEFAULT_WORLD_CENTER, DEFAULT_WORLD_ZOOM, { duration: 0.6 });
  };

  const handleWorldOverview = () => {
    setSearchResults([]);
    mapRef.current?.flyTo(GLOBAL_OVERVIEW_CENTER, GLOBAL_OVERVIEW_ZOOM, { duration: 0.6 });
  };

  const handleLocateMe = () => {
    setLocError("");
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocError("Geolocation is not supported in this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy
        });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setLocError(
          err.code === 1
            ? "Location permission denied. Allow location access in browser settings."
            : "Could not read your GPS position. Try again."
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    try {
      const hits = await searchPlaces(searchQuery.trim(), { limit: 6 });
      setSearchResults(hits);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const jumpToPlace = (item) => {
    setSearchResults([]);
    setSearchQuery(item.label);
    if (mapRef.current) {
      mapRef.current.flyTo([item.lat, item.lng], item.street && item.street !== item.city ? 15 : 12, {
        duration: 0.7
      });
    }
  };

  return (
    <div className="card map-card gmap-style">
      <div className="map-head">
        <div>
          <div className="card-title" style={{ fontSize: 15 }}>{title}</div>
          <div className="card-sub">Interactive Google-style map · Road, Satellite &amp; Terrain views</div>
        </div>
        <div className="row-wrap" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleIndiaOverview}
            title="Show full India overview"
          >
            India
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleWorldOverview}
            title="Show full world map"
          >
            World
          </button>
          {(stopsToShow.length > 0 || hasActiveTruckPos) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleFit}
              title="Fit all route stops and live vehicles on screen"
            >
              {stopsToShow.length > 0 ? "Fit Stops" : "Fit Truck"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleLocateMe}
            disabled={locating}
            title="Show your live GPS location & nearest stop"
          >
            <PinIcon /> {locating ? "Locating…" : "My Location"}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={onRefresh}>
            <RefreshIcon /> Refresh
          </button>
        </div>
      </div>

      {(userLocation || locError) && (
        <div className={`map-loc-bar ${locError ? "error" : ""}`}>
          {locError ? (
            <span>{locError}</span>
          ) : (
            <>
              <span className="tabular">
                <strong>Your GPS:</strong> {userLocation.lat.toFixed(5)}, {userLocation.lng.toFixed(5)}
                {nearestStop && (
                  <>
                    {" "}· Nearest stop: <strong>{nearestStop.stop.name}</strong> ({formatDist(nearestStop.dist)})
                  </>
                )}
              </span>
              {nearestStop && (
                <a
                  href={mapsDirectionsUrl(nearestStop.stop.lat, nearestStop.stop.lng, userLocation)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="map-inline-link"
                >
                  Directions ↗
                </a>
              )}
            </>
          )}
        </div>
      )}

      <div className={`map-viewport ${sizeClass}`}>
        <div className="gmap-overlay-top">
          <form onSubmit={handleSearch} className="gmap-search-pill">
            <span className="gmap-search-icon" aria-hidden="true">⌕</span>
            <input
              type="text"
              className="gmap-search-input"
              placeholder="Search any state, district, taluk, ward, or street…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="gmap-search-clear"
                onClick={() => {
                  setSearchQuery("");
                  setSearchResults([]);
                }}
                aria-label="Clear search"
              >
                ×
              </button>
            )}
            <button type="submit" className="gmap-search-go" disabled={searching}>
              {searching ? "…" : "Search"}
            </button>
            {searchResults.length > 0 && (
              <div className="picker-results" role="listbox">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="picker-result-item"
                    onClick={() => jumpToPlace(item)}
                  >
                    <strong>{item.name}</strong>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </form>

          <div className="gmap-layer-pill" role="tablist" aria-label="Map layer">
            {Object.values(MAP_LAYERS).map((l) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={layerKey === l.id}
                className={`gmap-layer-btn ${layerKey === l.id ? "active" : ""}`}
                onClick={() => setLayerKey(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        {stopsToShow.length === 0 && !hasActiveTruckPos && (
          <div className="gmap-empty-chip">
            Overall Map View · Add stops to a route or start a live trip
          </div>
        )}

        <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      </div>

      <div className="map-legend">
        <div className="legend-items">
          <span className="legend-item"><span className="legend-swatch" style={{ background: "#16a34a" }} />Completed</span>
          {showGeofences && <span className="legend-item"><span className="legend-swatch" style={{ background: "#0d9488" }} />Geofence Auto</span>}
          <span className="legend-item"><span className="legend-swatch" style={{ background: "#d97706" }} />Delayed</span>
          <span className="legend-item"><span className="legend-swatch" style={{ background: "#fff", border: "2px solid #059669" }} />Pending</span>
          {highlightAreaId && <span className="legend-item"><span className="legend-swatch" style={{ background: "#2563eb" }} />Your Area</span>}
          {showOverflow && <span className="legend-item"><span className="legend-swatch" style={{ background: "#dc2626" }} />Overflow Report</span>}
        </div>
        <span className="tabular" style={{ fontWeight: 600 }}>Zoom {zoomPct}×</span>
      </div>
    </div>
  );
}
