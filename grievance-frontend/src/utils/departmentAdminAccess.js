/**
 * Frontend helpers for multi-head department leadership and per-(admin, department)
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

export const getDeptAdminAccessMode = (userOrStaff, department) => {
  if (!userOrStaff || !department) return "resolve";
  const perms = Array.isArray(userOrStaff.adminDepartmentPermissions)
    ? userOrStaff.adminDepartmentPermissions
    : [];
  if (perms.length === 0) return "resolve";

  const targetNorm = normalizeDeptKey(department);
  const exact = perms.find((p) => p && normalizeDeptKey(p.department) === targetNorm);
  if (exact) return normalizeAccessMode(exact.accessMode);

  const fuzzy = perms.find((p) => p && isDeptMatch(p.department, department));
  return fuzzy ? normalizeAccessMode(fuzzy.accessMode) : "resolve";
};

export const canResolveDepartmentGrievances = (userOrStaff, department) => {
  if (!userOrStaff) return true;
  const idUpper = String(userOrStaff.id || "").trim().toUpperCase();
  if (userOrStaff.isMasterAdmin || idUpper === "10001") return true;
  if (!userOrStaff.isDeptAdmin) return true;
  if (!department) return true;
  return getDeptAdminAccessMode(userOrStaff, department) !== "view_only";
};

export const getStoredUserObject = () => {
  try {
    return JSON.parse(localStorage.getItem("user") || "{}");
  } catch {
    return {};
  }
};

export const getStoredDeptAdminAccessMode = (department) => {
  if (!department) return "resolve";
  const idUpper = String(localStorage.getItem("grievance_id") || "").trim().toUpperCase();
  const isMaster = localStorage.getItem("is_master_admin") === "true" || idUpper === "10001";
  if (isMaster) return "resolve";

  const storedUser = getStoredUserObject();
  const isDeptAdmin =
    localStorage.getItem("is_dept_admin") === "true" ||
    storedUser.isDeptAdmin === true ||
    (localStorage.getItem("grievance_role") || storedUser.role || "").toLowerCase() === "admin";

  if (!isDeptAdmin) return "resolve";

  let storedPerms = [];
  try {
    const raw = localStorage.getItem("admin_department_permissions");
    if (raw) storedPerms = JSON.parse(raw);
  } catch {
    storedPerms = [];
  }

  const perms =
    Array.isArray(storedPerms) && storedPerms.length > 0
      ? storedPerms
      : (Array.isArray(storedUser.adminDepartmentPermissions) ? storedUser.adminDepartmentPermissions : []);

  return getDeptAdminAccessMode({ adminDepartmentPermissions: perms }, department);
};
