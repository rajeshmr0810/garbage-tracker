import { Router } from "express";
import { store } from "../db/store.js";
import { env } from "../config/env.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { makeUniqueId, maskPhone, nextCodeId, todayISO } from "../utils/crypto.js";
import {
  normalizePhone,
  optionalString,
  requireEnum,
  requireString,
  validateIntRange,
  validateLatLng
} from "../utils/validate.js";
import { optionalAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { appendAudit } from "../services/auditService.js";
import { enrichComplaintWithSla, sortComplaintsBySla } from "../services/slaService.js";
import { saveDataUrlImage } from "../services/uploadService.js";
import { dispatchPushAlert, upsertPushSubscription } from "../services/pushService.js";
import { analyzeOverflowPhoto } from "../services/aiTriageService.js";
import { classifyComplaint, findBestDriverForComplaint, triageOverflowTextAndGeo } from "../services/aiAutomationService.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();
const anonWriteLimiter = rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "res_anon" });

function sanitizeComplaintForPublic(complaint) {
  const { phone, ...rest } = complaint;
  return {
    ...rest,
    phoneMasked: phone ? maskPhone(phone) : ""
  };
}

// ── Complaints (Direct Filing — No OTP Required) ──────────
router.get(
  "/complaints",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const nowMs = Date.now();
    const isAdmin = req.user && ["ward_admin", "senior_officer"].includes(req.user.role);
    const queryPhone = req.query?.phone ? String(req.query.phone).replace(/\D/g, "").slice(-10) : "";
    const sessionPhone = req.user?.role === "resident" ? req.user.phone : "";
    const filterPhone = queryPhone.length === 10 ? queryPhone : sessionPhone;

    const list = filterPhone
      ? state.complaints.filter((c) => c.phone === filterPhone)
      : state.complaints;

    const rows = sortComplaintsBySla(list, nowMs).map((c) => {
      const enriched = enrichComplaintWithSla(c, nowMs);
      if (isAdmin || (sessionPhone && c.phone === sessionPhone)) return enriched;
      return sanitizeComplaintForPublic(enriched);
    });

    res.json({ ok: true, data: rows });
  })
);

router.post(
  "/complaints",
  optionalAuth,
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const rawAreaId = optionalString(req.body?.areaId, 40) || "";
    const rawRouteId = optionalString(req.body?.routeId, 40) || "";
    const rawAreaName = optionalString(req.body?.areaName, 160) || "";
    const rawWard = optionalString(req.body?.ward, 160) || "";
    const rawPhone = optionalString(req.body?.phone, 20) || "";
    const phone = rawPhone
      ? normalizePhone(rawPhone)
      : req.user?.role === "resident" && req.user?.phone
      ? req.user.phone
      : "";
    const issueType = requireEnum(
      req.body?.issueType,
      [
        "Missed pickup",
        "Incomplete collection",
        "Delayed arrival",
        "Waste spilled during loading",
        "Rude staff",
        "Other"
      ],
      "issueType"
    );
    const description = requireString(req.body?.description, "Description", { min: 5, max: 1000 });
    const date = optionalString(req.body?.date, 20) || todayISO();
    const photoUrl = saveDataUrlImage(req.body?.photo, "cmp");

    const { complaint, auditEntry, ward, assignedDriverId, areaCoords } = store.mutate((state) => {
      const targetArea = rawAreaId ? state.areas.find((a) => a.id === rawAreaId) : null;
      const targetRoute = !targetArea && rawRouteId ? state.routes.find((r) => r.id === rawRouteId) : null;

      if (rawAreaId && !targetArea && !targetRoute && !rawAreaName && !rawWard) {
        throw new AppError(404, "Collection area not found.", "NOT_FOUND");
      }

      const resolvedAreaName = targetArea
        ? `${targetArea.ward ? `${targetArea.ward} · ` : ""}${targetArea.name}`
        : rawAreaName || targetRoute?.ward || targetRoute?.name || rawWard || "";
      const resolvedWard = targetArea?.ward || targetRoute?.ward || rawWard || rawAreaName || "General";

      if (!resolvedAreaName) {
        throw new AppError(400, "Please select an area/route or enter your location.", "VALIDATION_ERROR");
      }

      const id = nextCodeId(state.complaints, "CMP", 2043);
      const now = Date.now();
      const aiAnalysis = classifyComplaint(state, {
        description,
        issueType,
        areaId: targetArea?.id || "",
        routeId: targetArea?.routeId || targetRoute?.id || "",
        ward: resolvedWard
      });
      const autoAssignEnabled = state.settings?.autoAssignComplaints !== false;
      const bestDriver = autoAssignEnabled
        ? findBestDriverForComplaint(state, {
            areaId: targetArea?.id || "",
            routeId: targetArea?.routeId || targetRoute?.id || "",
            ward: resolvedWard
          })
        : null;

      const newItem = {
        id,
        areaId: targetArea?.id || "",
        routeId: targetArea?.routeId || targetRoute?.id || "",
        areaName: resolvedAreaName,
        ward: resolvedWard,
        phone,
        date,
        issueType,
        description,
        photo: photoUrl,
        status: bestDriver ? "Assigned" : "Open",
        assignedTo: bestDriver ? bestDriver.label : "",
        assignedDriverId: bestDriver ? bestDriver.driver.id : null,
        adminNote: bestDriver ? `Auto-assigned by AI Dispatcher (${bestDriver.reason}).` : "",
        rejectReason: "",
        slaHours: aiAnalysis.recommendedSlaHours || state.settings.slaHours || env.slaHours,
        aiTriage: {
          ...aiAnalysis,
          autoAssigned: Boolean(bestDriver),
          assignReason: bestDriver?.reason || null
        },
        escalated: false,
        createdAt: now,
        updatedAt: now
      };
      state.complaints.unshift(newItem);

      const entry = appendAudit(state, {
        actor: phone ? `Resident · ${maskPhone(phone)}` : "Resident",
        role: "resident",
        category: "Complaint",
        target: id,
        detail: `Filed ${issueType} (${resolvedAreaName} · ${aiAnalysis.priority} priority · ${newItem.slaHours}h SLA${
          bestDriver ? ` · AI auto-assigned to ${bestDriver.label}` : ""
        })`
      });

      return {
        complaint: enrichComplaintWithSla(newItem, now),
        auditEntry: entry,
        ward: resolvedWard,
        assignedDriverId: bestDriver?.driver?.id || null,
        areaCoords: targetArea ? { lat: targetArea.lat, lng: targetArea.lng, street: targetArea.street } : null
      };
    });

    const publicComplaint = sanitizeComplaintForPublic(complaint);
    emitEvent("complaint:created", complaint, ["admin"]);
    if (ward) emitEvent("complaint:created", publicComplaint, [`ward:${ward}`]);
    if (assignedDriverId) {
      emitEvent(
        "driver:complaint_assigned",
        {
          ...complaint,
          lat: areaCoords?.lat ?? null,
          lng: areaCoords?.lng ?? null,
          street: areaCoords?.street || "",
          assignedAt: Date.now()
        },
        [`driver:${assignedDriverId}`]
      );
    }
    emitEvent("audit:entry", auditEntry, ["admin"]);

    res.status(201).json({ ok: true, data: publicComplaint });
  })
);

// ── One-Tap Pickup Confirmation ("Was your waste collected today?") ──
router.get(
  "/pickup-confirmations",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { areaId, date } = req.query;
    const rows = (state.pickupConfirmations || []).filter((pc) => {
      if (areaId && pc.areaId !== areaId) return false;
      if (date && pc.date !== date) return false;
      return true;
    });
    res.json({ ok: true, data: rows });
  })
);

router.post(
  "/pickup-confirmations",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const areaId = requireString(req.body?.areaId, "areaId", { min: 1, max: 40 });
    const answer = requireEnum(req.body?.answer, ["yes", "no"], "answer");
    const date = optionalString(req.body?.date, 20) || todayISO();

    const { entry, auditEntry, area } = store.mutate((state) => {
      const targetArea = state.areas.find((a) => a.id === areaId);
      if (!targetArea) throw new AppError(404, "Collection area not found.", "NOT_FOUND");

      const trip = state.trips[targetArea.routeId];
      const driverStatus = trip?.stopStatuses?.[targetArea.id]?.status || "pending";
      const mismatch = answer === "no" && driverStatus === "completed";

      const pc = {
        id: nextCodeId(state.pickupConfirmations, "PC", 104),
        areaId: targetArea.id,
        date,
        answer,
        driverStatus,
        mismatch,
        createdAt: Date.now()
      };

      state.pickupConfirmations = [
        pc,
        ...(state.pickupConfirmations || []).filter(
          (x) => !(x.areaId === targetArea.id && x.date === date)
        )
      ];

      let audit = null;
      if (mismatch) {
        audit = appendAudit(state, {
          actor: "Resident Pickup Check",
          role: "resident",
          category: "Complaint",
          target: targetArea.name,
          detail: "Flagged missed pickup despite driver 'Done' mark (mismatch alerted to Admin)"
        });
      }

      return { entry: pc, auditEntry: audit, area: targetArea };
    });

    if (entry.mismatch) {
      emitEvent("pickup:mismatch", { ...entry, areaName: area.name, ward: area.ward }, ["admin"]);
      if (auditEntry) emitEvent("audit:entry", auditEntry, ["admin"]);
    }

    res.status(201).json({ ok: true, data: entry });
  })
);

// ── Push Notification Subscriptions & Preferences (PWA Phase 2) ──
router.post(
  "/push/subscribe",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const endpoint = requireString(req.body?.endpoint, "endpoint", { min: 5, max: 1000 });
    const sub = store.mutate((state) =>
      upsertPushSubscription(state, {
        endpoint,
        keys: req.body?.keys || null,
        areaId: req.body?.areaId || null,
        enabled: req.body?.enabled,
        arrival: req.body?.arrival,
        delay: req.body?.delay,
        holiday: req.body?.holiday
      })
    );
    res.json({ ok: true, data: sub });
  })
);

router.post(
  "/push/test",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const areaId = optionalString(req.body?.areaId, 40) || null;
    const state = store.getState();
    const area = areaId ? state.areas.find((a) => a.id === areaId) : null;
    const result = await dispatchPushAlert(state, {
      type: "arrival",
      ward: area?.ward || "All Wards",
      areaId,
      title: "CleanWard Arrival Alert",
      body: `Test notification for ${area?.name || "your ward"}.`
    });
    res.json({ ok: true, data: result });
  })
);

// ── Anonymous Overflow & Dumping Reports (Phase 2) ────────
router.get(
  "/overflow-reports",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { areaId, status } = req.query;
    const reports = (state.overflowReports || []).filter((r) => {
      if (areaId && r.areaId !== areaId) return false;
      if (status && status !== "All" && r.status !== status) return false;
      return true;
    });
    res.json({ ok: true, data: reports });
  })
);

router.post(
  "/overflow-reports",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const areaId = requireString(req.body?.areaId, "areaId", { min: 1, max: 40 });
    const category = requireEnum(
      req.body?.category,
      [
        "Overflowing bin",
        "Roadside dumping",
        "Construction debris",
        "Mixed waste pile",
        "Dead animal / hazard",
        "Other"
      ],
      "category"
    );
    const severity = requireEnum(req.body?.severity, ["Low", "Medium", "High"], "severity");
    const description = optionalString(req.body?.description, 800);
    const photoUrl = saveDataUrlImage(req.body?.photo, "ovf");
    const reporterPhone = req.body?.reporterPhone
      ? String(req.body.reporterPhone).replace(/\D/g, "").slice(-10)
      : null;
    const visionTriage = await analyzeOverflowPhoto(req.body?.photo || photoUrl, { category, areaId });

    const { report, area } = store.mutate((state) => {
      const targetArea = state.areas.find((a) => a.id === areaId);
      if (!targetArea) throw new AppError(404, "Collection area not found.", "NOT_FOUND");
      const coords =
        req.body?.lat != null && req.body?.lng != null
          ? validateLatLng(req.body.lat, req.body.lng)
          : { lat: targetArea.lat, lng: targetArea.lng };

      const smartTriage = triageOverflowTextAndGeo(state, {
        category,
        description,
        severity,
        areaId: targetArea.id,
        lat: coords.lat,
        lng: coords.lng
      });
      const aiTriage =
        visionTriage.status === "ai_flagged" || visionTriage.status === "ai_checked"
          ? {
              ...visionTriage,
              nearbyDuplicate: smartTriage.nearbyDuplicate,
              labels: Array.from(new Set([...(visionTriage.labels || []), ...(smartTriage.labels || [])])).slice(0, 8)
            }
          : visionTriage.provider === "none" && !req.body?.photo && !photoUrl
          ? { ...visionTriage, suggestedSeverity: smartTriage.suggestedSeverity, nearbyDuplicate: smartTriage.nearbyDuplicate, labels: smartTriage.labels }
          : { ...smartTriage, note: smartTriage.note };

      const id = nextCodeId(state.overflowReports, "OVF", 310);
      const item = {
        id,
        areaId: targetArea.id,
        category,
        severity,
        description,
        lat: coords.lat,
        lng: coords.lng,
        photo: photoUrl,
        status: "Open",
        confirmations: 1,
        aiTriage,
        reporterPhone: reporterPhone && reporterPhone.length === 10 ? reporterPhone : null,
        createdAt: Date.now()
      };
      state.overflowReports.unshift(item);
      const { reporterPhone: _hidden, ...publicItem } = item;
      return { report: publicItem, area: targetArea };
    });

    emitEvent("overflow:created", report, ["admin", `ward:${area.ward}`]);
    res.status(201).json({ ok: true, data: report });
  })
);

router.post(
  "/overflow-reports/:id/confirm",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const updated = store.mutate((state) => {
      const report = state.overflowReports.find((r) => r.id === req.params.id);
      if (!report) throw new AppError(404, "Overflow report not found.", "NOT_FOUND");
      report.confirmations += 1;
      return report;
    });
    emitEvent("overflow:updated", updated, ["admin"]);
    res.json({ ok: true, data: updated });
  })
);

// ── Collection Ratings & Feedback (Phase 2) ───────────────
router.get(
  "/ratings",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { areaId } = req.query;
    const rows = (state.ratings || []).filter((r) => !areaId || r.areaId === areaId);
    const avg = rows.length
      ? Number((rows.reduce((sum, r) => sum + r.stars, 0) / rows.length).toFixed(2))
      : 0;
    res.json({ ok: true, data: rows, meta: { count: rows.length, average: avg } });
  })
);

router.post(
  "/ratings",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const areaId = requireString(req.body?.areaId, "areaId", { min: 1, max: 40 });
    const stars = validateIntRange(req.body?.stars, 1, 5, "stars");
    const flags = Array.isArray(req.body?.flags)
      ? req.body.flags.map((f) => String(f).trim()).filter(Boolean).slice(0, 8)
      : [];
    const comment = optionalString(req.body?.comment, 500);

    const rating = store.mutate((state) => {
      const area = state.areas.find((a) => a.id === areaId);
      if (!area) throw new AppError(404, "Collection area not found.", "NOT_FOUND");
      const item = {
        id: makeUniqueId("RT"),
        areaId: area.id,
        stars,
        flags,
        comment,
        createdAt: Date.now()
      };
      state.ratings.unshift(item);
      return item;
    });

    res.status(201).json({ ok: true, data: rating });
  })
);

// ── Bulk Waste Pickup Booking ─────────────────────────────
router.get(
  "/bulk-pickups",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const { areaId, phone } = req.query;
    const rows = (state.bulkPickups || [])
      .filter((b) => {
        if (areaId && b.areaId !== areaId) return false;
        if (phone && b.phone !== String(phone).replace(/\D/g, "").slice(-10)) return false;
        return true;
      })
      .map(({ phone: _hidden, ...rest }) => rest);
    res.json({ ok: true, data: rows });
  })
);

router.post(
  "/bulk-pickups",
  anonWriteLimiter,
  asyncHandler(async (req, res) => {
    const areaId = requireString(req.body?.areaId, "areaId", { min: 1, max: 40 });
    const itemType = requireEnum(
      req.body?.itemType,
      ["Furniture", "Old appliances", "Construction debris", "Garden waste", "E-Waste", "Other"],
      "itemType"
    );
    const preferredDate = requireString(req.body?.preferredDate, "Preferred date", { min: 8, max: 20 });
    const description = requireString(req.body?.description, "Description", { min: 4, max: 600 });
    const phone = req.body?.phone ? String(req.body.phone).replace(/\D/g, "").slice(-10) : "";

    const { booking, auditEntry, area } = store.mutate((state) => {
      const targetArea = state.areas.find((a) => a.id === areaId);
      if (!targetArea) throw new AppError(404, "Collection area not found.", "NOT_FOUND");
      if (!state.bulkPickups) state.bulkPickups = [];

      const id = nextCodeId(state.bulkPickups, "BLK", 101);
      const item = {
        id,
        areaId: targetArea.id,
        itemType,
        preferredDate,
        description,
        phone: phone.length === 10 ? phone : null,
        status: "Open",
        adminNote: "",
        createdAt: Date.now()
      };
      state.bulkPickups.unshift(item);

      const entry = appendAudit(state, {
        actor: "Resident",
        role: "resident",
        category: "BulkPickup",
        target: `${id} · ${targetArea.name}`,
        detail: `Booked bulk pickup: ${itemType} on ${preferredDate}`
      });
      const { phone: _hidden, ...publicItem } = item;
      return { booking: publicItem, auditEntry: entry, area: targetArea };
    });

    emitEvent("bulk:created", booking, ["admin", `ward:${area.ward}`]);
    emitEvent("audit:entry", auditEntry, ["admin"]);
    res.status(201).json({ ok: true, data: booking });
  })
);

// ── Green Points & Rewards (Verified Reports Only) ────────
router.get(
  "/green-points",
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const phone = String(req.query?.phone || "").replace(/\D/g, "").slice(-10);
    const ledger = state.greenPoints || [];

    if (phone.length === 10) {
      const mine = ledger.filter((g) => g.phone === phone);
      const totalPoints = mine.reduce((sum, g) => sum + Number(g.points || 0), 0);
      return res.json({
        ok: true,
        data: {
          totalPoints,
          history: mine.map(({ phone: _h, ...rest }) => rest)
        }
      });
    }

    // Aggregate leaderboard (masked phones for privacy)
    const totals = new Map();
    for (const entry of ledger) {
      const masked = maskPhone(entry.phone || "");
      totals.set(masked, (totals.get(masked) || 0) + Number(entry.points || 0));
    }
    const leaderboard = Array.from(totals.entries())
      .map(([resident, points]) => ({ resident, points }))
      .sort((a, b) => b.points - a.points)
      .slice(0, 10);

    res.json({
      ok: true,
      data: {
        totalAwarded: ledger.reduce((sum, g) => sum + Number(g.points || 0), 0),
        leaderboard
      }
    });
  })
);

export default router;
