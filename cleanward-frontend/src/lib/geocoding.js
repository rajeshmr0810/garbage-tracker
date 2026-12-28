/**
 * Free, zero-API-key worldwide place search & reverse geocoding using Photon (OpenStreetMap).
 */

const PHOTON_BASE = "https://photon.komoot.io";

function formatFeature(feature) {
  const p = feature?.properties || {};
  const coords = feature?.geometry?.coordinates || [0, 0];
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);

  const name = p.name || p.street || p.suburb || p.district || p.city || "";
  const streetParts = [p.housenumber, p.street || p.road].filter(Boolean);
  const street = streetParts.join(" ") || p.suburb || p.locality || name;
  const ward = p.district || p.suburb || p.city || p.county || p.state || "";
  const locationTail = [p.city || p.county, p.state, p.country].filter(Boolean);
  const label = [name, ...locationTail.filter((x) => x !== name)].join(", ");

  return {
    id: `${p.osm_type || "x"}-${p.osm_id || `${lat}-${lng}`}`,
    name: name || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    street: street || name || "",
    ward: ward || "",
    city: p.city || p.county || "",
    state: p.state || "",
    country: p.country || "",
    label: label || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    lat,
    lng
  };
}

export async function searchPlaces(query, { limit = 6, signal } = {}) {
  const q = String(query || "").trim();
  if (q.length < 2) return [];

  const url = `${PHOTON_BASE}/api/?q=${encodeURIComponent(q)}&limit=${limit}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const data = await res.json();
  return (data.features || []).map(formatFeature).filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lng));
}

export async function reverseGeocode(lat, lng, { signal } = {}) {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return null;

  const url = `${PHOTON_BASE}/reverse?lat=${encodeURIComponent(nLat)}&lon=${encodeURIComponent(nLng)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const data = await res.json();
  const first = data?.features?.[0];
  return first ? formatFeature(first) : null;
}

/**
 * Fetches real sub-districts / taluks / towns inside a State + District via Photon (OpenStreetMap).
 */
export async function fetchSubdistrictsForDistrict(stateName, districtName) {
  if (!districtName) return [];
  try {
    const hits = await searchPlaces(`${districtName} taluk ${stateName || ""} India`, { limit: 12 });
    const names = new Set();
    hits.forEach((h) => {
      if (h.name && h.name.toLowerCase() !== districtName.toLowerCase()) {
        names.add(h.name.replace(/\s+(taluk|taluka|tehsil|mandal)$/i, "").trim());
      }
      if (h.city && h.city.toLowerCase() !== districtName.toLowerCase()) {
        names.add(h.city);
      }
    });
    return Array.from(names).filter(Boolean).slice(0, 20);
  } catch {
    return [];
  }
}

/**
 * Fetches real wards, localities, extensions & areas inside a chosen Taluk via Photon (OpenStreetMap).
 */
export async function fetchLocalitiesForTaluk(stateName, districtName, talukName) {
  if (!talukName) return [];
  try {
    const hits = await searchPlaces(`${talukName} ${districtName || ""} ${stateName || ""} India`, { limit: 15 });
    const unique = [];
    const seen = new Set();
    for (const h of hits) {
      const key = (h.name || "").toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push({ name: h.name, street: h.street, lat: h.lat, lng: h.lng });
    }
    return unique;
  } catch {
    return [];
  }
}

export const MAP_LAYERS = {
  street: {
    id: "street",
    label: "Map",
    url: "https://mt{s}.google.com/vt/lyrs=m&hl=en&x={x}&y={y}&z={z}",
    subdomains: ["0", "1", "2", "3"],
    maxZoom: 20,
    attribution: "&copy; Google Maps"
  },
  satellite: {
    id: "satellite",
    label: "Satellite",
    url: "https://mt{s}.google.com/vt/lyrs=y&hl=en&x={x}&y={y}&z={z}",
    subdomains: ["0", "1", "2", "3"],
    maxZoom: 20,
    attribution: "&copy; Google Maps"
  },
  terrain: {
    id: "terrain",
    label: "Terrain",
    url: "https://mt{s}.google.com/vt/lyrs=p&hl=en&x={x}&y={y}&z={z}",
    subdomains: ["0", "1", "2", "3"],
    maxZoom: 20,
    attribution: "&copy; Google Maps"
  },
  topo: {
    id: "topo",
    label: "Classic",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    subdomains: [],
    maxZoom: 19,
    attribution: "Tiles &copy; Esri &mdash; OpenStreetMap contributors"
  }
};

// Overall India view when no stops are plotted yet (never defaults to a single city)
export const DEFAULT_WORLD_CENTER = [22.5937, 78.9629];
export const DEFAULT_WORLD_ZOOM = 4;

// Full global overview
export const GLOBAL_OVERVIEW_CENTER = [20, 20];
export const GLOBAL_OVERVIEW_ZOOM = 2;
