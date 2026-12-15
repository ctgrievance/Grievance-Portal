import test from "node:test";
import assert from "node:assert/strict";
import Grievance from "../models/GrievanceModel.js";
import StaffUser from "../models/StaffUser.js";
import User from "../models/UserModel.js";
import {
  normalizeDeptKey,
  getDeptAdminAccessMode,
  canResolveDepartmentGrievances,
  upsertAdminDepartmentPermission,
  pruneAdminDepartmentPermissions,
  mergeAdminDepartmentPermissions,
  findDepartmentAdmins,
} from "../utils/departmentAdminAccess.js";
import {
  updateGrievanceStatus,
  assignToStaff,
  rejectGrievanceByStaff,
  resolveExtension,
  hideGrievance,
  transferGrievance,
} from "./grievanceController.js";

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

test("findDepartmentAdmins returns all co-heads for the same department", () => {
  const admins = [
    { id: "21001", fullName: "Head One", isDeptAdmin: true, adminDepartments: ["Accounts", "HR"] },
    { id: "21002", fullName: "Head Two", isDeptAdmin: true, adminDepartments: ["Accounts"] },
    { id: "21003", fullName: "Other Head", isDeptAdmin: true, adminDepartments: ["Transport"] },
  ];

  const accountsHeads = findDepartmentAdmins(admins, "Accounts").map((a) => a.id);
  assert.deepEqual(accountsHeads, ["21001", "21002"]);

  const hrHeads = findDepartmentAdmins(admins, "HR").map((a) => a.id);
  assert.deepEqual(hrHeads, ["21001"]);
});

test("per-admin per-department accessMode allows independent resolve vs view_only per dept", () => {
  const multiHead = {
    id: "21001",
    isDeptAdmin: true,
    isMasterAdmin: false,
    adminDepartments: ["Accounts", "HR"],
    adminDepartmentPermissions: [
      { department: "Accounts", accessMode: "view_only" },
      { department: "HR", accessMode: "resolve" },
    ],
  };

  assert.equal(getDeptAdminAccessMode(multiHead, "Accounts"), "view_only");
  assert.equal(getDeptAdminAccessMode(multiHead, "HR"), "resolve");
  assert.equal(canResolveDepartmentGrievances(multiHead, "Accounts"), false);
  assert.equal(canResolveDepartmentGrievances(multiHead, "HR"), true);

  // Master admin and regular team staff always have resolve access
  assert.equal(
    canResolveDepartmentGrievances({ ...multiHead, isMasterAdmin: true }, "Accounts"),
    true
  );
  assert.equal(
    canResolveDepartmentGrievances({ id: "22005", isDeptAdmin: false, adminDepartmentPermissions: multiHead.adminDepartmentPermissions }, "Accounts"),
    true
  );
});

test("upsert and prune keep adminDepartmentPermissions aligned with active departments", () => {
  let perms = upsertAdminDepartmentPermission([], "Research & Development", "view_only");
  perms = upsertAdminDepartmentPermission(perms, "Accounts", "resolve");
  perms = upsertAdminDepartmentPermission(perms, "Research and Development", "resolve");

  assert.equal(perms.length, 2);
  assert.equal(normalizeDeptKey(perms[1].department), "research and development");
  assert.equal(perms[1].accessMode, "resolve");

  const pruned = pruneAdminDepartmentPermissions(perms, ["Accounts"]);
  assert.deepEqual(pruned, [{ department: "Accounts", accessMode: "resolve" }]);

  const merged = mergeAdminDepartmentPermissions(
    [{ department: "Accounts", accessMode: "view_only" }],
    [{ department: "Accounts", accessMode: "resolve" }, { department: "HR", accessMode: "resolve" }]
  );
  assert.deepEqual(merged, [
    { department: "Accounts", accessMode: "view_only" },
    { department: "HR", accessMode: "resolve" },
  ]);
});

test("view-only department head is blocked from all grievance mutations while resolve head succeeds", async (t) => {
  const origGFindById = Grievance.findById;
  const origGFindByIdAndUpdate = Grievance.findByIdAndUpdate;
  const origSUFindOne = StaffUser.findOne;
  const origUFindOne = User.findOne;

  t.after(() => {
    Grievance.findById = origGFindById;
    Grievance.findByIdAndUpdate = origGFindByIdAndUpdate;
    StaffUser.findOne = origSUFindOne;
    User.findOne = origUFindOne;
  });

  const sampleGrievance = {
    _id: "g_acc_1",
    userId: "24100111",
    name: "Student A",
    email: "",
    category: "Accounts",
    status: "Pending",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    currentCustodian: { department: "Accounts", role: "admin" },
    extensionRequest: { status: "Pending", requestedDate: new Date("2026-12-20T00:00:00Z"), reason: "Need more time" },
    save: async () => {},
  };

  const hrGrievance = {
    ...sampleGrievance,
    _id: "g_hr_1",
    category: "HR",
    currentCustodian: { department: "HR", role: "admin" },
    save: async () => {},
  };

  Grievance.findById = async (id) => (id === "g_hr_1" ? hrGrievance : sampleGrievance);
  Grievance.findByIdAndUpdate = async (id, update) => ({ ...sampleGrievance, _id: id, ...update });

  const viewOnlyHead = {
    id: "30001",
    role: "admin",
    isDeptAdmin: true,
    isMasterAdmin: false,
    adminDepartment: "Accounts",
    adminDepartments: ["Accounts", "HR"],
    adminDepartmentPermissions: [
      { department: "Accounts", accessMode: "view_only" },
      { department: "HR", accessMode: "resolve" },
    ],
  };

  const coHeadResolve = {
    id: "30002",
    role: "admin",
    isDeptAdmin: true,
    isMasterAdmin: false,
    adminDepartment: "Accounts",
    adminDepartments: ["Accounts"],
    adminDepartmentPermissions: [{ department: "Accounts", accessMode: "resolve" }],
  };

  const mockLookup = (q) => ({
    lean: async () => {
      if (q?.id === "30001") return viewOnlyHead;
      if (q?.id === "30002") return coHeadResolve;
      return null;
    },
  });
  StaffUser.findOne = (q) => (q?.id ? mockLookup(q) : null);
  User.findOne = () => ({ lean: async () => null });

  // 1. updateGrievanceStatus blocked for 30001 in Accounts
  const resUpdate = createMockRes();
  await updateGrievanceStatus(
    { params: { id: "g_acc_1" }, user: { id: "30001" }, body: { status: "Resolved", resolvedBy: "30001" }, app: { get: () => null } },
    resUpdate
  );
  assert.equal(resUpdate.statusCode, 403);
  assert.match(resUpdate.body.message, /View-Only/i);

  // 2. assignToStaff blocked for 30001 in Accounts
  const resAssign = createMockRes();
  await assignToStaff(
    { params: { id: "g_acc_1" }, user: { id: "30001" }, body: { staffId: "22010", adminId: "30001" }, app: { get: () => null } },
    resAssign
  );
  assert.equal(resAssign.statusCode, 403);

  // 3. rejectGrievanceByStaff blocked for 30001 in Accounts
  const resReject = createMockRes();
  await rejectGrievanceByStaff(
    { params: { id: "g_acc_1" }, user: { id: "30001" }, body: { reason: "Not valid grievance", rejectedBy: "30001" } },
    resReject
  );
  assert.equal(resReject.statusCode, 403);

  // 4. resolveExtension blocked for 30001 in Accounts
  const resExtBlocked = createMockRes();
  await resolveExtension(
    { params: { id: "g_acc_1" }, user: { id: "30001" }, body: { action: "approve" } },
    resExtBlocked
  );
  assert.equal(resExtBlocked.statusCode, 403);

  // 5. hideGrievance blocked for 30001 in Accounts
  const resHide = createMockRes();
  await hideGrievance({ params: { id: "g_acc_1" }, user: { id: "30001" } }, resHide);
  assert.equal(resHide.statusCode, 403);

  // 6. transferGrievance blocked for 30001 in Accounts
  const resTransfer = createMockRes();
  await transferGrievance(
    {
      params: { id: "g_acc_1" },
      user: { id: "30001", isDeptAdmin: true },
      body: { targetDepartment: "HR", reason: "Needs HR review", transferredBy: "30001", transferredByRole: "admin" },
    },
    resTransfer
  );
  assert.equal(resTransfer.statusCode, 403);

  // 7. Same user 30001 CAN resolve extension in HR where accessMode === "resolve"
  const resExtAllowed = createMockRes();
  await resolveExtension(
    { params: { id: "g_hr_1" }, user: { id: "30001" }, body: { action: "approve" } },
    resExtAllowed
  );
  assert.equal(resExtAllowed.statusCode, 200);

  // 8. Co-head 30002 CAN update status in Accounts where their accessMode === "resolve"
  const resCoHeadUpdate = createMockRes();
  await updateGrievanceStatus(
    { params: { id: "g_acc_1" }, user: { id: "30002" }, body: { status: "In Progress", resolvedBy: "30002" }, app: { get: () => null } },
    resCoHeadUpdate
  );
  assert.equal(resCoHeadUpdate.statusCode, 200);
  assert.equal(resCoHeadUpdate.body.grievance.status, "In Progress");
});
