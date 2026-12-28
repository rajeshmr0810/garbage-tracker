import { getDistanceMeters, getRouteStops, isTripStale } from "./etaService.js";
import { getComplaintSla } from "./slaService.js";
import { searchWasteGuide } from "../data/wasteGuide.js";

/**
 * CleanWard AI Automation Engine
 * ------------------------------
 * Works 100% locally with zero API keys using deterministic NLP heuristics,
 * geospatial route optimization (nearest-neighbor + 2-opt), anomaly detection,
 * and workload-balanced auto-dispatch.
 *
 * When GEMINI_API_KEY is set, natural-language generation endpoints
 * (notice drafting, complaint reply drafting, waste assistant) can optionally
 * enhance responses via Gemini API with automatic fallback to the built-in engine.
 */

const ISSUE_RULES = [
  {
    type: "Waste spilled during loading",
    keywords: ["spill", "spilled", "scattered", "litter", "dropped", "leaking", "leak", "smell", "odor", "garbage on road", "mess", "drain", "gutter"],
    priority: "High"
  },
  {
    type: "Rude staff",
    keywords: ["rude", "behav", "misbehav", "abuse", "shout", "fight", "arrogant", "bribe", "money", "demand", "attitude", "staff"],
    priority: "High"
  },
  {
    type: "Delayed arrival",
    keywords: ["late", "delay", "delayed", "waiting", "hours", "slow", "afternoon", "evening", "not yet arrived", "behind schedule"],
    priority: "Medium"
  },
  {
    type: "Incomplete collection",
    keywords: ["half", "partial", "incomplete", "left behind", "only dry", "only wet", "skipped house", "not cleared", "few bags", "remaining"],
    priority: "Medium"
  },
  {
    type: "Missed pickup",
    keywords: ["miss", "missed", "skip", "skipped", "didn't come", "did not come", "not come", "no truck", "no vehicle", "not collected", "no pickup", "absent", "never came"],
    priority: "High"
  }
];

const URGENT_KEYWORDS = [
  "hospital", "school", "urgent", "emergency", "health", "hazard", "dead animal",
  "blocked", "blocking", "rodent", "rat", "mosquito", "danger", "toxic", "chemical",
  "medical", "syringe", "sharp", "glass", "fire", "days", "week", "3 days", "4 days",
  "5 days", "rot", "rotting", "stink", "foul", "overflow"
];

const DELAY_RULES = [
  { reason: "Traffic congestion", minutes: 15, keywords: ["traffic", "jam", "signal", "rush", "crowd", "accident", "congestion"] },
  { reason: "Blocked road / repair work", minutes: 25, keywords: ["block", "blocked", "tree", "digging", "repair", "construction", "pipe", "waterlog", "flood", "barricade"] },
  { reason: "Heavy waste load", minutes: 20, keywords: ["heavy", "full", "overflow", "festival", "market", "load", "dump", "unload", "transfer"] },
  { reason: "Vehicle mechanical issue", minutes: 35, keywords: ["break", "breakdown", "tyre", "tire", "puncture", "engine", "fuel", "diesel", "brake", "battery", "repair", "smoke", "leak"] },
  { reason: "Weather / rain", minutes: 20, keywords: ["rain", "storm", "wind", "weather", "mud", "slippery", "flood"] }
];

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function jaccardSimilarity(a, b) {
  const sa = new Set(tokenize(a));
  const sb = new Set(tokenize(b));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function formatDriverLabel(driver, vehicles) {
  if (!driver) return "";
  const veh = (vehicles || []).find((v) => v.id === driver.vehicleId);
  return `${driver.name} (${veh?.reg || "Standby"})`;
}

/**
 * Optional Gemini text enhancer (only called when GEMINI_API_KEY is configured).
 */
async function tryGeminiText(prompt, systemInstruction = "") {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  const model = (process.env.GEMINI_MODEL || "gemini-2.0-flash").trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const body = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.35, maxOutputTokens: 350 }
    };
    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
    }
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    return text ? String(text).trim() : null;
  } catch {
    return null;
  }
}

/**
 * Best driver/vehicle match for a complaint based on route, area, ward, and active load.
 */
export function findBestDriverForComplaint(state, { areaId = "", routeId = "", ward = "" } = {}) {
  const activeDrivers = (state.drivers || []).filter((d) => d.active !== false);
  if (!activeDrivers.length) return null;

  const targetArea = areaId ? (state.areas || []).find((a) => a.id === areaId) : null;
  const resolvedRouteId = routeId || targetArea?.routeId || "";
  const resolvedWard = String(ward || targetArea?.ward || "").toLowerCase().trim();

  // Workload count per driver label
  const loadMap = new Map();
  for (const c of state.complaints || []) {
    if (["Resolved", "Rejected"].includes(c.status) || !c.assignedTo) continue;
    loadMap.set(c.assignedTo, (loadMap.get(c.assignedTo) || 0) + 1);
  }

  let best = null;
  let bestScore = -Infinity;

  for (const driver of activeDrivers) {
    const label = formatDriverLabel(driver, state.vehicles);
    const route = (state.routes || []).find((r) => r.driverId === driver.id || r.id === driver.routeId);
    const veh = (state.vehicles || []).find((v) => v.id === (route?.vehicleId || driver.vehicleId));
    let score = 0;
    let reason = "Lowest open complaint load";

    if (resolvedRouteId && route?.id === resolvedRouteId) {
      score += 100;
      reason = `Assigned to matching route (${route.name})`;
    } else if (
      resolvedWard &&
      route?.ward &&
      (route.ward.toLowerCase() === resolvedWard ||
        route.ward.toLowerCase().includes(resolvedWard) ||
        resolvedWard.includes(route.ward.toLowerCase()))
    ) {
      score += 65;
      reason = `Covers matching ward (${route.ward})`;
    }

    if (veh && veh.status === "breakdown") score -= 60;
    else if (veh && veh.status === "active") score += 10;

    const load = loadMap.get(label) || 0;
    score -= load * 8;

    if (score > bestScore) {
      bestScore = score;
      best = { driver, route, vehicle: veh, label, load, score, reason };
    }
  }

  return best;
}

/**
 * Classifies complaint text, estimates priority & SLA, detects duplicates, and recommends driver.
 */
export function classifyComplaint(state, { description = "", issueType = "", areaId = "", routeId = "", ward = "" } = {}) {
  const text = String(description || "").toLowerCase();
  let bestIssue = issueType || "Missed pickup";
  let bestHits = 0;

  for (const rule of ISSUE_RULES) {
    let hits = 0;
    for (const kw of rule.keywords) {
      if (text.includes(kw)) hits += kw.includes(" ") ? 2 : 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIssue = rule.type;
    }
  }

  const ruleObj = ISSUE_RULES.find((r) => r.type === bestIssue);
  let urgentHits = 0;
  const matchedSignals = [];
  for (const kw of URGENT_KEYWORDS) {
    if (text.includes(kw)) {
      urgentHits++;
      matchedSignals.push(kw);
    }
  }

  let priority = ruleObj?.priority || "Medium";
  if (urgentHits >= 1) priority = "High";
  if (bestIssue === "Delayed arrival" && urgentHits === 0 && text.length < 40) priority = "Low";

  const sentiment =
    /angry|worst|terrible|disgust|horrible|useless|pathetic|never|furious|rude|shame/.test(text)
      ? "negative"
      : /please|kindly|request|hope|thanks|thank/.test(text)
      ? "neutral"
      : "concerned";

  const slaHours = priority === "High" ? 24 : priority === "Medium" ? 48 : 72;

  // Duplicate detection against open/assigned complaints in same area/ward within last 72h
  const now = Date.now();
  const candidates = (state.complaints || []).filter((c) => {
    if (["Resolved", "Rejected"].includes(c.status)) return false;
    if (now - (c.createdAt || 0) > 72 * 3600000) return false;
    if (areaId && c.areaId === areaId) return true;
    if (routeId && c.routeId === routeId) return true;
    if (ward && c.ward && c.ward.toLowerCase() === String(ward).toLowerCase()) return true;
    return false;
  });

  let duplicateOf = null;
  let maxSim = 0;
  for (const c of candidates) {
    const sim = jaccardSimilarity(description, c.description);
    const sameIssueBonus = c.issueType === bestIssue ? 0.18 : 0;
    const score = sim + sameIssueBonus;
    if (score >= 0.45 && score > maxSim) {
      maxSim = score;
      duplicateOf = { id: c.id, status: c.status, similarity: Math.min(0.99, Number(score.toFixed(2))) };
    }
  }

  const bestDriver = findBestDriverForComplaint(state, { areaId, routeId, ward });

  const confidence = bestHits >= 2 ? 0.88 : bestHits === 1 ? 0.72 : 0.55;
  return {
    engine: "built-in",
    suggestedIssueType: bestIssue,
    priority,
    recommendedSlaHours: slaHours,
    sentiment,
    confidence,
    signals: matchedSignals.slice(0, 4),
    duplicateOf,
    suggestedDriver: bestDriver
      ? {
          id: bestDriver.driver.id,
          name: bestDriver.driver.name,
          code: bestDriver.driver.code,
          label: bestDriver.label,
          reason: bestDriver.reason
        }
      : null,
    summary: `Classified as "${bestIssue}" (${priority} priority · ${slaHours}h target).${
      duplicateOf ? ` Similar open ticket: ${duplicateOf.id}.` : ""
    }${bestDriver ? ` Recommended crew: ${bestDriver.label}.` : ""}`
  };
}

/**
 * Smart triage for overflow & dumping reports (clusters nearby reports + recommends severity).
 */
export function triageOverflowTextAndGeo(state, { category = "", description = "", severity = "Medium", areaId = "", lat, lng } = {}) {
  const text = `${category} ${description}`.toLowerCase();
  let suggestedSeverity = severity || "Medium";
  const labels = [];

  if (/dead animal|hazard|toxic|chemical|medical|fire|blocking|school|hospital|rotting|drain/.test(text)) {
    suggestedSeverity = "High";
    labels.push("health-risk");
  } else if (/overflow|pile|roadside|dump|debris|construction|smell|days|week/.test(text)) {
    if (suggestedSeverity === "Low") suggestedSeverity = "Medium";
    labels.push("accumulation");
  }

  if (/plastic|bottle|wrapper/.test(text)) labels.push("dry-plastic");
  if (/food|vegetable|wet|organic|rotting/.test(text)) labels.push("wet-organic");
  if (/brick|concrete|debris|rubble|construction/.test(text)) labels.push("c&d-debris");
  if (/e-waste|battery|wire|electronic/.test(text)) labels.push("e-waste");

  // Nearby cluster detection within 200m
  const nLat = Number(lat);
  const nLng = Number(lng);
  let nearbyDuplicate = null;
  if (Number.isFinite(nLat) && Number.isFinite(nLng)) {
    for (const r of state.overflowReports || []) {
      if (r.status === "Resolved" || r.status === "Rejected") continue;
      if (!Number.isFinite(Number(r.lat)) || !Number.isFinite(Number(r.lng))) continue;
      const dist = Math.round(getDistanceMeters(nLat, nLng, Number(r.lat), Number(r.lng)));
      if (dist <= 200) {
        nearbyDuplicate = { id: r.id, distanceMeters: dist, confirmations: r.confirmations || 1 };
        break;
      }
    }
  }

  return {
    status: suggestedSeverity === "High" || nearbyDuplicate ? "ai_flagged" : "ai_checked",
    provider: "built-in-triage",
    suggestedSeverity,
    labels: labels.slice(0, 6),
    confidence: labels.length ? 0.78 : 0.62,
    nearbyDuplicate,
    note: nearbyDuplicate
      ? `Cluster alert: ${nearbyDuplicate.id} is only ${nearbyDuplicate.distanceMeters}m away (${nearbyDuplicate.confirmations} confirmation(s)). Consider merging.`
      : `Auto-triaged as ${suggestedSeverity} priority${labels.length ? ` (${labels.join(", ")})` : ""}.`
  };
}

/**
 * Nearest-neighbor + 2-opt route optimizer for stops with GPS coordinates.
 */
export function optimizeRouteStops(stops, startCoords = null) {
  if (!Array.isArray(stops) || stops.length < 2) {
    return {
      orderedStops: stops || [],
      originalDistanceKm: 0,
      optimizedDistanceKm: 0,
      savedKm: 0,
      savedMinutes: 0,
      changed: false
    };
  }

  const valid = stops.filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)));
  const invalid = stops.filter((s) => !Number.isFinite(Number(s.lat)) || !Number.isFinite(Number(s.lng)));
  if (valid.length < 2) {
    return {
      orderedStops: stops,
      originalDistanceKm: 0,
      optimizedDistanceKm: 0,
      savedKm: 0,
      savedMinutes: 0,
      changed: false
    };
  }

  const pathDist = (seq, origin) => {
    let total = 0;
    if (origin && Number.isFinite(Number(origin.lat)) && Number.isFinite(Number(origin.lng))) {
      total += getDistanceMeters(Number(origin.lat), Number(origin.lng), Number(seq[0].lat), Number(seq[0].lng));
    }
    for (let i = 0; i < seq.length - 1; i++) {
      total += getDistanceMeters(Number(seq[i].lat), Number(seq[i].lng), Number(seq[i + 1].lat), Number(seq[i + 1].lng));
    }
    return total;
  };

  const originalM = pathDist(valid, startCoords);

  // Nearest neighbor seed
  const remaining = [...valid];
  const nn = [];
  if (startCoords && Number.isFinite(Number(startCoords.lat)) && Number.isFinite(Number(startCoords.lng))) {
    let bestIdx = 0;
    let bestD = Infinity;
    remaining.forEach((s, i) => {
      const d = getDistanceMeters(Number(startCoords.lat), Number(startCoords.lng), Number(s.lat), Number(s.lng));
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    });
    nn.push(...remaining.splice(bestIdx, 1));
  } else {
    nn.push(remaining.shift());
  }

  while (remaining.length) {
    const last = nn[nn.length - 1];
    let bestIdx = 0;
    let bestD = Infinity;
    remaining.forEach((s, i) => {
      const d = getDistanceMeters(Number(last.lat), Number(last.lng), Number(s.lat), Number(s.lng));
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    });
    nn.push(...remaining.splice(bestIdx, 1));
  }

  // 2-opt refinement (keeps index 0 fixed when no external startCoords)
  const route = [...nn];
  const startI = startCoords ? 0 : 1;
  let improved = true;
  let iter = 0;
  while (improved && iter < 40) {
    improved = false;
    iter++;
    for (let i = startI; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        const candidate = [
          ...route.slice(0, i),
          ...route.slice(i, j + 1).reverse(),
          ...route.slice(j + 1)
        ];
        if (pathDist(candidate, startCoords) + 1 < pathDist(route, startCoords)) {
          route.splice(0, route.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  const optimizedM = pathDist(route, startCoords);
  const finalStops = [...route, ...invalid];
  const savedM = Math.max(0, originalM - optimizedM);
  const changed = finalStops.some((s, idx) => s.id !== stops[idx]?.id);

  // If 2-opt didn't beat the original order, keep original order
  if (optimizedM >= originalM) {
    return {
      orderedStops: stops,
      originalDistanceKm: Number((originalM / 1000).toFixed(2)),
      optimizedDistanceKm: Number((originalM / 1000).toFixed(2)),
      savedKm: 0,
      savedMinutes: 0,
      changed: false
    };
  }

  return {
    orderedStops: finalStops,
    originalDistanceKm: Number((originalM / 1000).toFixed(2)),
    optimizedDistanceKm: Number((optimizedM / 1000).toFixed(2)),
    savedKm: Number((savedM / 1000).toFixed(2)),
    savedMinutes: Math.max(savedM >= 200 ? 1 : 0, Math.round((savedM / 1000 / 18) * 60)), // ~18 km/h municipal tipper avg
    changed
  };
}

/**
 * Natural-language waste sorting assistant (searches curated guide + optional Gemini upgrade).
 */
export async function answerWasteQuestion(question = "") {
  const q = String(question || "").trim();
  const lower = q.toLowerCase();
  const guideMatches = searchWasteGuide(q);

  // Also check individual tokens for natural-language sentences
  let hits = guideMatches;
  if (hits.length === 0) {
    const tokens = tokenize(q).filter((t) => !["where", "throw", "put", "dispose", "waste", "trash", "garbage", "should", "bin", "does", "what", "how", "can", "the", "with", "into", "this"].includes(t));
    const seen = new Set();
    const collected = [];
    for (const tok of tokens) {
      for (const item of searchWasteGuide(tok)) {
        if (!seen.has(item.item)) {
          seen.add(item.item);
          collected.push(item);
        }
      }
    }
    hits = collected.slice(0, 4);
  }

  let suggestBulk = false;
  let fallbackAnswer = "";
  if (hits.length > 0) {
    const top = hits[0];
    suggestBulk = top.category === "Bulk" || top.category === "E-Waste";
    fallbackAnswer = `**${top.item}** goes in the **${top.bin}** (${top.category} Waste). ${top.tip}${
      suggestBulk ? " You can schedule a **Bulk Waste Pickup** directly below." : ""
    }`;
  } else if (/sofa|furniture|mattress|cupboard|table|chair|fridge|washing|tv|ac|debris|rubble|branches|tree/.test(lower)) {
    suggestBulk = true;
    fallbackAnswer = "This looks like **Bulk / E-Waste / Debris**. Do not put it in the daily wet or dry bin — book a **Bulk Waste Pickup** below so the municipal crew can collect it safely.";
  } else if (/medicine|tablet|syringe|battery|paint|chemical|bulb|tube light|pesticide|oil|razor|diaper|pad/.test(lower)) {
    fallbackAnswer = "This sounds like **Hazardous / Sanitary Waste**. Seal it separately in a clearly marked bag/box and hand it over to the hazardous/reject compartment — never mix with wet or dry recyclables.";
  } else if (/peel|food|leftover|fruit|veg|flower|leaf|tea|coffee|bone|egg/.test(lower)) {
    fallbackAnswer = "This is **Wet (Organic) Waste** — place it in the **Green Bin** for composting. Keep plastic bags and wrappers out.";
  } else if (/plastic|paper|cardboard|box|bottle|can|tin|foil|glass|milk packet/.test(lower)) {
    fallbackAnswer = "This is **Dry (Recyclable) Waste** — rinse/dry it and place it in the **Blue Bin** so it can be recycled cleanly.";
  } else {
    fallbackAnswer = "Separate **Wet (Green Bin)** food/organic items, **Dry (Blue Bin)** clean paper/plastic/glass/metal, and **Hazardous/Reject (Red Bin)** batteries, medicines, or sanitary waste. Try naming the exact item (e.g. \"broken glass\", \"coconut shell\", \"battery\").";
  }

  const aiText = await tryGeminiText(
    `Resident asks: "${q}". Answer in 2 concise sentences with bin color (Green=Wet, Blue=Dry, Red=Hazardous/Reject, Special=E-Waste/Bulk) and practical tip. Matching local guide entries: ${JSON.stringify(hits.slice(0, 3))}`,
    "You are CleanWard's helpful municipal waste segregation assistant for Indian households."
  );

  return {
    engine: aiText ? "gemini" : "built-in",
    answer: aiText || fallbackAnswer,
    matches: hits.slice(0, 4),
    suggestBulk
  };
}

/**
 * Delay / issue auto-suggestion for drivers.
 */
export function suggestDriverDelay(note = "") {
  const text = String(note || "").toLowerCase();
  for (const rule of DELAY_RULES) {
    if (rule.keywords.some((kw) => text.includes(kw))) {
      return {
        reason: rule.reason,
        delayMinutes: rule.minutes,
        severe: rule.reason === "Vehicle mechanical issue" || rule.minutes >= 30,
        engine: "built-in"
      };
    }
  }
  return {
    reason: "Traffic congestion",
    delayMinutes: 15,
    severe: false,
    engine: "built-in"
  };
}

/**
 * Driver AI Copilot briefing for their assigned route.
 */
export function buildDriverBriefing(state, driverId, nowMs = Date.now()) {
  const driver = (state.drivers || []).find((d) => d.id === driverId);
  if (!driver) return null;
  const route = (state.routes || []).find((r) => r.driverId === driver.id || r.id === driver.routeId);
  if (!route) {
    return {
      engine: "built-in",
      headline: "No route assigned yet",
      tips: ["Ask your Ward Admin to assign a route and vehicle before starting a trip."],
      nextStop: null,
      openComplaintsCount: 0,
      openOverflowCount: 0,
      optimization: null
    };
  }

  const trip = state.trips?.[route.id] || {};
  const vehicle = (state.vehicles || []).find((v) => v.id === (route.vehicleId || driver.vehicleId));
  const stops = getRouteStops(state.areas || [], route.id);
  const pendingStops = stops.filter((s) => (trip.stopStatuses?.[s.id]?.status || "pending") === "pending");
  const delayedStops = stops.filter((s) => trip.stopStatuses?.[s.id]?.status === "delayed");
  const needConfirmStops = stops.filter((s) => trip.stopStatuses?.[s.id]?.needsConfirmation);
  const stopIds = new Set(stops.map((s) => s.id));

  const routeComplaints = (state.complaints || []).filter(
    (c) =>
      !["Resolved", "Rejected"].includes(c.status) &&
      (c.routeId === route.id || stopIds.has(c.areaId) || (route.ward && c.ward === route.ward))
  );
  const routeOverflow = (state.overflowReports || []).filter(
    (o) => !["Resolved", "Rejected"].includes(o.status) && stopIds.has(o.areaId)
  );
  const activeRoadBlocks = (state.roadBlocks || []).filter(
    (rb) => rb.status === "Open" && (rb.routeId === route.id || stopIds.has(rb.areaId))
  );

  const startCoords =
    trip.lastLat != null && trip.lastLng != null
      ? { lat: trip.lastLat, lng: trip.lastLng }
      : null;
  const optimization = pendingStops.length >= 2 ? optimizeRouteStops(pendingStops, startCoords) : null;

  const tips = [];
  if (stops.length === 0) {
    tips.push("No stops are pinned on this route yet — ask Admin to add stops in Setup & Areas.");
  } else if (pendingStops.length === 0) {
    tips.push("All stops on your route are handled! You can safely end the trip.");
  } else {
    tips.push(`Next recommended stop: ${pendingStops[0].name} (${pendingStops[0].street}).`);
  }

  if (needConfirmStops.length > 0) {
    tips.push(`${needConfirmStops.length} geofence auto-completed stop(s) need your quick confirmation.`);
  }
  if (routeComplaints.length > 0) {
    tips.push(`${routeComplaints.length} active resident complaint(s) on your route — prioritize missed spots.`);
  }
  if (routeOverflow.length > 0) {
    tips.push(`${routeOverflow.length} open overflow hotspot(s) reported near your stops.`);
  }
  if (activeRoadBlocks.length > 0) {
    tips.push(`Caution: ${activeRoadBlocks.length} blocked road report(s) active on this route.`);
  }
  if (delayedStops.length > 0) {
    tips.push(`${delayedStops.length} stop(s) marked delayed — update status once cleared.`);
  }
  if (vehicle && Number(vehicle.fuel) <= 25) {
    tips.push(`Low fuel alert: ${vehicle.reg} is at ${vehicle.fuel}%. Refuel before long detours.`);
  }
  if (vehicle?.status === "breakdown") {
    tips.push(`Vehicle ${vehicle.reg} is marked breakdown — wait for Admin backup swap.`);
  }
  if (trip.active && isTripStale(trip, nowMs, state.settings?.staleThresholdSec)) {
    tips.push("Your GPS signal looks stale to residents — tap Ping Now or enable live location sharing.");
  }
  if (optimization && optimization.savedKm >= 0.1) {
    tips.push(`AI route check: Re-ordering remaining stops could save ~${optimization.savedKm} km (~${optimization.savedMinutes} min).`);
  }

  return {
    engine: "built-in",
    headline:
      pendingStops.length > 0
        ? `${pendingStops.length} pending stop${pendingStops.length !== 1 ? "s" : ""} · ${routeComplaints.length} complaint${routeComplaints.length !== 1 ? "s" : ""}`
        : stops.length === 0
        ? "Route ready for stop setup"
        : "Route complete for today",
    nextStop: pendingStops[0] || null,
    openComplaintsCount: routeComplaints.length,
    openOverflowCount: routeOverflow.length,
    roadBlocksCount: activeRoadBlocks.length,
    tips,
    optimization
  };
}

/**
 * Admin AI Command Briefing: health score, anomaly detection, and one-click actions.
 */
export function buildAdminInsights(state, nowMs = Date.now()) {
  const routes = state.routes || [];
  const areas = state.areas || [];
  const complaints = state.complaints || [];
  const overflowReports = state.overflowReports || [];
  const vehicles = state.vehicles || [];
  const confirmations = state.pickupConfirmations || [];

  const openComplaints = complaints.filter((c) => !["Resolved", "Rejected"].includes(c.status));
  const unassignedOpen = openComplaints.filter((c) => !c.assignedTo);
  const overdue = openComplaints.filter((c) => getComplaintSla(c, nowMs).overdue);
  const urgentDue = openComplaints.filter((c) => getComplaintSla(c, nowMs).urgent);
  const staleRoutes = routes.filter((r) => isTripStale(state.trips?.[r.id], nowMs, state.settings?.staleThresholdSec));
  const delayedRoutes = routes.filter((r) => (state.trips?.[r.id]?.delayMinutes || 0) >= 10);
  const breakdowns = vehicles.filter((v) => v.status === "breakdown");
  const highOverflow = overflowReports.filter((o) => o.status === "Open" && o.severity === "High");
  const mismatches = confirmations.filter((pc) => pc.mismatch);

  // Health score (0–100)
  let score = 100;
  score -= overdue.length * 12;
  score -= urgentDue.length * 4;
  score -= unassignedOpen.length * 3;
  score -= staleRoutes.length * 8;
  score -= breakdowns.length * 15;
  score -= highOverflow.length * 6;
  score -= mismatches.length * 7;
  score = Math.max(0, Math.min(100, Math.round(score)));

  const anomalies = [];
  if (overdue.length > 0) {
    anomalies.push({
      id: "sla_overdue",
      severity: "high",
      title: `${overdue.length} complaint(s) breached SLA`,
      detail: `Tickets: ${overdue.slice(0, 4).map((c) => c.id).join(", ")}${overdue.length > 4 ? "…" : ""}`
    });
  }
  if (urgentDue.length > 0) {
    anomalies.push({
      id: "sla_urgent",
      severity: "medium",
      title: `${urgentDue.length} complaint(s) due within 6 hours`,
      detail: "Assign or resolve soon to stay within target SLA."
    });
  }
  if (unassignedOpen.length > 0) {
    anomalies.push({
      id: "unassigned_cmp",
      severity: "medium",
      title: `${unassignedOpen.length} open complaint(s) unassigned`,
      detail: "AI Auto-Assign can dispatch them to the best matching crew in one click."
    });
  }
  if (breakdowns.length > 0) {
    anomalies.push({
      id: "breakdowns",
      severity: "high",
      title: `${breakdowns.length} vehicle breakdown(s) active`,
      detail: breakdowns.map((v) => v.reg).join(", ")
    });
  }
  if (staleRoutes.length > 0) {
    anomalies.push({
      id: "stale_gps",
      severity: "medium",
      title: `${staleRoutes.length} active route(s) with stale GPS`,
      detail: staleRoutes.map((r) => r.name).join(", ")
    });
  }
  if (mismatches.length > 0) {
    anomalies.push({
      id: "mismatch",
      severity: "high",
      title: `${mismatches.length} pickup verification mismatch(es)`,
      detail: "Residents flagged missed pickup after driver marked Done."
    });
  }
  if (highOverflow.length > 0) {
    anomalies.push({
      id: "high_overflow",
      severity: "medium",
      title: `${highOverflow.length} high-severity overflow report(s) open`,
      detail: "Dispatch rapid clearing crew to prevent health hazards."
    });
  }

  // Recurring missed pickup hotspots
  const hotspotCounts = {};
  complaints
    .filter((c) => /missed/i.test(c.issueType || ""))
    .forEach((c) => {
      const area = areas.find((a) => a.id === c.areaId);
      const key = area?.name || c.areaName || c.ward || "General";
      hotspotCounts[key] = (hotspotCounts[key] || 0) + 1;
    });
  const hotspots = Object.entries(hotspotCounts)
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));

  if (hotspots.length > 0) {
    anomalies.push({
      id: "hotspots",
      severity: "medium",
      title: `${hotspots.length} repeat missed-pickup hotspot(s)`,
      detail: hotspots.slice(0, 3).map((h) => `${h.name} (${h.count}×)`).join(", ")
    });
  }

  // Route optimization opportunities
  const routeOptimizations = [];
  for (const r of routes) {
    const stops = getRouteStops(areas, r.id);
    if (stops.length < 3) continue;
    const opt = optimizeRouteStops(stops);
    if (opt.changed && opt.savedKm >= 0.05) {
      routeOptimizations.push({
        routeId: r.id,
        routeName: r.name,
        savedKm: opt.savedKm,
        savedMinutes: opt.savedMinutes
      });
    }
  }

  const recommendations = [];
  if (unassignedOpen.length > 0 && (state.drivers || []).some((d) => d.active !== false)) {
    recommendations.push({
      action: "auto_assign_complaints",
      label: `Auto-Assign ${unassignedOpen.length} Complaint${unassignedOpen.length !== 1 ? "s" : ""}`,
      tone: "primary"
    });
  }
  if (overdue.length > 0) {
    recommendations.push({
      action: "escalate_overdue",
      label: `Escalate ${overdue.length} Overdue SLA`,
      tone: "danger"
    });
  }
  if (delayedRoutes.length > 0 || staleRoutes.length > 0) {
    const target = delayedRoutes[0] || staleRoutes[0];
    recommendations.push({
      action: "draft_delay_notice",
      routeId: target.id,
      ward: target.ward,
      label: `Draft Notice for ${target.name}`,
      tone: "amber"
    });
  }
  if (routeOptimizations.length > 0) {
    recommendations.push({
      action: "optimize_route",
      routeId: routeOptimizations[0].routeId,
      label: `Optimize ${routeOptimizations[0].routeName} (save ${routeOptimizations[0].savedKm} km)`,
      tone: "secondary"
    });
  }

  const summary =
    anomalies.length === 0
      ? "All municipal operations look healthy. Zero overdue SLAs, stale trips, or breakdowns detected."
      : `Detected ${anomalies.length} operational signal${anomalies.length !== 1 ? "s" : ""}: ${anomalies
          .slice(0, 3)
          .map((a) => a.title)
          .join(" · ")}.`;

  return {
    engine: "built-in",
    healthScore: score,
    healthLabel: score >= 85 ? "Healthy" : score >= 60 ? "Needs Attention" : "Critical",
    counts: {
      unassignedOpen: unassignedOpen.length,
      overdue: overdue.length,
      urgentDue: urgentDue.length,
      staleRoutes: staleRoutes.length,
      breakdowns: breakdowns.length,
      mismatches: mismatches.length,
      highOverflow: highOverflow.length
    },
    anomalies,
    hotspots,
    routeOptimizations,
    recommendations,
    summary,
    autoAssignEnabled: state.settings?.autoAssignComplaints !== false
  };
}

/**
 * Drafts a resident-friendly public notice.
 */
export async function draftPublicNotice(state, { type = "delay", ward = "All Wards", topic = "", routeId = "" } = {}) {
  const route = routeId
    ? (state.routes || []).find((r) => r.id === routeId)
    : (state.routes || []).find((r) => ward !== "All Wards" && r.ward === ward);
  const trip = route ? state.trips?.[route.id] : null;
  const delayMin = trip?.delayMinutes || 20;
  const delayReason = trip?.delayReason || topic || "operational traffic";
  const areaLabel = ward && ward !== "All Wards" ? ward : route?.ward || "all wards";

  let title = "";
  let message = "";
  if (type === "holiday") {
    title = `Collection Schedule Update · ${areaLabel}`;
    message = topic
      ? `Waste collection in ${areaLabel} will be adjusted for ${topic}. Please keep segregated Wet (Green) and Dry (Blue) waste ready for the next scheduled morning round. Thank you for your cooperation.`
      : `Please note the upcoming holiday schedule update for ${areaLabel}. Door-to-door pickup resumes on the next regular working day. Keep segregated waste safely covered until collection arrives.`;
  } else if (type === "alert") {
    title = `Service Alert · ${route ? route.name : areaLabel}`;
    message = `Municipal collection on ${route ? route.name : areaLabel} is currently affected by ${topic || delayReason}. A backup crew or adjusted pickup window is being coordinated. We apologize for the inconvenience.`;
  } else {
    title = `Delay Advisory · ${route ? route.name : areaLabel}`;
    message = `Today's garbage collection vehicle for ${route ? `${route.name} (${areaLabel})` : areaLabel} is running approximately ${delayMin} minutes late due to ${delayReason}. Please keep segregated waste ready for pickup — live tracking updates remain active.`;
  }

  const aiJson = await tryGeminiText(
    `Draft a concise municipal garbage collection ${type} notice for "${areaLabel}". Context: ${topic || delayReason}. Delay: ${delayMin} min. Format strictly as:\nTITLE: <headline under 70 chars>\nMESSAGE: <2 polite sentences for residents>`,
    "You draft concise, clear Indian municipal service notices."
  );

  if (aiJson) {
    const tMatch = aiJson.match(/TITLE:\s*(.+)/i);
    const mMatch = aiJson.match(/MESSAGE:\s*([\s\S]+)/i);
    if (tMatch?.[1] && mMatch?.[1]) {
      return {
        engine: "gemini",
        title: tMatch[1].trim().slice(0, 140),
        message: mMatch[1].trim().slice(0, 600)
      };
    }
  }

  return { engine: "built-in", title, message };
}

/**
 * Drafts a contextual resolution / assignment / rejection note for a complaint.
 */
export async function draftComplaintReply(complaint, { status, assignedTo } = {}) {
  const nextStatus = status || complaint.status || "Assigned";
  const crew = assignedTo || complaint.assignedTo || "the assigned ward crew";
  const loc = complaint.areaName || complaint.ward || "your locality";

  let reply = "";
  if (nextStatus === "Resolved") {
    reply = `Resolved: ${crew} completed follow-up collection for ${loc} (${complaint.issueType}). Thank you for reporting this to CleanWard.`;
  } else if (nextStatus === "Assigned") {
    reply = `Assigned to ${crew} for priority follow-up at ${loc}. Our team aims to clear this ${complaint.issueType.toLowerCase()} issue within the SLA window.`;
  } else if (nextStatus === "Rejected") {
    reply = `Unable to action: Please verify the location/date details for ${loc} and submit a photo if the issue persists so our crew can respond promptly.`;
  } else {
    reply = `Received and queued for review by the Ward Admin for ${loc}. A collection crew will be assigned shortly.`;
  }

  const aiText = await tryGeminiText(
    `Write a 1-2 sentence municipal admin update note for complaint ${complaint.id} (${complaint.issueType} at ${loc}, description: "${complaint.description}"). Status: ${nextStatus}. Crew: ${crew}.`,
    "You write polite, factual, concise complaint update notes for CleanWard residents."
  );

  return {
    engine: aiText ? "gemini" : "built-in",
    note: aiText || reply
  };
}

export function getAiCapabilitiesStatus() {
  return {
    builtInEngine: true,
    geminiEnabled: Boolean((process.env.GEMINI_API_KEY || "").trim()),
    yoloServiceConfigured: Boolean((process.env.AI_SERVICE_URL || "").trim()),
    features: {
      resident: [
        "complaint-auto-classify",
        "duplicate-detection",
        "overflow-smart-triage",
        "waste-sorting-assistant"
      ],
      driver: [
        "route-optimizer",
        "copilot-briefing",
        "delay-auto-suggest",
        "voice-commands"
      ],
      admin: [
        "health-score-and-anomalies",
        "auto-assign-complaints",
        "route-optimization-save",
        "notice-drafter",
        "complaint-reply-drafter"
      ]
    }
  };
}
