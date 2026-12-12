import mongoose from "mongoose";
import Grievance from "../models/GrievanceModel.js";
import { sendAutoResolutionEmailToStudent } from "./emailService.js";

export const DEFAULT_VERIFICATION_AUTO_CLOSE_HOURS = 36;
export const DEFAULT_VERIFICATION_SWEEP_INTERVAL_MS = 60 * 1000;

let isAutoCloseSweepRunning = false;
let activeIntervalId = null;

/**
 * Returns the verification window duration in hours (defaults to 36h).
 */
export function getVerificationWindowHours() {
  const parsed = Number(process.env.VERIFICATION_AUTO_CLOSE_HOURS);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_VERIFICATION_AUTO_CLOSE_HOURS;
}

/**
 * Returns the sweep interval in milliseconds (defaults to 60s).
 */
export function getVerificationSweepIntervalMs() {
  const parsed = Number(process.env.VERIFICATION_SWEEP_INTERVAL_MS);
  if (Number.isFinite(parsed) && parsed >= 1000) {
    return parsed;
  }
  return DEFAULT_VERIFICATION_SWEEP_INTERVAL_MS;
}

/**
 * Computes the timestamp before which a Verification ticket is expired.
 */
export function getVerificationCutoffDate(
  now = new Date(),
  windowHours = getVerificationWindowHours()
) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return new Date(nowMs - windowHours * 60 * 60 * 1000);
}

/**
 * Checks in memory whether a grievance in Verification status has exceeded the 36h window.
 */
export function isVerificationWindowExpired(
  grievance,
  now = new Date(),
  windowHours = getVerificationWindowHours()
) {
  if (!grievance || grievance.status !== "Verification") {
    return false;
  }

  const proposedRef = grievance.resolutionProposedAt || grievance.updatedAt;
  if (!proposedRef) {
    return false;
  }

  const proposedMs = new Date(proposedRef).getTime();
  if (!Number.isFinite(proposedMs)) {
    return false;
  }

  const cutoffMs = getVerificationCutoffDate(now, windowHours).getTime();
  return proposedMs <= cutoffMs;
}

/**
 * Builds the MongoDB filter for grievances stuck in Verification beyond the cutoff window.
 * Includes a fallback on updatedAt for legacy records missing resolutionProposedAt.
 */
export function buildExpiredVerificationQuery(cutoffDate) {
  return {
    status: "Verification",
    $or: [
      { resolutionProposedAt: { $lte: cutoffDate } },
      { resolutionProposedAt: null, updatedAt: { $lte: cutoffDate } },
      { resolutionProposedAt: { $exists: false }, updatedAt: { $lte: cutoffDate } },
    ],
  };
}

/**
 * Atomically transitions a single grievance from Verification -> Resolved (autoClosed: true),
 * emits real-time socket update, and sends a non-blocking student email notification.
 */
export async function autoCloseGrievanceById({
  grievanceId,
  GrievanceModel = Grievance,
  now = new Date(),
  io = null,
  notifyEmail = sendAutoResolutionEmailToStudent,
  windowHours = getVerificationWindowHours(),
} = {}) {
  if (!grievanceId) return null;

  const updated = await GrievanceModel.findOneAndUpdate(
    {
      _id: grievanceId,
      status: "Verification",
    },
    {
      $set: {
        status: "Resolved",
        autoClosed: true,
        updatedAt: now,
      },
    },
    { new: true }
  );

  if (!updated) {
    return null;
  }

  if (io && typeof io.emit === "function") {
    try {
      io.emit("grievance:updated", {
        grievanceId: String(updated._id),
        userId: updated.userId,
        status: updated.status,
        autoClosed: true,
      });
    } catch (socketErr) {
      console.warn("⚠️ Verification auto-close socket emit warning:", socketErr.message);
    }
  }

  if (typeof notifyEmail === "function") {
    try {
      await notifyEmail({
        grievance: updated,
        verificationWindowHours: windowHours,
      });
    } catch (emailErr) {
      console.warn("⚠️ Verification auto-close email warning:", emailErr.message);
    }
  }

  return updated;
}

/**
 * Finds and atomically auto-resolves all grievances whose verification window has elapsed.
 */
export async function autoCloseExpiredVerifications({
  GrievanceModel = Grievance,
  now = new Date(),
  io = null,
  notifyEmail = sendAutoResolutionEmailToStudent,
  windowHours = getVerificationWindowHours(),
  skipConcurrencyLock = false,
} = {}) {
  // Skip when running against default Mongoose model before DB connection is ready
  if (GrievanceModel === Grievance && mongoose.connection.readyState !== 1) {
    return { scannedCount: 0, closedCount: 0, closedIds: [], skipped: "db_not_ready" };
  }

  if (!skipConcurrencyLock && isAutoCloseSweepRunning) {
    return { scannedCount: 0, closedCount: 0, closedIds: [], skipped: "already_running" };
  }

  if (!skipConcurrencyLock) {
    isAutoCloseSweepRunning = true;
  }

  try {
    const cutoffDate = getVerificationCutoffDate(now, windowHours);
    const candidates = await GrievanceModel.find(
      buildExpiredVerificationQuery(cutoffDate),
      { _id: 1 }
    );

    const closedIds = [];
    for (const candidate of candidates) {
      const closed = await autoCloseGrievanceById({
        grievanceId: candidate._id,
        GrievanceModel,
        now,
        io,
        notifyEmail,
        windowHours,
      });
      if (closed) {
        closedIds.push(String(closed._id));
      }
    }

    if (closedIds.length > 0) {
      console.log(
        `✅ [VerificationAutoClose] Auto-resolved ${closedIds.length} grievance(s) after ${windowHours}h verification timeout.`
      );
    }

    return {
      scannedCount: candidates.length,
      closedCount: closedIds.length,
      closedIds,
    };
  } finally {
    if (!skipConcurrencyLock) {
      isAutoCloseSweepRunning = false;
    }
  }
}

/**
 * Starts the periodic background job that auto-resolves expired Verification grievances.
 */
export function startVerificationAutoCloseJob(
  io = null,
  {
    intervalMs = getVerificationSweepIntervalMs(),
    windowHours = getVerificationWindowHours(),
    runImmediately = true,
  } = {}
) {
  if (activeIntervalId) {
    clearInterval(activeIntervalId);
    activeIntervalId = null;
  }

  const runSweep = () =>
    autoCloseExpiredVerifications({
      io,
      windowHours,
    }).catch((err) => {
      console.error("❌ [VerificationAutoClose] Sweep error:", err);
    });

  if (runImmediately) {
    runSweep();
  }

  activeIntervalId = setInterval(runSweep, intervalMs);
  if (typeof activeIntervalId.unref === "function") {
    activeIntervalId.unref();
  }

  console.log(
    `⏱️ [VerificationAutoClose] Background job active (window: ${windowHours}h, sweep every ${Math.round(intervalMs / 1000)}s)`
  );

  return {
    intervalId: activeIntervalId,
    stop: () => {
      if (activeIntervalId) {
        clearInterval(activeIntervalId);
        activeIntervalId = null;
      }
    },
  };
}
