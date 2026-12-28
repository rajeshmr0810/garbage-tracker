import React, { useEffect, useMemo, useState } from "react";
import {
  INDIA_STATES,
  STANDARD_WARD_NUMBERS,
  formatHierarchyWard,
  getDistrictsForState,
  getTaluksForDistrict,
  getWardPresetsForTaluk
} from "../data/indiaLocations.js";
import {
  fetchLocalitiesForTaluk,
  fetchSubdistrictsForDistrict,
  searchPlaces
} from "../lib/geocoding.js";

/**
 * Cascading Indian administrative hierarchy selector:
 *   State / UT  →  District  →  Taluk / Tehsil  →  Ward  →  Locality
 *
 * Works for all 28 States + 8 Union Territories with zero API keys.
 * Automatically supplements non-cached districts/taluks via Photon (OpenStreetMap)
 * and flies any attached map straight to the selected place via `onLocate`.
 */
export default function IndiaLocationSelector({ value, onChange, onLocate, compact = false }) {
  const loc = value || {
    stateName: "",
    district: "",
    taluk: "",
    wardNumber: "",
    locality: ""
  };

  const [remoteTaluks, setRemoteTaluks] = useState([]);
  const [loadingTaluks, setLoadingTaluks] = useState(false);
  const [remoteLocalities, setRemoteLocalities] = useState([]);
  const [loadingLocalities, setLoadingLocalities] = useState(false);
  const [customTalukMode, setCustomTalukMode] = useState(false);
  const [customWardMode, setCustomWardMode] = useState(false);

  const districts = useMemo(() => getDistrictsForState(loc.stateName), [loc.stateName]);
  const staticTaluks = useMemo(
    () => getTaluksForDistrict(loc.stateName, loc.district),
    [loc.stateName, loc.district]
  );
  const taluks = useMemo(() => {
    const merged = new Set([...staticTaluks, ...remoteTaluks]);
    return Array.from(merged).sort();
  }, [staticTaluks, remoteTaluks]);

  const wardPresets = useMemo(
    () => getWardPresetsForTaluk(loc.stateName, loc.district, loc.taluk),
    [loc.stateName, loc.district, loc.taluk]
  );

  // When a district without a static taluk list is picked, fetch real taluks/towns dynamically
  useEffect(() => {
    let active = true;
    setRemoteTaluks([]);
    if (!loc.stateName || !loc.district || staticTaluks.length > 0) return;

    setLoadingTaluks(true);
    fetchSubdistrictsForDistrict(loc.stateName, loc.district)
      .then((list) => {
        if (active) setRemoteTaluks(list);
      })
      .finally(() => {
        if (active) setLoadingTaluks(false);
      });
    return () => {
      active = false;
    };
  }, [loc.stateName, loc.district, staticTaluks.length]);

  // When a taluk is picked, fetch real localities/wards inside that taluk via Photon
  useEffect(() => {
    let active = true;
    setRemoteLocalities([]);
    if (!loc.taluk) return;

    setLoadingLocalities(true);
    fetchLocalitiesForTaluk(loc.stateName, loc.district, loc.taluk)
      .then((list) => {
        if (active) setRemoteLocalities(list);
      })
      .finally(() => {
        if (active) setLoadingLocalities(false);
      });
    return () => {
      active = false;
    };
  }, [loc.stateName, loc.district, loc.taluk]);

  const triggerLocate = async (queryParts, zoom = 13) => {
    if (!onLocate) return;
    const q = [...queryParts.filter(Boolean), "India"].join(", ");
    if (!q || q === "India") return;
    try {
      const hits = await searchPlaces(q, { limit: 1 });
      if (hits[0]) {
        onLocate({ lat: hits[0].lat, lng: hits[0].lng, zoom, place: hits[0] });
      }
    } catch {
      // silent geocoding failure
    }
  };

  const emitChange = (patch) => {
    const next = { ...loc, ...patch };
    next.fullLabel = formatHierarchyWard(next);
    onChange(next);
    return next;
  };

  const handleStateChange = (stateName) => {
    setCustomTalukMode(false);
    setCustomWardMode(false);
    emitChange({ stateName, district: "", taluk: "", wardNumber: "", locality: "" });
    if (stateName) triggerLocate([stateName], 7);
  };

  const handleDistrictChange = (district) => {
    setCustomTalukMode(false);
    setCustomWardMode(false);
    emitChange({ district, taluk: "", wardNumber: "", locality: "" });
    if (district) triggerLocate([district, loc.stateName], 10);
  };

  const handleTalukChange = (val) => {
    if (val === "__custom__") {
      setCustomTalukMode(true);
      emitChange({ taluk: "", wardNumber: "", locality: "" });
      return;
    }
    setCustomTalukMode(false);
    setCustomWardMode(false);
    emitChange({ taluk: val, wardNumber: "", locality: "" });
    if (val) triggerLocate([val, loc.district, loc.stateName], 13);
  };

  const handleWardSelect = (val) => {
    if (val === "__custom__") {
      setCustomWardMode(true);
      emitChange({ wardNumber: "" });
      return;
    }
    setCustomWardMode(false);
    // Support preset format "Ward 29||Jannapura"
    if (val.includes("||")) {
      const [wardNumber, locality] = val.split("||");
      emitChange({ wardNumber, locality });
      triggerLocate([locality, loc.taluk, loc.district, loc.stateName], 15);
    } else {
      emitChange({ wardNumber: val });
    }
  };

  const localitySuggestions = useMemo(() => {
    const list = new Set();
    wardPresets.forEach((p) => {
      if (p.locality) list.add(p.locality);
    });
    remoteLocalities.forEach((r) => {
      if (r.name) list.add(r.name);
    });
    return Array.from(list);
  }, [wardPresets, remoteLocalities]);

  const datalistId = useMemo(
    () => `cw-loc-list-${Math.random().toString(36).slice(2, 7)}`,
    []
  );

  const selectedWardValue = useMemo(() => {
    if (customWardMode) return "__custom__";
    const presetHit = wardPresets.find(
      (p) => p.ward === loc.wardNumber && (!loc.locality || p.locality === loc.locality)
    );
    if (presetHit) return `${presetHit.ward}||${presetHit.locality}`;
    return loc.wardNumber || "";
  }, [customWardMode, wardPresets, loc.wardNumber, loc.locality]);

  const gap = compact ? 8 : 10;

  return (
    <div className="india-loc-box" style={{ gap }}>
      <div className="grid-2" style={{ gap }}>
        <div className="field">
          <label>1. State / UT</label>
          <select
            className="select"
            value={loc.stateName || ""}
            onChange={(e) => handleStateChange(e.target.value)}
            required
          >
            <option value="">— Select State / UT —</option>
            {INDIA_STATES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <label>2. District {districts.length ? `(${districts.length})` : ""}</label>
          <select
            className="select"
            value={loc.district || ""}
            onChange={(e) => handleDistrictChange(e.target.value)}
            disabled={!loc.stateName}
            required
          >
            <option value="">
              {loc.stateName ? "— Select District —" : "Select State first"}
            </option>
            {districts.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid-2" style={{ gap }}>
        <div className="field">
          <label>
            3. Taluk / Tehsil {loadingTaluks ? "(loading…)" : taluks.length ? `(${taluks.length})` : ""}
          </label>
          {customTalukMode ? (
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                placeholder="Type Taluk / Tehsil name"
                value={loc.taluk || ""}
                onChange={(e) => emitChange({ taluk: e.target.value })}
                onBlur={() => {
                  if (loc.taluk) triggerLocate([loc.taluk, loc.district, loc.stateName], 13);
                }}
                required
              />
              {taluks.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCustomTalukMode(false)}
                >
                  List
                </button>
              )}
            </div>
          ) : (
            <select
              className="select"
              value={loc.taluk || ""}
              onChange={(e) => handleTalukChange(e.target.value)}
              disabled={!loc.district}
              required
            >
              <option value="">
                {!loc.district
                  ? "Select District first"
                  : loadingTaluks
                  ? "Loading taluks…"
                  : "— Select Taluk / Tehsil —"}
              </option>
              {taluks.map((tk) => (
                <option key={tk} value={tk}>{tk}</option>
              ))}
              {loc.district && <option value="__custom__">+ Enter other taluk…</option>}
            </select>
          )}
        </div>

        <div className="field">
          <label>4. Ward</label>
          {customWardMode ? (
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                placeholder="e.g. Ward 29"
                value={loc.wardNumber || ""}
                onChange={(e) => emitChange({ wardNumber: e.target.value })}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCustomWardMode(false)}
              >
                List
              </button>
            </div>
          ) : (
            <select
              className="select"
              value={selectedWardValue}
              onChange={(e) => handleWardSelect(e.target.value)}
              disabled={!loc.taluk}
            >
              <option value="">
                {loc.taluk ? "— Select Ward —" : "Select Taluk first"}
              </option>
              {wardPresets.length > 0 && (
                <optgroup label={`${loc.taluk} Wards`}>
                  {wardPresets.map((p) => (
                    <option key={`${p.ward}-${p.locality}`} value={`${p.ward}||${p.locality}`}>
                      {p.ward} — {p.locality}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="All Ward Numbers">
                {STANDARD_WARD_NUMBERS.map((w) => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </optgroup>
              <option value="__custom__">+ Enter custom ward…</option>
            </select>
          )}
        </div>
      </div>

      <div className="field">
        <label>
          5. Locality / Area Name {loadingLocalities ? "(fetching nearby areas…)" : ""}
        </label>
        <input
          className="input"
          list={datalistId}
          placeholder={
            loc.taluk
              ? `e.g. Jannapura, Old Town, or pick from ${loc.taluk} list`
              : "Select Taluk first"
          }
          value={loc.locality || ""}
          disabled={!loc.taluk}
          onChange={(e) => emitChange({ locality: e.target.value })}
          onBlur={() => {
            if (loc.locality) triggerLocate([loc.locality, loc.taluk, loc.district, loc.stateName], 15);
          }}
        />
        <datalist id={datalistId}>
          {localitySuggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>

      {(loc.stateName || loc.district || loc.taluk || loc.wardNumber || loc.locality) && (
        <div className="india-loc-crumb">
          {[loc.stateName, loc.district, loc.taluk, loc.wardNumber, loc.locality]
            .filter(Boolean)
            .join("  ›  ")}
        </div>
      )}
    </div>
  );
}
