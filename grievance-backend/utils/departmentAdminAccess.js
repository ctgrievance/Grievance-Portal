/**
 * Shared helpers for multi-head department leadership and per-(admin, department)
 * grievance access permissions ("resolve" vs "view_only").
 */

export const normalizeDeptKey = (dept) =>
  String(dept || "")
    .trim()
    .toLowerCase()
    .replace(/\s*(?:&|and)\s*/g, " and ")
    .replace(/\s+/g, " ");

export const isDeptMatch = (deptA, deptB) => {
  const normA = normalizeDeptKey(deptA);
  const normB = normalizeDeptKey(deptB);
  if (!normA || !normB) return false;
  return normA === normB || normA.includes(normB) || normB.includes(normA);
};

export const normalizeAccessMode = (mode) =>
  String(mode || "").trim().toLowerCase() === "view_only" ? "view_only" : "resolve";

export const getUserAdminDepartments = (userRecord) => {
  if (!userRecord) return [];
  const rawList = Array.isArray(userRecord.adminDepartments) && userRecord.adminDepartments.length > 0
    ? userRecord.adminDepartments
    : (userRecord.adminDepartment ? [userRecord.adminDepartment] : []);

  const seen = new Set();
  const result = [];
  for (const dept of rawList) {
    const clean = String(dept || "").trim();
    const key = normalizeDeptKey(clean);
    if (clean && key && !seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
};

export const matchesAdminDepartment = (adminRecord, deptName, allowFallback = false) => {
  if (!adminRecord || !adminRecord.isDeptAdmin || !deptName) return false;
  const targetNorm = normalizeDeptKey(deptName);
  const deptList = Array.isArray(adminRecord.adminDepartments)
    ? adminRecord.adminDepartments.filter(Boolean)
    : [];

  if (!allowFallback) {
    if (deptList.length > 0) {
      return deptList.some((d) => normalizeDeptKey(d) === targetNorm);
    }
    return Boolean(adminRecord.adminDepartment && normalizeDeptKey(adminRecord.adminDepartment) === targetNorm);
  }

  return (
    deptList.some((d) => isDeptMatch(d, deptName)) ||
    Boolean(adminRecord.adminDepartment && isDeptMatch(adminRecord.adminDepartment, deptName))
  );
};

export const getDeptAdminAccessMode = (userRecord, department) => {
  if (!userRecord || !department) return "resolve";
  const perms = Array.isArray(userRecord.adminDepartmentPermissions)
    ? userRecord.adminDepartmentPermissions
    : [];
  if (perms.length === 0) return "resolve";

  const targetNorm = normalizeDeptKey(department);
  const exact = perms.find((p) => p && normalizeDeptKey(p.department) === targetNorm);
  if (exact) return normalizeAccessMode(exact.accessMode);

  const fuzzy = perms.find((p) => p && isDeptMatch(p.department, department));
  return fuzzy ? normalizeAccessMode(fuzzy.accessMode) : "resolve";
};

export const canResolveDepartmentGrievances = (userRecord, department) => {
  if (!userRecord) return true;
  const idUpper = String(userRecord.id || "").trim().toUpperCase();
  if (userRecord.isMasterAdmin || idUpper === "10001") return true;
  if (!userRecord.isDeptAdmin) return true;
  if (!department) return true;
  return getDeptAdminAccessMode(userRecord, department) !== "view_only";
};

export const upsertAdminDepartmentPermission = (existingPerms = [], department, accessMode = "resolve") => {
  const cleanDept = String(department || "").trim();
  const targetNorm = normalizeDeptKey(cleanDept);
  const mode = normalizeAccessMode(accessMode);

  const list = Array.isArray(existingPerms) ? existingPerms : [];
  const filtered = list
    .filter((p) => p && p.department && normalizeDeptKey(p.department) !== targetNorm)
    .map((p) => ({
      department: String(p.department).trim(),
      accessMode: normalizeAccessMode(p.accessMode)
    }));

  if (cleanDept) {
    filtered.push({ department: cleanDept, accessMode: mode });
  }
  return filtered;
};

export const pruneAdminDepartmentPermissions = (existingPerms = [], activeDepartments = []) => {
  const activeKeys = new Set((activeDepartments || []).map(normalizeDeptKey).filter(Boolean));
  return (Array.isArray(existingPerms) ? existingPerms : [])
    .filter((p) => p && p.department && activeKeys.has(normalizeDeptKey(p.department)))
    .map((p) => ({
      department: String(p.department).trim(),
      accessMode: normalizeAccessMode(p.accessMode)
    }));
};

export const mergeAdminDepartmentPermissions = (primaryPerms = [], secondaryPerms = []) => {
  const map = new Map();
  for (const p of [...(secondaryPerms || []), ...(primaryPerms || [])]) {
    if (!p || !p.department) continue;
    const key = normalizeDeptKey(p.department);
    if (!key) continue;
    map.set(key, {
      department: String(p.department).trim(),
      accessMode: normalizeAccessMode(p.accessMode)
    });
  }
  return Array.from(map.values());
};

export const loadMergedDepartmentAdmins = async ({ StaffUser, User, AdminStaffModel }) => {
  const selectFields = "id fullName email isDeptAdmin adminDepartment adminDepartments adminDepartmentPermissions";
  const [staffAdmins, userAdmins, legacyAdminStaff] = await Promise.all([
    StaffUser ? StaffUser.find({ isDeptAdmin: true }).select(selectFields).lean() : [],
    User ? User.find({ isDeptAdmin: true }).select(selectFields).lean() : [],
    AdminStaffModel ? AdminStaffModel.find({ isDeptAdmin: true }).select("id fullName isDeptAdmin adminDepartment adminDepartments adminDepartmentPermissions").lean() : []
  ]);

  const merged = new Map();
  // Priority: legacy AdminStaffModel < User < StaffUser (same order preserves StaffUser email/permissions)
  for (const record of [...legacyAdminStaff, ...userAdmins, ...staffAdmins]) {
    if (!record?.id) continue;
    const key = String(record.id).trim().toUpperCase();
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...record });
    } else {
      if (record.fullName) existing.fullName = record.fullName;
      if (record.email) existing.email = record.email;
      if (Array.isArray(record.adminDepartments) && record.adminDepartments.length > 0) {
        existing.adminDepartments = record.adminDepartments;
      }
      if (record.adminDepartment) existing.adminDepartment = record.adminDepartment;
      existing.adminDepartmentPermissions = mergeAdminDepartmentPermissions(
        record.adminDepartmentPermissions,
        existing.adminDepartmentPermissions
      );
    }
  }
  return Array.from(merged.values());
};

export const findDepartmentAdmins = (admins, department) => {
  if (!department || !Array.isArray(admins) || admins.length === 0) return [];
  const exact = admins.filter((a) => matchesAdminDepartment(a, department, false));
  if (exact.length > 0) return exact;
  return admins.filter((a) => matchesAdminDepartment(a, department, true));
};

export const findAdminInList = (admins, department) => {
  const all = findDepartmentAdmins(admins, department);
  return all.length > 0 ? all[0] : null;
};

export const loadMergedStaffAccountById = async (actorId, { StaffUser, User }) => {
  const cleanId = String(actorId || "").trim().toUpperCase();
  if (!cleanId) return null;

  const [staffUser, userDoc] = await Promise.all([
    StaffUser ? StaffUser.findOne({ id: cleanId }).lean() : null,
    User ? User.findOne({ id: cleanId }).lean() : null
  ]);

  if (!staffUser && !userDoc) return null;

  const primary = staffUser || userDoc;
  const secondary = staffUser ? userDoc : null;

  const adminDepartments =
    Array.isArray(primary?.adminDepartments) && primary.adminDepartments.length > 0
      ? primary.adminDepartments
      : (Array.isArray(secondary?.adminDepartments) && secondary.adminDepartments.length > 0
          ? secondary.adminDepartments
          : (primary?.adminDepartment || secondary?.adminDepartment ? [primary?.adminDepartment || secondary?.adminDepartment] : []));

  return {
    id: primary.id,
    role: primary.role || secondary?.role,
    isMasterAdmin: Boolean(primary?.isMasterAdmin || secondary?.isMasterAdmin || cleanId === "10001"),
    isDeptAdmin: Boolean(primary?.isDeptAdmin ?? secondary?.isDeptAdmin),
    adminDepartment: primary?.adminDepartment || secondary?.adminDepartment || "",
    adminDepartments,
    adminDepartmentPermissions: mergeAdminDepartmentPermissions(
      primary?.adminDepartmentPermissions,
      secondary?.adminDepartmentPermissions
    )
  };
};
