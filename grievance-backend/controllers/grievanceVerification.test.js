import test from "node:test";
import assert from "node:assert/strict";
import Grievance from "../models/GrievanceModel.js";
import { updateGrievanceStatus, verifyResolution } from "./grievanceController.js";

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test("verifyResolution rejects reopen if grievance was already auto-closed", async (t) => {
  const origFindById = Grievance.findById;
  t.after(() => {
    Grievance.findById = origFindById;
  });

  Grievance.findById = async () => ({
    _id: "g_closed",
    status: "Resolved",
    autoClosed: true,
  });

  const req = {
    params: { id: "g_closed" },
    body: { action: "reject", feedback: "Still broken" },
    app: { get: () => null },
  };
  const res = createMockRes();

  await verifyResolution(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.alreadyResolved, true);
  assert.equal(res.body.autoClosed, true);
});

test("verifyResolution auto-closes immediately when 36h window has elapsed before sweep", async (t) => {
  const origFindById = Grievance.findById;
  const origFindOneAndUpdate = Grievance.findOneAndUpdate;
  t.after(() => {
    Grievance.findById = origFindById;
    Grievance.findOneAndUpdate = origFindOneAndUpdate;
  });

  const expiredAt = new Date(Date.now() - 37 * 60 * 60 * 1000);
  Grievance.findById = async () => ({
    _id: "g_expired",
    userId: "24100101",
    status: "Verification",
    resolutionProposedAt: expiredAt,
  });
  Grievance.findOneAndUpdate = async (filter, update) => {
    assert.deepEqual(filter, { _id: "g_expired", status: "Verification" });
    assert.equal(update.$set.status, "Resolved");
    assert.equal(update.$set.autoClosed, true);
    return {
      _id: "g_expired",
      userId: "24100101",
      status: "Resolved",
      autoClosed: true,
    };
  };

  const req = {
    params: { id: "g_expired" },
    body: { action: "reject", feedback: "Late reject" },
    app: { get: () => null },
  };
  const res = createMockRes();

  await verifyResolution(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.alreadyResolved, true);
  assert.equal(res.body.autoClosed, true);
  assert.equal(res.body.grievance.status, "Resolved");
});

test("updateGrievanceStatus blocks stale student reopen fallback on Resolved grievance", async (t) => {
  const origFindById = Grievance.findById;
  t.after(() => {
    Grievance.findById = origFindById;
  });

  Grievance.findById = async () => ({
    _id: "g_done",
    status: "Resolved",
    autoClosed: true,
  });

  const req = {
    params: { id: "g_done" },
    body: {
      status: "Assigned",
      resolutionRemarks: "[Reopened #1 by Student: test]",
      verificationAttempts: 1,
    },
    app: { get: () => null },
  };
  const res = createMockRes();

  await updateGrievanceStatus(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.alreadyResolved, true);
});
