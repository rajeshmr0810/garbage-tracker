import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { PinIcon } from "./Icons.jsx";
import {
  DEFAULT_WORLD_CENTER,
  DEFAULT_WORLD_ZOOM,
  GLOBAL_OVERVIEW_CENTER,
  GLOBAL_OVERVIEW_ZOOM,
  MAP_LAYERS,
  reverseGeocode,
  searchPlaces
} from "../lib/geocoding.js";

/**
 * Interactive worldwide map picker (zero API keys):
 * - Single-pin mode (`onPickLocation`): click or drag pin to pick an area/stop.
 * - Multi-stop mode (`multiStops` + `onAddStop`): click repeatedly to plot a full route path!
 */
export default function LocationPickerMap({
  lat,
  lng,
  focusTarget = null,
  onPickLocation,
  multiStops = null,
  onAddStop = null,
  height = 240,
  placeholder = "Search any city, town, ward or street…"
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const markerRef = useRef(null);
  const routeLayerRef = useRef(null);
  const onPickRef = useRef(onPickLocation);
  const onAddRef = useRef(onAddStop);
  onPickRef.current = onPickLocation;
  onAddRef.current = onAddStop;

  const isMulti = Array.isArray(multiStops) && typeof onAddStop === "function";

  const [layerKey, setLayerKey] = useState("street");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);

  const handleCoordPick = async (pickedLat, pickedLng, fly = false) => {
    const cleanLat = Number(pickedLat);
    const cleanLng = Number(pickedLng);
    if (!Number.isFinite(cleanLat) || !Number.isFinite(cleanLng)) return;

    if (fly && mapRef.current) {
      mapRef.current.flyTo([cleanLat, cleanLng], 15, { duration: 0.6 });
    }

    let place = null;
    try {
      place = await reverseGeocode(cleanLat, cleanLng);
    } catch {
      place = null;
    }

    if (isMulti) {
      onAddRef.current({
        lat: Number(cleanLat.toFixed(6)),
        lng: Number(cleanLng.toFixed(6)),
        name: place?.name || `Stop ${multiStops.length + 1}`,
        street: place?.street || place?.label || "",
        ward: place?.ward || ""
      });
    } else if (onPickRef.current) {
      onPickRef.current({
        lat: Number(cleanLat.toFixed(6)),
        lng: Number(cleanLng.toFixed(6)),
        place
      });
    }
  };

  // Init Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const hasCoords =
      !isMulti &&
      Number.isFinite(Number(lat)) &&
      Number.isFinite(Number(lng)) &&
      !(Number(lat) === 0 && Number(lng) === 0);

    const map = L.map(containerRef.current, {
      center: hasCoords ? [Number(lat), Number(lng)] : DEFAULT_WORLD_CENTER,
      zoom: hasCoords ? 15 : DEFAULT_WORLD_ZOOM,
      minZoom: 2,
      maxZoom: 20,
      worldCopyJump: true,
      zoomControl: false
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    const initLayer = MAP_LAYERS.street;
    tileRef.current = L.tileLayer(initLayer.url, {
      attribution: initLayer.attribution,
      subdomains: initLayer.subdomains || [],
      maxZoom: initLayer.maxZoom || 20
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);

    map.on("click", (e) => {
      handleCoordPick(e.latlng.lat, e.latlng.lng, false);
    });

    mapRef.current = map;
    const t = setTimeout(() => {
      if (mapRef.current === map) map.invalidateSize();
    }, 180);

    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      markerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // Swap tile layer cleanly (recreates layer so subdomains, maxZoom & attribution match)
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

  // Smoothly fly to coordinates chosen via the State -> District -> Taluk -> Ward selector
  useEffect(() => {
    if (!mapRef.current || !focusTarget) return;
    const fLat = Number(focusTarget.lat);
    const fLng = Number(focusTarget.lng);
    if (!Number.isFinite(fLat) || !Number.isFinite(fLng)) return;
    mapRef.current.flyTo([fLat, fLng], focusTarget.zoom || 14, { duration: 0.65 });
  }, [focusTarget]);

  // Single-pin marker sync
  useEffect(() => {
    const map = mapRef.current;
    if (!map || isMulti) return;

    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || (nLat === 0 && nLng === 0)) {
      return;
    }

    const icon = L.divIcon({
      className: "cw-marker-wrap",
      html: `<div class="cw-picker-pin"></div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });

    if (!markerRef.current) {
      const m = L.marker([nLat, nLng], { icon, draggable: true }).addTo(map);
      m.on("dragend", () => {
        const p = m.getLatLng();
        handleCoordPick(p.lat, p.lng, false);
      });
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([nLat, nLng]);
    }
  }, [lat, lng, isMulti]);

  // Multi-stop route preview sync
  useEffect(() => {
    const map = mapRef.current;
    const group = routeLayerRef.current;
    if (!map || !group || !isMulti) return;

    group.clearLayers();
    if (!multiStops.length) return;

    const pts = multiStops.map((s) => [Number(s.lat), Number(s.lng)]);
    if (pts.length >= 2) {
      L.polyline(pts, { color: "#059669", weight: 4, opacity: 0.85 }).addTo(group);
    }
    multiStops.forEach((s, idx) => {
      const icon = L.divIcon({
        className: "cw-marker-wrap",
        html: `<div class="cw-stop-pin pending">${idx + 1}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });
      L.marker([Number(s.lat), Number(s.lng)], { icon })
        .bindTooltip(`${idx + 1}. ${s.name}`)
        .addTo(group);
    });
  }, [multiStops, isMulti]);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      const hits = await searchPlaces(query.trim(), { limit: 6 });
      setResults(hits);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const selectResult = (item) => {
    setResults([]);
    setQuery(item.label);
    if (mapRef.current) {
      mapRef.current.flyTo([item.lat, item.lng], item.street && item.street !== item.city ? 15 : 13, {
        duration: 0.7
      });
    }
    if (isMulti) {
      onAddRef.current({
        lat: Number(item.lat.toFixed(6)),
        lng: Number(item.lng.toFixed(6)),
        name: item.name,
        street: item.street,
        ward: item.ward
      });
    } else if (onPickRef.current) {
      onPickRef.current({
        lat: Number(item.lat.toFixed(6)),
        lng: Number(item.lng.toFixed(6)),
        place: item
      });
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        handleCoordPick(pos.coords.latitude, pos.coords.longitude, true);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, timeout: 9000 }
    );
  };

  return (
    <div className="picker-wrap">
      <div className="picker-toolbar">
        <div className="picker-search">
          <input
            type="text"
            className="input"
            style={{ minHeight: 34, padding: "5px 10px", fontSize: 13 }}
            placeholder={placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSearch(e);
              }
            }}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleSearch}
            disabled={searching}
          >
            {searching ? "…" : "Search"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => mapRef.current?.flyTo(DEFAULT_WORLD_CENTER, DEFAULT_WORLD_ZOOM, { duration: 0.6 })}
            title="Show full India overview"
          >
            India
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => mapRef.current?.flyTo(GLOBAL_OVERVIEW_CENTER, GLOBAL_OVERVIEW_ZOOM, { duration: 0.6 })}
            title="Show full world map"
          >
            World
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleUseGps}
            disabled={locating}
            title="Use my live GPS location"
          >
            <PinIcon /> {locating ? "…" : "GPS"}
          </button>
          {results.length > 0 && (
            <div className="picker-results" role="listbox">
              {results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="picker-result-item"
                  onClick={() => selectResult(item)}
                >
                  <strong>{item.name}</strong>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="map-layer-toggle">
          {Object.values(MAP_LAYERS).map((l) => (
            <button
              key={l.id}
              type="button"
              className={`map-layer-btn ${layerKey === l.id ? "active" : ""}`}
              onClick={() => setLayerKey(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      <div className="picker-canvas" style={{ height }}>
        <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      </div>
      <div className="help" style={{ marginTop: 4 }}>
        {isMulti
          ? "Search any city/area above, then click on the map to add ordered stops along the route."
          : "Search any city/street above, click anywhere on the map, or drag the pin to auto-fill coordinates."}
      </div>
    </div>
  );
}
