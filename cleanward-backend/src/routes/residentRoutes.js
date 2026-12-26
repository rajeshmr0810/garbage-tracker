import { Router } from "express";
import { store } from "../db/store.js";
import { env } from "../config/env.js";
import { asyncHandler, AppError } from "../utils/errors.js";
import { makeUniqueId, maskPhone, nextCodeId, todayISO } from "../utils/crypto.js";
import {
  optionalString,
  requireEnum,
  requireString,
  validateIntRange,
  validateLatLng
} from "../utils/validate.js";
import { requireResident } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { appendAudit } from "../services/auditService.js";
import { enrichComplaintWithSla, sortComplaintsBySla } from "../services/slaService.js";
import { saveDataUrlImage } from "../services/uploadService.js";
import { dispatchPushAlert, upsertPushSubscription } from "../services/pushService.js";
import { emitEvent } from "../realtime/socket.js";

const router = Router();
const anonWriteLimiter = rateLimit({ windowMs: 60_000, max: 30, keyPrefix: "res_anon" });

// ── Complaints (OTP-Verified Resident Only) ───────────────
router.get(
  "/complaints",
  ...requireResident,
  asyncHandler(async (req, res) => {
    const state = store.getState();
    const nowMs = Date.now();
    const mine = sortComplaintsBySla(
      state.complaints.filter((c) => c.phone === req.user.phone),
      nowMs
    ).map((c) => enrichComplaintWithSla(c, nowMs));

    res.json({ ok: true, data: mine });
  })
);

router.post(
  "/complaints",
  ...requireResident,
  asyncHandler(async (req, res) => {
    const areaId = requireString(req.body?.areaId, "areaId", { min: 1, max: 40 });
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

    const { complaint, auditEntry, area } = store.mutate((state) => {
      const targetArea = state.areas.find((a) => a.id === areaId);
      if (!targetArea) throw new AppError(404, "Collection area not found.", "NOT_FOUND");

      const id = nextCodeId(state.complaints, "CMP", 2043);
      const now = Date.now();
      const newItem = {
        id,
        areaId: targetArea.id,
        phone: req.user.phone,
        date,
        issueType,
        description,
        photo: photoUrl,
        status: "Open",
        assignedTo: "",
        adminNote: "",
        rejectReason: "",
        slaHours: state.settings.slaHours || env.slaHours,
        escalated: false,
        createdAt: now,
        updatedAt: now
      };
      state.complaints.unshift(newItem);

      const entry = appendAudit(state, {
        actor: `Resident · ${maskPhone(req.user.phone)}`,
        role: "resident",
        category: "Complaint",
        target: id,
        detail: `Filed ${issueType} (${newItem.slaHours}h SLA started)`
      });

      return { complaint: enrichComplaintWithSla(newItem, now), auditEntry: entry, area: targetArea };
    });

    emitEvent("complaint:created", complaint, ["admin", `ward:${area.ward}`]);
    emitEvent("audit:entry", auditEntry, ["admin"]);

    res.status(201).json({ ok: true, data: complaint });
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

    const { report, area } = store.mutate((state) => {
      const targetArea = state.areas.find((a) => a.id === areaId);
      if (!targetArea) throw new AppError(404, "Collection area not found.", "NOT_FOUND");
      const coords =
        req.body?.lat != null && req.body?.lng != null
          ? validateLatLng(req.body.lat, req.body.lng)
          : { lat: targetArea.lat, lng: targetArea.lng };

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
        createdAt: Date.now()
      };
      state.overflowReports.unshift(item);
      return { report: item, area: targetArea };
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

export default router;
