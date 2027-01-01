import { env } from "../config/env.js";
import { makeUniqueId } from "../utils/crypto.js";

let webPushModule = null;
let vapidConfigured = false;

async function ensureWebPush() {
  if (!env.vapidPublicKey || !env.vapidPrivateKey) return null;
  if (!webPushModule) {
    try {
      const mod = await import("web-push");
      webPushModule = mod.default || mod;
    } catch {
      return null;
    }
  }
  if (!vapidConfigured) {
    webPushModule.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
    vapidConfigured = true;
  }
  return webPushModule;
}

export function upsertPushSubscription(state, payload) {
  if (!Array.isArray(state.pushSubscriptions)) state.pushSubscriptions = [];
  const endpoint = String(payload.endpoint || "").trim();
  const prefs = {
    enabled: payload.enabled !== false,
    arrival: payload.arrival !== false,
    delay: payload.delay !== false,
    holiday: payload.holiday !== false,
    complaint: payload.complaint !== false
  };

  const existing = state.pushSubscriptions.find((s) => s.endpoint === endpoint);
  if (existing) {
    existing.areaId = payload.areaId || existing.areaId || null;
    existing.driverId = payload.driverId !== undefined ? (payload.driverId || null) : (existing.driverId || null);
    existing.keys = payload.keys || existing.keys || null;
    existing.prefs = { ...existing.prefs, ...prefs };
    existing.updatedAt = Date.now();
    return existing;
  }

  const sub = {
    id: makeUniqueId("PSUB"),
    areaId: payload.areaId || null,
    driverId: payload.driverId || null,
    endpoint,
    keys: payload.keys || null,
    prefs,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  state.pushSubscriptions.push(sub);
  return sub;
}

export async function dispatchPushAlert(state, { type, ward, areaId, driverId, title, body, url = "/", complaintId = null, requireInteraction = false }) {
  const subs = (state.pushSubscriptions || []).filter((s) => {
    if (!s.prefs?.enabled) return false;
    if (driverId) {
      return s.driverId === driverId;
    }
    if (s.driverId && type !== "complaint") return false;
    if (type === "arrival" && !s.prefs.arrival) return false;
    if (type === "delay" && !s.prefs.delay) return false;
    if (type === "holiday" && !s.prefs.holiday) return false;
    if (type === "complaint" && s.prefs.complaint === false) return false;
    if (areaId && s.areaId && s.areaId !== areaId) return false;
    if (ward && ward !== "All Wards" && s.areaId) {
      const area = state.areas.find((a) => a.id === s.areaId);
      if (area && area.ward !== ward) return false;
    }
    return true;
  });

  if (!subs.length) return { matched: 0, delivered: 0, mode: "noop" };

  const webPush = await ensureWebPush();
  if (!webPush) {
    console.log(`[Push:dev] "${title}" — ${body} (matched ${subs.length} subscriber(s)${driverId ? `, driver=${driverId}` : ""})`);
    return { matched: subs.length, delivered: subs.length, mode: "dev-log" };
  }

  let delivered = 0;
  const expiredEndpoints = new Set();
  for (const sub of subs) {
    if (!sub.keys?.p256dh || !sub.keys?.auth) continue;
    try {
      await webPush.sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        JSON.stringify({
          title,
          body,
          type,
          url,
          complaintId,
          requireInteraction,
          tag: complaintId ? `cmp-${complaintId}` : `cw-${type || "alert"}`,
          icon: "/icon.svg",
          timestamp: Date.now()
        })
      );
      delivered++;
    } catch (err) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        expiredEndpoints.add(sub.endpoint);
      } else {
        console.warn(`[Push] Failed delivery to ${sub.id}:`, err.message);
      }
    }
  }
  if (expiredEndpoints.size && Array.isArray(state.pushSubscriptions)) {
    state.pushSubscriptions = state.pushSubscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
  }
  return { matched: subs.length, delivered, mode: "web-push", pruned: expiredEndpoints.size };
}
