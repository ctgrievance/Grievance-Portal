import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VERIFICATION_AUTO_CLOSE_HOURS,
  getVerificationCutoffDate,
  isVerificationWindowExpired,
  buildExpiredVerificationQuery,
  autoCloseGrievanceById,
  autoCloseExpiredVerifications,
} from "./verificationAutoClose.js";

test("isVerificationWindowExpired handles 36h threshold and legacy updatedAt fallback", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");

  // 35h 59m ago -> not expired
  const almostExpired = {
    status: "Verification",
    resolutionProposedAt: new Date(now.getTime() - (36 * 60 - 1) * 60 * 1000),
  };
  assert.equal(isVerificationWindowExpired(almostExpired, now), false);

  // Exactly 36h ago -> expired
  const exactExpired = {
    status: "Verification",
    resolutionProposedAt: new Date(now.getTime() - 36 * 60 * 60 * 1000),
  };
  assert.equal(isVerificationWindowExpired(exactExpired, now), true);

  // Legacy doc missing resolutionProposedAt falls back to updatedAt
  const legacyExpired = {
    status: "Verification",
    resolutionProposedAt: null,
    updatedAt: new Date(now.getTime() - 40 * 60 * 60 * 1000),
  };
  assert.equal(isVerificationWindowExpired(legacyExpired, now), true);

  // Non-Verification status -> never expired
  const alreadyResolved = {
    status: "Resolved",
    resolutionProposedAt: new Date(now.getTime() - 72 * 60 * 60 * 1000),
  };
  assert.equal(isVerificationWindowExpired(alreadyResolved, now), false);
});

test("buildExpiredVerificationQuery builds expected cutoff query", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");
  const cutoff = getVerificationCutoffDate(now, DEFAULT_VERIFICATION_AUTO_CLOSE_HOURS);
  const query = buildExpiredVerificationQuery(cutoff);

  assert.equal(query.status, "Verification");
  assert.equal(query.$or.length, 3);
  assert.deepEqual(query.$or[0], { resolutionProposedAt: { $lte: cutoff } });
  assert.deepEqual(query.$or[1], { resolutionProposedAt: null, updatedAt: { $lte: cutoff } });
  assert.deepEqual(query.$or[2], {
    resolutionProposedAt: { $exists: false },
    updatedAt: { $lte: cutoff },
  });
});

test("autoCloseGrievanceById atomically resolves Verification ticket, emits socket, and sends email", async () => {
  const now = new Date("2026-12-12T12:00:00.000Z");
  const emitted = [];
  const emailed = [];
  let receivedFilter = null;
  let receivedUpdate = null;

  const mockModel = {
    async findOneAndUpdate(filter, update) {
      receivedFilter = filter;
      receivedUpdate = update;
      return {
        _id: "g123",
        userId: "24100101",
        name: "Test Student",
        email: "student@ctuniversity.in",
        category: "Examination",
        status: "Resolved",
        autoClosed: true,
      };
    },
  };

  const mockIo = {
    emit(event, payload) {
      emitted.push({ event, payload });
    },
  };

  const result = await autoCloseGrievanceById({
    grievanceId: "g123",
    GrievanceModel: mockModel,
    now,
    io: mockIo,
    notifyEmail: async (args) => {
      emailed.push(args);
    },
  });

  assert.equal(result.status, "Resolved");
  assert.equal(result.autoClosed, true);
  assert.deepEqual(receivedFilter, { _id: "g123", status: "Verification" });
  assert.deepEqual(receivedUpdate, {
    $set: { status: "Resolved", autoClosed: true, updatedAt: now },
  });
  assert.deepEqual(emitted, [
    {
      event: "grievance:updated",
      payload: {
        grievanceId: "g123",
        userId: "24100101",
        status: "Resolved",
        autoClosed: true,
      },
    },
  ]);
  assert.equal(emailed.length, 1);
  assert.equal(emailed[0].verificationWindowHours, 36);
});

test("autoCloseGrievanceById skips notifications on concurrent status change and tolerates email errors", async () => {
  const emitted = [];
  const mockIo = {
    emit(event, payload) {
      emitted.push({ event, payload });
    },
  };

  const raceResult = await autoCloseGrievanceById({
    grievanceId: "g999",
    GrievanceModel: {
      async findOneAndUpdate() {
        return null;
      },
    },
    io: mockIo,
    notifyEmail: async () => {
      throw new Error("Should not be called");
    },
  });

  assert.equal(raceResult, null);
  assert.equal(emitted.length, 0);

  const resilientResult = await autoCloseGrievanceById({
    grievanceId: "g555",
    GrievanceModel: {
      async findOneAndUpdate() {
        return { _id: "g555", userId: "24100102", status: "Resolved", autoClosed: true };
      },
    },
    io: mockIo,
    notifyEmail: async () => {
      throw new Error("SMTP down");
    },
  });

  assert.equal(resilientResult._id, "g555");
  assert.equal(emitted.length, 1);
});

test("autoCloseExpiredVerifications scans expired tickets and skips concurrent-modified ones", async () => {
  const docs = new Map([
    ["g1", { _id: "g1", userId: "24100101", status: "Verification" }],
    ["g2", { _id: "g2", userId: "24100102", status: "Assigned" }], // simulated race change
  ]);

  const mockModel = {
    async find(query) {
      assert.equal(query.status, "Verification");
      return [{ _id: "g1" }, { _id: "g2" }];
    },
    async findOneAndUpdate(filter, update) {
      const doc = docs.get(filter._id);
      if (!doc || doc.status !== filter.status) return null;
      const updated = { ...doc, ...update.$set };
      docs.set(filter._id, updated);
      return updated;
    },
  };

  const summary = await autoCloseExpiredVerifications({
    GrievanceModel: mockModel,
    now: new Date("2026-12-12T12:00:00.000Z"),
    notifyEmail: async () => {},
    skipConcurrencyLock: true,
  });

  assert.equal(summary.scannedCount, 2);
  assert.equal(summary.closedCount, 1);
  assert.deepEqual(summary.closedIds, ["g1"]);
  assert.equal(docs.get("g1").status, "Resolved");
  assert.equal(docs.get("g1").autoClosed, true);
  assert.equal(docs.get("g2").status, "Assigned");
});
