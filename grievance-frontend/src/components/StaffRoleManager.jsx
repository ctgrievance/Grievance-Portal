import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  ShieldIcon,
  LockIcon,
  AlertCircleIcon,
  CheckCircleIcon,
  XIcon,
  UserIcon,
  SearchIcon,
  EditIcon,
  StarIcon,
  SaveIcon,
  EyeIcon,
  EyeOffIcon,
  DynamicSpinner,
  DynamicLoadingState
} from "./Icons";
import { getDeptAdminAccessMode } from "../utils/departmentAdminAccess";

const DEFAULT_DEPARTMENTS = [
  "Accounts",
  "Admission",
  "CRC (Placement)",
  "Examination",
  "HR",
  "School of Allied Health Sciences",
  "School of Design and innovation",
  "School of Engineering and Technology",
  "School of Hotel Management",
  "School of Law",
  "School of Management Studies",
  "School of Pharmaceutical Sciences",
  "School of Social Sciences and Liberal Arts",
  "Student Section",
  "Student Welfare",
  "Transport"
];

function StaffRoleManager() {
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [msgType, setMsgType] = useState("info"); // success | error | info
  const [searchQuery, setSearchQuery] = useState("");
  const [filterDept, setFilterDept] = useState("all");
  const [filterRole, setFilterRole] = useState("all"); // all | admins | team | general
  const [sortMode, setSortMode] = useState("admins-first"); // admins-first | alpha | rating-high | rating-low

  // Current logged-in user details
  const requesterId = localStorage.getItem("grievance_id") ||
    (localStorage.getItem("user") ? (() => { try { return JSON.parse(localStorage.getItem("user")).id; } catch (e) { return ""; } })() : "");
  const myDept = localStorage.getItem("admin_department"); // e.g. "Student Welfare"
  const isMasterAdmin = localStorage.getItem("is_master_admin") === "true";
  const isRoot10001 = isMasterAdmin || String(requesterId || "").trim().toUpperCase() === "10001";

  // Dynamic Departments State
  const [departmentsList, setDepartmentsList] = useState([]);

  // Modal States
  const [selectedStaffForManage, setSelectedStaffForManage] = useState(null);
  const [selectedReviewsStaff, setSelectedReviewsStaff] = useState(null);
  const [processingId, setProcessingId] = useState(null);
  const [selectedDeptToAssign, setSelectedDeptToAssign] = useState("");
  const [selectedHeadAccessMode, setSelectedHeadAccessMode] = useState("resolve");
  const [selectedTeamDeptToAssign, setSelectedTeamDeptToAssign] = useState("");

  // Direct Super Admin Creation State (Root 10001 only)
  const [showCreateSuperAdminModal, setShowCreateSuperAdminModal] = useState(false);
  const [createAdminForm, setCreateAdminForm] = useState({
    id: "",
    password: "",
    fullName: "",
    email: ""
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [createAdminMsg, setCreateAdminMsg] = useState("");
  const [createAdminMsgType, setCreateAdminMsgType] = useState("info");
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [revokingSuperAdmin, setRevokingSuperAdmin] = useState(false);

  // Delegated permissions states (Ceiling Rule)
  const [deptPermissionsForStaff, setDeptPermissionsForStaff] = useState({
    allowStudentRecords: false,
    allowStaffRecords: false,
    allowRegisteredStudents: false,
    allowRegisteredStaff: false,
    loading: false
  });
  const [staffPermissionsDraft, setStaffPermissionsDraft] = useState({
    allowStudentRecords: false,
    allowStaffRecords: false,
    allowRegisteredStudents: false,
    allowRegisteredStaff: false
  });
  const [savingPermissions, setSavingPermissions] = useState(false);

  // Auto-clear message notification
  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(() => {
      setMsg("");
    }, 4000);
    return () => clearTimeout(timer);
  }, [msg]);

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (selectedStaffForManage) setSelectedStaffForManage(null);
        if (selectedReviewsStaff) setSelectedReviewsStaff(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedStaffForManage, selectedReviewsStaff]);

  // Fetch all departments
  useEffect(() => {
    const fetchDepartments = async () => {
      try {
        const res = await fetch(
          `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/departments`
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setDepartmentsList(data.map((d) => d.name));
          }
        }
      } catch (err) {
        console.warn("Failed to fetch departments in StaffRoleManager:", err);
      }
    };
    fetchDepartments();
  }, []);

  // Fetch staff list from backend
  const fetchStaffList = useCallback(async () => {
    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin-staff/all`,
        {
          headers: {
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`
          }
        }
      );
      if (res.ok) {
        const data = await res.json();
        setStaffList(data);
        return data;
      }
    } catch (err) {
      console.error("Failed to fetch staff list:", err);
    } finally {
      setLoading(false);
    }
    return null;
  }, []);

  useEffect(() => {
    fetchStaffList();
  }, [fetchStaffList]);

  // Handle Role Promote or Demote
  const handleRoleChange = async (targetStaffId, action, department, accessMode = "resolve") => {
    if ((action === "promote" || action === "assign_team") && !department) {
      alert("Please select a department first.");
      return;
    }

    if (action === "promote") {
      if (isMasterAdmin) {
        const modeText = accessMode === "view_only"
          ? "View Only (can view grievances & export, cannot resolve/assign)"
          : "Can Resolve (full grievance resolution & management)";
        const confirmed = window.confirm(
          `Appoint ${selectedStaffForManage?.fullName || "this staff member"} as Department Head for "${department}"?\n\nAccess Level: ${modeText}\nNote: Multiple Department Heads can manage the same department simultaneously.`
        );
        if (!confirmed) return;
      } else {
        const confirmed = window.confirm(
          `Add ${selectedStaffForManage?.fullName || "this staff member"} to the "${department}" team?`
        );
        if (!confirmed) return;
      }
    } else if (action === "assign_team") {
      const confirmed = window.confirm(
        `Assign ${selectedStaffForManage?.fullName || "this staff member"} to the "${department}" team as a Team Member?`
      );
      if (!confirmed) return;
    }

    setProcessingId(targetStaffId);
    setMsg("Updating staff role permissions...");
    setMsgType("info");

    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin-staff/role`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`
          },
          body: JSON.stringify({
            requesterId: requesterId || localStorage.getItem("grievance_id"),
            targetStaffId,
            action,
            department,
            ...(action === "promote" && isMasterAdmin ? { accessMode } : {})
          })
        }
      );

      const data = await res.json();
      if (res.ok) {
        setMsg(data.message || "Role updated successfully.");
        setMsgType("success");
        const updatedList = await fetchStaffList();

        // If managing modal is open for this user, refresh their data live inside the modal
        if (updatedList && selectedStaffForManage?.id === targetStaffId) {
          const fresh = updatedList.find((s) => s.id === targetStaffId);
          if (fresh) {
            setSelectedStaffForManage(fresh);
          }
        }
        setSelectedDeptToAssign("");
        setSelectedHeadAccessMode("resolve");
        setSelectedTeamDeptToAssign("");
      } else {
        setMsg(data.message || "Failed to update role.");
        setMsgType("error");
      }
    } catch (err) {
      setMsg("Network connection error. Please try again.");
      setMsgType("error");
    } finally {
      setProcessingId(null);
    }
  };

  // Toggle Grievance Access Mode ("resolve" vs "view_only") for a Dept Head in a specific department
  const handleSetHeadAccessMode = async (targetStaffId, department, accessMode) => {
    if (!isMasterAdmin || !targetStaffId || !department) return;
    setProcessingId(targetStaffId);
    setMsg("Updating department head access mode...");
    setMsgType("info");

    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin-staff/role`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`
          },
          body: JSON.stringify({
            requesterId: requesterId || localStorage.getItem("grievance_id"),
            targetStaffId,
            action: "set_dept_access",
            department,
            accessMode
          })
        }
      );

      const data = await res.json();
      if (res.ok) {
        setMsg(data.message || "Access mode updated.");
        setMsgType("success");
        const updatedList = await fetchStaffList();
        if (updatedList && selectedStaffForManage?.id === targetStaffId) {
          const fresh = updatedList.find((s) => s.id === targetStaffId);
          if (fresh) {
            setSelectedStaffForManage(fresh);
          }
        }
      } else {
        setMsg(data.message || "Failed to update access mode.");
        setMsgType("error");
      }
    } catch (err) {
      setMsg("Network connection error. Please try again.");
      setMsgType("error");
    } finally {
      setProcessingId(null);
    }
  };

  // Transfer Ownership (Master Admin Only)
  const handleTransferOwnership = async (newMasterId, staffName) => {
    const isRoot10001 = String(requesterId || "").trim().toUpperCase() === "10001";
    let confirmTransfer;
    if (isRoot10001) {
      confirmTransfer = window.confirm(
        `Make ${staffName} (${newMasterId}) a Super Administrator?\n\nBoth you and ${staffName} will have full Super Admin privileges.`
      );
    } else {
      confirmTransfer = window.confirm(
        `CRITICAL: Transfer MASTER ADMINISTRATOR rights to ${staffName} (${newMasterId})?\n\nYou will forfeit master access and be demoted.`
      );
    }
    if (!confirmTransfer) return;

    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin/transfer-ownership`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`
          },
          body: JSON.stringify({ newMasterId })
        }
      );
      const data = await res.json();
      if (res.ok) {
        if (isRoot10001) {
          alert(`✅ ${staffName} (${newMasterId}) is now a Super Administrator! You remain Super Admin.`);
          setSelectedStaffForManage(null);
          await fetchStaffList();
        } else {
          alert("Ownership successfully transferred. Please login again.");
          localStorage.clear();
          window.location.href = "/";
        }
      } else {
        alert("Error: " + (data.message || "Could not transfer ownership"));
      }
    } catch (err) {
      alert("Server error occurred while transferring ownership.");
    }
  };

  // Create Dedicated Super Admin (10001 Only)
  const handleCreateSuperAdmin = async (e) => {
    e?.preventDefault();
    const cleanId = String(createAdminForm.id || "").trim().toUpperCase();
    const cleanPass = String(createAdminForm.password || "").trim();

    if (!cleanId) {
      setCreateAdminMsg("Please enter an Admin ID.");
      setCreateAdminMsgType("error");
      return;
    }
    if (cleanId === "10001") {
      setCreateAdminMsg("ID 10001 is already the Root Super Administrator.");
      setCreateAdminMsgType("error");
      return;
    }
    if (/^\d{8}$/.test(cleanId)) {
      setCreateAdminMsg("8-digit numeric IDs are reserved for Students. Please use a 5-digit staff ID (e.g. 10002).");
      setCreateAdminMsgType("error");
      return;
    }
    if (!cleanPass || cleanPass.length < 6) {
      setCreateAdminMsg("Password must be at least 6 characters long.");
      setCreateAdminMsgType("error");
      return;
    }

    setCreatingAdmin(true);
    setCreateAdminMsg("Provisioning Super Admin credentials...");
    setCreateAdminMsgType("info");

    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin/create-super-admin`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`
          },
          body: JSON.stringify({
            id: cleanId,
            password: cleanPass,
            fullName: createAdminForm.fullName,
            email: createAdminForm.email
          })
        }
      );
      const data = await res.json();
      if (res.ok) {
        setMsg(`✅ Dedicated Super Admin created successfully for ID: ${cleanId}. They can now log in!`);
        setMsgType("success");
        setShowCreateSuperAdminModal(false);
        setCreateAdminForm({ id: "", password: "", fullName: "", email: "" });
        await fetchStaffList();
      } else {
        setCreateAdminMsg(data.message || "Failed to create Super Admin.");
        setCreateAdminMsgType("error");
      }
    } catch (err) {
      setCreateAdminMsg("Server connection error. Please try again.");
      setCreateAdminMsgType("error");
    } finally {
      setCreatingAdmin(false);
    }
  };

  // Revoke Super Admin Privileges (10001 Only)
  const handleRevokeSuperAdmin = async (targetStaffId, staffName) => {
    const isRoot10001 = String(requesterId || "").trim().toUpperCase() === "10001";
    if (!isRoot10001) return;

    const confirmRevoke = window.confirm(
      `Revoke Super Admin privileges from ${staffName || targetStaffId} (${targetStaffId})?\n\nThis account will be reverted to regular staff.`
    );
    if (!confirmRevoke) return;

    setRevokingSuperAdmin(true);
    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin/revoke-super-admin`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`
          },
          body: JSON.stringify({ targetStaffId })
        }
      );
      const data = await res.json();
      if (res.ok) {
        alert(data.message || "Super Admin privileges revoked successfully.");
        setSelectedStaffForManage(null);
        await fetchStaffList();
      } else {
        alert("Error: " + (data.message || "Failed to revoke Super Admin"));
      }
    } catch (err) {
      alert("Server error occurred while revoking Super Admin privileges.");
    } finally {
      setRevokingSuperAdmin(false);
    }
  };

  // Fetch department permissions to enforce ceiling rule for delegated permissions
  const fetchDeptPermsForStaff = useCallback(async (deptName, currentStaffPerms) => {
    setStaffPermissionsDraft({
      allowStudentRecords: !!currentStaffPerms?.allowStudentRecords,
      allowStaffRecords: !!currentStaffPerms?.allowStaffRecords,
      allowRegisteredStudents: !!currentStaffPerms?.allowRegisteredStudents,
      allowRegisteredStaff: !!currentStaffPerms?.allowRegisteredStaff,
    });

    if (!deptName) {
      setDeptPermissionsForStaff({
        allowStudentRecords: false,
        allowStaffRecords: false,
        allowRegisteredStudents: false,
        allowRegisteredStaff: false,
        loading: false,
      });
      return;
    }

    setDeptPermissionsForStaff((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/departments/permissions/${encodeURIComponent(deptName)}`
      );
      if (res.ok) {
        const data = await res.json();
        setDeptPermissionsForStaff({
          allowStudentRecords: !!data.allowStudentRecords,
          allowStaffRecords: !!data.allowStaffRecords,
          allowRegisteredStudents: !!data.allowRegisteredStudents,
          allowRegisteredStaff: !!data.allowRegisteredStaff,
          loading: false,
        });
        return;
      }
    } catch (err) {
      console.warn("Could not fetch department permissions for staff:", err);
    }

    setDeptPermissionsForStaff({
      allowStudentRecords: false,
      allowStaffRecords: false,
      allowRegisteredStudents: false,
      allowRegisteredStaff: false,
      loading: false,
    });
  }, []);

  // Open Manage Role Modal and initialize draft & department ceiling permissions
  const openManageModal = (staff) => {
    setSelectedStaffForManage(staff);
    setSelectedHeadAccessMode("resolve");
    setSelectedDeptToAssign(
      !staff.isDeptAdmin && staff.adminDepartment ? staff.adminDepartment : ""
    );
    setSelectedTeamDeptToAssign(
      !staff.isDeptAdmin && staff.adminDepartment ? staff.adminDepartment : ""
    );
    const targetDept = staff.adminDepartment || myDept || staff.staffDepartment || "";
    fetchDeptPermsForStaff(targetDept, staff.delegatedPermissions);
  };

  // Save Delegated Permissions for Selected Staff Member
  const handleSavePermissions = async () => {
    if (!selectedStaffForManage) return;
    setSavingPermissions(true);
    setMsg("Updating delegated permissions...");
    setMsgType("info");

    try {
      const targetDept = selectedStaffForManage.adminDepartment || myDept || selectedStaffForManage.staffDepartment || "";
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin-staff/role`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("grievance_token")}`,
          },
          body: JSON.stringify({
            requesterId: requesterId || localStorage.getItem("grievance_id"),
            targetStaffId: selectedStaffForManage.id,
            action: "update_permissions",
            department: targetDept,
            permissions: staffPermissionsDraft,
            delegatedPermissions: staffPermissionsDraft,
          }),
        }
      );

      const data = await res.json();
      if (res.ok) {
        setMsg(data.message || "Permissions updated successfully.");
        setMsgType("success");
        const updatedList = await fetchStaffList();
        if (updatedList) {
          const fresh = updatedList.find((s) => s.id === selectedStaffForManage.id);
          if (fresh) {
            setSelectedStaffForManage(fresh);
            setStaffPermissionsDraft(fresh.delegatedPermissions || {});
          }
        }
      } else {
        setMsg(data.message || "Failed to update permissions.");
        setMsgType("error");
      }
    } catch (err) {
      setMsg("Network connection error. Please try again.");
      setMsgType("error");
    } finally {
      setSavingPermissions(false);
    }
  };

  // Helper to count active delegated permissions
  const getActiveDelegatedCount = (staff) => {
    if (!staff?.delegatedPermissions) return 0;
    return [
      staff.delegatedPermissions.allowStudentRecords,
      staff.delegatedPermissions.allowStaffRecords,
      staff.delegatedPermissions.allowRegisteredStudents,
      staff.delegatedPermissions.allowRegisteredStaff,
    ].filter(Boolean).length;
  };

  // Helper to check if a staff member belongs to a department
  // Matches registered department, profile department, or assigned admin department
  const isStaffInDepartment = (staff, targetDept) => {
    if (!staff || !targetDept) return false;
    const target = targetDept.trim().toLowerCase().replace(/\s+/g, ' ');

    // 1. Registered or profile department
    const registeredDept = (staff.staffDepartment || staff.department || "").trim().toLowerCase().replace(/\s+/g, ' ');

    // 2. Assigned admin departments
    const assignedDepts = [
      ...(Array.isArray(staff.adminDepartments) ? staff.adminDepartments : []),
      staff.adminDepartment
    ].filter(Boolean).map((d) => d.trim().toLowerCase().replace(/\s+/g, ' '));

    const checkMatch = (deptStr) => {
      if (!deptStr) return false;
      const d = deptStr.toLowerCase().replace(/\s+/g, ' ');
      if (d === target) return true;

      // Normalize '&' to 'and' for robust matching
      const normD = d.replace(/&/g, 'and');
      const normTarget = target.replace(/&/g, 'and');

      if (normD === normTarget) return true;

      // Special match for CRC / Placement variations
      const isCrcTarget = normTarget.includes("crc") || normTarget.includes("placement");
      if (isCrcTarget && (normD.includes("crc") || normD.includes("placement"))) return true;

      // Substring match for lengthy titles (e.g. "School of Engineering and Technology")
      if (normD.length > 4 && (normTarget.includes(normD) || normD.includes(normTarget))) return true;

      return false;
    };

    if (checkMatch(registeredDept)) return true;
    if (assignedDepts.some(checkMatch)) return true;

    return false;
  };

  // Check whether logged-in user can edit target staff
  const canEdit = (staff) => {
    if (isMasterAdmin) return true;
    if (staff.id === requesterId && staff.isDeptAdmin) return false;
    return isStaffInDepartment(staff, myDept);
  };

  // All valid departments list
  const allDepartments = useMemo(() => {
    return departmentsList.length > 0 ? departmentsList : DEFAULT_DEPARTMENTS;
  }, [departmentsList]);

  // Clean staff list (exclude student 8-digit IDs, hide 10001 from non-10001 users)
  // When logged in as Department Admin (!isMasterAdmin), scope ONLY to myDept!
  const validStaffList = useMemo(() => {
    const isRoot10001 = String(requesterId || "").trim().toUpperCase() === "10001";
    let baseList = staffList;
    if (!isRoot10001) {
      baseList = baseList.filter((s) => String(s.id).trim().toUpperCase() !== "10001");
    }
    const nonStudents = baseList.filter((s) => s.id && s.id.length !== 8);
    if (isMasterAdmin) {
      return nonStudents;
    }
    // Department Admin: ONLY show staff from their department (registration, profile, or assignment)
    return nonStudents.filter((s) => isStaffInDepartment(s, myDept));
  }, [staffList, isMasterAdmin, myDept, requesterId]);

  // Summary Metrics
  const totalStaffCount = validStaffList.length;
  const adminStaffCount = validStaffList.filter((s) => s.isDeptAdmin).length;
  const teamStaffCount = validStaffList.filter((s) => s.adminDepartment && !s.isDeptAdmin).length;
  const generalStaffCount = validStaffList.filter((s) => !s.isDeptAdmin && !s.adminDepartment).length;

  // Filtered & Sorted Staff List
  const filteredStaffList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...validStaffList];

    // Role filter
    if (filterRole === "super_admins") {
      list = list.filter((s) => s.isMasterAdmin);
    } else if (filterRole === "admins") {
      list = list.filter((s) => s.isDeptAdmin);
    } else if (filterRole === "team") {
      list = list.filter((s) => s.adminDepartment && !s.isDeptAdmin);
    } else if (filterRole === "general") {
      list = list.filter((s) => !s.isDeptAdmin && !s.adminDepartment && !s.isMasterAdmin);
    }

    // Department filter (only applicable when Master Admin selects a specific department)
    if (isMasterAdmin && filterDept !== "all") {
      list = list.filter((s) => isStaffInDepartment(s, filterDept));
    }

    // Search query
    if (q) {
      list = list.filter(
        (s) =>
          (s.fullName || "").toLowerCase().includes(q) ||
          (s.id || "").toLowerCase().includes(q) ||
          (s.adminDepartment || "").toLowerCase().includes(q) ||
          (s.staffDepartment || "").toLowerCase().includes(q) ||
          (s.department || "").toLowerCase().includes(q)
      );
    }

    // Sorting
    if (sortMode === "admins-first") {
      list.sort((a, b) => {
        if (a.isMasterAdmin && !b.isMasterAdmin) return -1;
        if (!a.isMasterAdmin && b.isMasterAdmin) return 1;
        if (a.isDeptAdmin && !b.isDeptAdmin) return -1;
        if (!a.isDeptAdmin && b.isDeptAdmin) return 1;
        const aTeam = a.adminDepartment && !a.isDeptAdmin;
        const bTeam = b.adminDepartment && !b.isDeptAdmin;
        if (aTeam && !bTeam) return -1;
        if (!aTeam && bTeam) return 1;
        return (a.fullName || "").localeCompare(b.fullName || "");
      });
    } else if (sortMode === "alpha") {
      list.sort((a, b) => (a.fullName || "").localeCompare(b.fullName || ""));
    } else if (sortMode === "rating-high") {
      list.sort((a, b) => {
        const aR = a.averageRating !== null && a.averageRating !== undefined ? a.averageRating : -1;
        const bR = b.averageRating !== null && b.averageRating !== undefined ? b.averageRating : -1;
        if (bR !== aR) return bR - aR;
        return (b.totalRatings || 0) - (a.totalRatings || 0);
      });
    } else if (sortMode === "rating-low") {
      list.sort((a, b) => {
        const aR = a.averageRating !== null && a.averageRating !== undefined ? a.averageRating : 999;
        const bR = b.averageRating !== null && b.averageRating !== undefined ? b.averageRating : 999;
        if (aR !== bR) return aR - bR;
        return (a.totalRatings || 0) - (b.totalRatings || 0);
      });
    }

    return list;
  }, [validStaffList, filterRole, filterDept, isMasterAdmin, searchQuery, sortMode]);

  // Helper to get array of assigned departments for a staff member
  const getStaffDepartments = (staff) => {
    if (!staff) return [];
    if (Array.isArray(staff.adminDepartments) && staff.adminDepartments.length > 0) {
      return staff.adminDepartments;
    }
    if (staff.adminDepartment) {
      return [staff.adminDepartment];
    }
    return [];
  };

  const hasActiveFilters = searchQuery !== "" || filterRole !== "all" || filterDept !== "all";

  const handleResetFilters = () => {
    setSearchQuery("");
    setFilterRole("all");
    setFilterDept("all");
    setSortMode("admins-first");
  };

  return (
    <div className="staff-mgr-container">
      {/* HEADER WITH AUTHORITY BADGE */}
      <div className="staff-mgr-header">
        <div className="staff-mgr-title-group">
          <h2>Staff & Role Management</h2>
          <p>
            {isMasterAdmin
              ? "Appoint department heads, assign team responsibilities, and monitor administrative coverage."
              : `Manage staff assignments and team roles for ${myDept}.`}
          </p>
        </div>

        <div className="staff-mgr-meta-badges">
          {isMasterAdmin ? (
            <span className="staff-authority-badge master">
              <ShieldIcon width="14" height="14" />
              Master Administrator • All Departments
            </span>
          ) : (
            <span className="staff-authority-badge dept">
              <ShieldIcon width="14" height="14" />
              Department Admin • {myDept}
            </span>
          )}

          {/* 👑 Direct Provision Super Admin Button (Root 10001 / Master Admin) */}
          {isRoot10001 && (
            <button
              type="button"
              className="staff-btn-create-superadmin"
              onClick={() => {
                setCreateAdminForm({ id: "", password: "", fullName: "", email: "" });
                setCreateAdminMsg("");
                setShowCreateSuperAdminModal(true);
              }}
              title="Create Dedicated Super Admin Credentials"
            >
              <ShieldIcon width="14" height="14" />
              <span>+ Create Super Admin</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI METRIC SUMMARY */}
      <div className="staff-kpi-ribbon">
        <div className="staff-kpi-item">
          <span className="label">Total Staff</span>
          <div className="val">{totalStaffCount}</div>
        </div>
        <div className="staff-kpi-item">
          <span className="label">Department Heads</span>
          <div className="val">{adminStaffCount}</div>
        </div>
        <div className="staff-kpi-item">
          <span className="label">Team Members</span>
          <div className="val">{teamStaffCount}</div>
        </div>
        <div className="staff-kpi-item">
          <span className="label">General Staff</span>
          <div className="val">{generalStaffCount}</div>
        </div>
      </div>

      {/* ALERT NOTIFICATION */}
      {msg && (
        <div
          className={`reg-users-alert ${msgType === "error" ? "error" : "success"}`}
          style={{ marginBottom: "16px" }}
        >
          {msgType === "error" ? (
            <AlertCircleIcon width="16" height="16" />
          ) : (
            <CheckCircleIcon width="16" height="16" />
          )}
          <span>{msg}</span>
        </div>
      )}

      {/* COMPACT FILTER & SEARCH BAR (DESKTOP INLINE, MOBILE 2x2 GRID) */}
      <div className="staff-filters-bar">
        <div className="staff-search-box">
          <span className="staff-search-icon">
            <SearchIcon width="15" height="15" />
          </span>
          <input
            type="text"
            className="staff-search-input"
            placeholder="Search by name, ID, or department..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="staff-filter-actions">
          {/* Department Filter - Only for Master Admin, fixed for Department Admin */}
          {isMasterAdmin ? (
            <select
              className="staff-filter-select"
              value={filterDept}
              onChange={(e) => setFilterDept(e.target.value)}
            >
              <option value="all">All Departments</option>
              {allDepartments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          ) : (
            <div
              className="staff-dept-badge-fixed"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "6px",
                background: "#f1f5f9",
                border: "1px solid #cbd5e1",
                fontSize: "0.82rem",
                fontWeight: "600",
                color: "#334155"
              }}
            >
              <ShieldIcon width="13" height="13" color="#64748b" />
              <span>{myDept || "My Department"}</span>
            </div>
          )}

          {/* Role Filter */}
          <select
            className="staff-filter-select"
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
          >
            <option value="all">All Roles</option>
            {isMasterAdmin && <option value="super_admins">Super Administrators</option>}
            <option value="admins">Department Heads</option>
            <option value="team">Team Staff</option>
            <option value="general">General Staff</option>
          </select>

          {/* Sort Order */}
          <select
            className="staff-filter-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value)}
          >
            <option value="admins-first">Sort: Admins First</option>
            <option value="alpha">Sort: Name (A → Z)</option>
            <option value="rating-high">Sort: Highest Rated</option>
            <option value="rating-low">Sort: Lowest Rated</option>
          </select>

          {hasActiveFilters && (
            <button className="staff-btn-reset" onClick={handleResetFilters}>
              <XIcon width="13" height="13" /> Clear
            </button>
          )}
        </div>
      </div>

      {/* MAIN CONTENT AREA */}
      {loading ? (
        <DynamicLoadingState text="Loading staff directory..." minHeight="240px" />
      ) : filteredStaffList.length === 0 ? (
        <div style={{ padding: "40px 20px", textAlign: "center", color: "#64748b", background: "#f8fafc", borderRadius: "12px", border: "1px dashed #cbd5e1" }}>
          <p style={{ margin: 0, fontWeight: "600", fontSize: "0.95rem" }}>No staff members match your criteria</p>
          <p style={{ margin: "4px 0 0 0", fontSize: "0.85rem" }}>Try adjusting your search query or role filter.</p>
        </div>
      ) : (
        <>
          {/* DESKTOP TABLE VIEW */}
          <div className="table-container staff-desktop-table">
            <table className="staff-desktop-table">
              <thead>
                <tr>
                  <th style={{ width: "38%" }}>Staff Member</th>
                  <th style={{ width: "42%" }}>Assigned Roles & Departments</th>
                  <th style={{ width: "20%", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredStaffList.map((staff) => {
                  const staffDepts = getStaffDepartments(staff);
                  const isStaffAdmin = staff.isDeptAdmin;
                  const isStaffTeam = Boolean(staff.adminDepartment && !staff.isDeptAdmin);
                  const isEditable = canEdit(staff);

                  return (
                    <tr key={staff.id}>
                      {/* STAFF MEMBER COLUMN (CLEAN, NO LOGO CIRCLES) */}
                      <td>
                        <div className="staff-info-cell">
                          <div className="staff-name-wrap">
                            <span className="staff-full-name">{staff.fullName}</span>
                            <span className="staff-id-pill">#{staff.id}</span>

                            {/* Ratings Pill */}
                            {staff.totalRatings > 0 && staff.averageRating !== null ? (
                              <div
                                className="staff-rating-pill"
                                onClick={() => setSelectedReviewsStaff(staff)}
                                title={`Click to view ${staff.totalRatings} student reviews`}
                              >
                                <span className="star-icon">
                                  <StarIcon width="13" height="13" />
                                </span>
                                <span>{Number(staff.averageRating).toFixed(1)}</span>
                                <span className="count">({staff.totalRatings})</span>
                              </div>
                            ) : (
                              <span className="staff-rating-none">
                                <StarIcon width="11" height="11" /> No ratings yet
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* ASSIGNED ROLES COLUMN */}
                      <td>
                        <div className="staff-roles-container">
                          {staff.isMasterAdmin ? (
                            <span className="staff-role-pill head" style={{ background: "#eef2ff", color: "#4f46e5", border: "1px solid #c7d2fe" }}>
                              <ShieldIcon width="12" height="12" /> Super Administrator
                            </span>
                          ) : isStaffAdmin ? (
                            staffDepts.length > 0 ? (
                              staffDepts.map((dept) => {
                                const mode = getDeptAdminAccessMode(staff, dept);
                                return (
                                  <span key={dept} className="staff-role-pill head">
                                    <ShieldIcon width="12" height="12" /> Head: {dept}
                                    {mode === "view_only" && (
                                      <span
                                        style={{
                                          marginLeft: "4px",
                                          fontSize: "0.66rem",
                                          background: "#fef3c7",
                                          color: "#92400e",
                                          border: "1px solid #fde68a",
                                          padding: "0 5px",
                                          borderRadius: "4px",
                                          fontWeight: "700"
                                        }}
                                        title="View-Only grievance access in this department"
                                      >
                                        View Only
                                      </span>
                                    )}
                                  </span>
                                );
                              })
                            ) : (
                              <span className="staff-role-pill head">
                                <ShieldIcon width="12" height="12" /> Department Admin
                              </span>
                            )
                          ) : isStaffTeam ? (
                            <span className="staff-role-pill team">
                              <UserIcon width="12" height="12" /> Team: {staff.adminDepartment}
                            </span>
                          ) : (
                            <span className="staff-role-pill general">
                              General Staff{staff.staffDepartment ? ` • ${staff.staffDepartment}` : ""}
                            </span>
                          )}

                          {getActiveDelegatedCount(staff) > 0 && (
                            <span className="staff-role-pill delegated" title="Has delegated department feature permissions">
                              <ShieldIcon width="11" height="11" /> {getActiveDelegatedCount(staff)} Delegated {getActiveDelegatedCount(staff) === 1 ? "Permission" : "Permissions"}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* ACTION COLUMN */}
                      <td style={{ textAlign: "right" }}>
                        {isEditable ? (
                          <button
                            className="staff-manage-btn"
                            onClick={() => openManageModal(staff)}
                          >
                            <EditIcon width="13" height="13" /> Manage Role
                          </button>
                        ) : (
                          <span className="staff-locked-pill" title="You do not have permission to modify this staff member's role">
                            <LockIcon width="12" height="12" /> Locked
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* MOBILE CARDS VIEW (CLEAN, NO LOGO CIRCLES) */}
          <div className="staff-mobile-cards">
            {filteredStaffList.map((staff) => {
              const staffDepts = getStaffDepartments(staff);
              const isStaffAdmin = staff.isDeptAdmin;
              const isStaffTeam = Boolean(staff.adminDepartment && !staff.isDeptAdmin);
              const isEditable = canEdit(staff);

              return (
                <div key={staff.id} className="staff-mobile-card">
                  <div className="staff-mobile-card-top">
                    <div className="staff-name-wrap">
                      <span className="staff-full-name">{staff.fullName}</span>
                      <span className="staff-id-pill">#{staff.id}</span>
                    </div>

                    {/* Ratings in top corner */}
                    {staff.totalRatings > 0 && staff.averageRating !== null ? (
                      <div
                        className="staff-rating-pill"
                        onClick={() => setSelectedReviewsStaff(staff)}
                      >
                        <span className="star-icon">
                          <StarIcon width="13" height="13" />
                        </span>
                        <span>{Number(staff.averageRating).toFixed(1)}</span>
                        <span className="count">({staff.totalRatings})</span>
                      </div>
                    ) : (
                      <span className="staff-rating-none">Unrated</span>
                    )}
                  </div>

                  {/* Roles */}
                  <div className="staff-roles-container">
                    {staff.isMasterAdmin ? (
                      <span className="staff-role-pill head" style={{ background: "#eef2ff", color: "#4f46e5", border: "1px solid #c7d2fe" }}>
                        <ShieldIcon width="12" height="12" /> Super Administrator
                      </span>
                    ) : isStaffAdmin ? (
                      staffDepts.length > 0 ? (
                        staffDepts.map((dept) => {
                          const mode = getDeptAdminAccessMode(staff, dept);
                          return (
                            <span key={dept} className="staff-role-pill head">
                              <ShieldIcon width="12" height="12" /> Head: {dept}
                              {mode === "view_only" && (
                                <span
                                  style={{
                                    marginLeft: "4px",
                                    fontSize: "0.66rem",
                                    background: "#fef3c7",
                                    color: "#92400e",
                                    border: "1px solid #fde68a",
                                    padding: "0 5px",
                                    borderRadius: "4px",
                                    fontWeight: "700"
                                  }}
                                >
                                  View Only
                                </span>
                              )}
                            </span>
                          );
                        })
                      ) : (
                        <span className="staff-role-pill head">
                          <ShieldIcon width="12" height="12" /> Department Admin
                        </span>
                      )
                    ) : isStaffTeam ? (
                      <span className="staff-role-pill team">
                        <UserIcon width="12" height="12" /> Team: {staff.adminDepartment}
                      </span>
                    ) : (
                      <span className="staff-role-pill general">
                        General Staff{staff.staffDepartment ? ` • ${staff.staffDepartment}` : ""}
                      </span>
                    )}

                    {getActiveDelegatedCount(staff) > 0 && (
                      <span className="staff-role-pill delegated" title="Has delegated department feature permissions">
                        <ShieldIcon width="11" height="11" /> {getActiveDelegatedCount(staff)} Delegated {getActiveDelegatedCount(staff) === 1 ? "Permission" : "Permissions"}
                      </span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="staff-mobile-card-actions">
                    {isEditable ? (
                      <button
                        className="staff-mobile-manage-btn"
                        onClick={() => openManageModal(staff)}
                      >
                        <EditIcon width="14" height="14" /> Manage Role
                      </button>
                    ) : (
                      <span className="staff-locked-pill" style={{ width: "100%", justifyContent: "center" }}>
                        <LockIcon width="13" height="13" /> Locked
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ========================================= */}
      {/* 🪟 SIMPLE MANAGE ROLE POPUP (NON-FLASHY)  */}
      {/* ========================================= */}
      {selectedStaffForManage && (() => {
        const effectiveDept = myDept || (filterDept !== "all" ? filterDept : "");
        const isMemberOfMyDept = Boolean(
          effectiveDept &&
          selectedStaffForManage.adminDepartment &&
          selectedStaffForManage.adminDepartment.toLowerCase().trim() === effectiveDept.toLowerCase().trim()
        );

        return (
          <div
            className="staff-modal-overlay"
            style={{ zIndex: 99999 }}
            onClick={() => setSelectedStaffForManage(null)}
          >
            <div
              className="staff-modal-card simple"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="staff-modal-header">
                <div>
                  <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: "700", color: "#0f172a" }}>
                    Manage Role
                  </h3>
                  <div style={{ margin: "4px 0 0 0", color: "#64748b", fontSize: "0.85rem", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span>{selectedStaffForManage.fullName}</span>
                    <span className="staff-id-pill">#{selectedStaffForManage.id}</span>
                    {selectedStaffForManage.isDeptAdmin ? (
                      <span style={{ fontSize: "0.72rem", background: "#dcfce7", color: "#166534", padding: "1px 6px", borderRadius: "4px", fontWeight: "600" }}>Dept Head</span>
                    ) : selectedStaffForManage.adminDepartment ? (
                      <span style={{ fontSize: "0.72rem", background: "#dbeafe", color: "#1e40af", padding: "1px 6px", borderRadius: "4px", fontWeight: "600" }}>Team Member</span>
                    ) : (
                      <span style={{ fontSize: "0.72rem", background: "#f1f5f9", color: "#64748b", padding: "1px 6px", borderRadius: "4px", fontWeight: "600" }}>General Staff</span>
                    )}
                  </div>
                </div>
                <button
                  className="staff-modal-close-btn"
                  onClick={() => setSelectedStaffForManage(null)}
                  title="Close"
                >
                  <XIcon width="16" height="16" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="staff-modal-body">
                {/* SECTION 1: Current Assigned Roles */}
                <div className="staff-modal-block">
                  <div className="staff-modal-block-label">
                    <span>Current Roles</span>
                    {selectedStaffForManage.isDeptAdmin &&
                      getStaffDepartments(selectedStaffForManage).length > 1 &&
                      isMasterAdmin && (
                        <button
                          className="staff-btn-revoke-all"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Are you sure you want to revoke all admin roles from ${selectedStaffForManage.fullName}?`
                              )
                            ) {
                              handleRoleChange(selectedStaffForManage.id, "demote");
                            }
                          }}
                        >
                          Remove All
                        </button>
                      )}
                  </div>

                  {selectedStaffForManage.isDeptAdmin ? (
                    <div className="staff-role-list-simple">
                      {getStaffDepartments(selectedStaffForManage).map((dept) => {
                        const currentAccessMode = getDeptAdminAccessMode(selectedStaffForManage, dept);
                        const isViewOnly = currentAccessMode === "view_only";
                        return (
                          <div
                            key={dept}
                            className="staff-role-row-simple"
                            style={{ flexWrap: "wrap", gap: "8px" }}
                          >
                            <div className="staff-role-row-title">
                              <ShieldIcon width="14" height="14" style={{ color: "#059669" }} />
                              <span>Head of <strong>{dept}</strong></span>
                              {!isMasterAdmin && (
                                <span
                                  style={{
                                    fontSize: "0.7rem",
                                    padding: "1px 6px",
                                    borderRadius: "4px",
                                    fontWeight: "700",
                                    background: isViewOnly ? "#fef3c7" : "#dcfce7",
                                    color: isViewOnly ? "#92400e" : "#166534",
                                    border: `1px solid ${isViewOnly ? "#fde68a" : "#bbf7d0"}`
                                  }}
                                >
                                  {isViewOnly ? "View Only" : "Can Resolve"}
                                </span>
                              )}
                            </div>

                            {isMasterAdmin && (
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <div className="dept-perm-mode-pill-group" title="Control whether this Head can resolve grievances or only view them">
                                  <button
                                    type="button"
                                    className={`dept-perm-mode-pill ${!isViewOnly ? "active" : ""}`}
                                    disabled={processingId === selectedStaffForManage.id}
                                    onClick={() => {
                                      if (isViewOnly) {
                                        handleSetHeadAccessMode(selectedStaffForManage.id, dept, "resolve");
                                      }
                                    }}
                                  >
                                    Can Resolve
                                  </button>
                                  <button
                                    type="button"
                                    className={`dept-perm-mode-pill ${isViewOnly ? "active" : ""}`}
                                    disabled={processingId === selectedStaffForManage.id}
                                    onClick={() => {
                                      if (!isViewOnly) {
                                        handleSetHeadAccessMode(selectedStaffForManage.id, dept, "view_only");
                                      }
                                    }}
                                  >
                                    View Only
                                  </button>
                                </div>

                                <button
                                  className="staff-btn-remove-simple"
                                  disabled={processingId === selectedStaffForManage.id}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        `Remove Head of "${dept}" role from ${selectedStaffForManage.fullName}?`
                                      )
                                    ) {
                                      handleRoleChange(selectedStaffForManage.id, "demote", dept);
                                    }
                                  }}
                                >
                                  Remove
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : selectedStaffForManage.adminDepartment ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div className="staff-role-row-simple">
                        <div className="staff-role-row-title">
                          <UserIcon width="14" height="14" style={{ color: "#2563eb" }} />
                          <span>Team Member: <strong>{selectedStaffForManage.adminDepartment}</strong></span>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          {isMasterAdmin && (
                            <button
                              className="staff-btn-promote-quick"
                              disabled={processingId === selectedStaffForManage.id}
                              onClick={() => {
                                handleRoleChange(
                                  selectedStaffForManage.id,
                                  "promote",
                                  selectedStaffForManage.adminDepartment
                                );
                              }}
                              title={`Appoint ${selectedStaffForManage.fullName} as Head of ${selectedStaffForManage.adminDepartment}`}
                            >
                              <ShieldIcon width="12" height="12" /> Appoint as Head
                            </button>
                          )}

                          {(isMasterAdmin || isMemberOfMyDept) && (
                            <button
                              className="staff-btn-remove-simple"
                              disabled={processingId === selectedStaffForManage.id}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Remove ${selectedStaffForManage.fullName} from ${selectedStaffForManage.adminDepartment} team?\n\nThey will be reassigned as General Staff.`
                                  )
                                ) {
                                  handleRoleChange(selectedStaffForManage.id, "demote");
                                }
                              }}
                            >
                              Remove from Team
                            </button>
                          )}
                        </div>
                      </div>

                      {isMemberOfMyDept && (
                        <div className="staff-team-active-card">
                          <CheckCircleIcon width="16" height="16" style={{ color: "#16a34a", flexShrink: 0, marginTop: "2px" }} />
                          <div>
                            <div style={{ fontWeight: 600, color: "#166534", fontSize: "0.85rem" }}>
                              Active Team Member
                            </div>
                            <div style={{ color: "#475569", fontSize: "0.8rem", marginTop: "2px" }}>
                              Currently assigned to the <strong>{selectedStaffForManage.adminDepartment}</strong> team. Can view and resolve grievances routed to this department.
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="staff-modal-empty-text">No administrative roles assigned (General Staff)</p>
                  )}
                </div>

                {/* SECTION 2: Assign Department Head or Team Role */}
                {isMasterAdmin ? (
                  <>
                    <div className="staff-modal-divider"></div>
                    <div className="staff-modal-block">
                      <div className="staff-modal-block-label">
                        <span>Appoint as Department Head</span>
                      </div>

                      {(() => {
                        // Only exclude departments where this staff member is ALREADY a Department Head.
                        // Team members must be fully eligible to be appointed Head of their team or any department!
                        const currentHeadDepts = (
                          selectedStaffForManage.isDeptAdmin
                            ? getStaffDepartments(selectedStaffForManage)
                            : []
                        ).map((d) => (d || "").trim().toLowerCase());

                        const availableToAdd = allDepartments.filter(
                          (d) => !currentHeadDepts.includes((d || "").trim().toLowerCase())
                        );

                        if (availableToAdd.length === 0) {
                          return (
                            <p className="staff-modal-empty-text">Already appointed as Head of all departments.</p>
                          );
                        }

                        return (
                          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                            <div className="staff-assign-row-simple">
                              <select
                                className="staff-assign-select-simple"
                                value={selectedDeptToAssign}
                                onChange={(e) => setSelectedDeptToAssign(e.target.value)}
                              >
                                <option value="">Select Department...</option>
                                {availableToAdd.map((dept) => (
                                  <option key={dept} value={dept}>
                                    {dept}
                                  </option>
                                ))}
                              </select>

                              <button
                                className="staff-assign-btn-simple"
                                disabled={!selectedDeptToAssign || processingId === selectedStaffForManage.id}
                                onClick={() => {
                                  if (!selectedDeptToAssign) return;
                                  handleRoleChange(
                                    selectedStaffForManage.id,
                                    "promote",
                                    selectedDeptToAssign,
                                    selectedHeadAccessMode
                                  );
                                }}
                              >
                                {processingId === selectedStaffForManage.id ? "Assigning..." : "Assign as Head"}
                              </button>
                            </div>

                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: "10px",
                                padding: "6px 10px",
                                background: "#f8fafc",
                                border: "1px solid #e2e8f0",
                                borderRadius: "8px",
                                flexWrap: "wrap"
                              }}
                            >
                              <span className="dept-perm-mode-label">Grievance Permission:</span>
                              <div className="dept-perm-mode-pill-group">
                                <button
                                  type="button"
                                  className={`dept-perm-mode-pill ${selectedHeadAccessMode !== "view_only" ? "active" : ""}`}
                                  onClick={() => setSelectedHeadAccessMode("resolve")}
                                >
                                  Can Resolve
                                </button>
                                <button
                                  type="button"
                                  className={`dept-perm-mode-pill ${selectedHeadAccessMode === "view_only" ? "active" : ""}`}
                                  onClick={() => setSelectedHeadAccessMode("view_only")}
                                >
                                  <EyeIcon width="12" height="12" />
                                  <span>View Only</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {!selectedStaffForManage.isDeptAdmin && (
                        <div style={{ marginTop: "14px", paddingTop: "14px", borderTop: "1px dashed #e2e8f0" }}>
                          <div className="staff-modal-block-label">
                            <span>
                              {selectedStaffForManage.adminDepartment
                                ? "Transfer to Department Team"
                                : "Assign as Department Team Member"}
                            </span>
                          </div>
                          <div className="staff-assign-row-simple">
                            <select
                              className="staff-assign-select-simple"
                              value={selectedTeamDeptToAssign}
                              onChange={(e) => setSelectedTeamDeptToAssign(e.target.value)}
                            >
                              <option value="">Select Team Department...</option>
                              {allDepartments
                                .filter(
                                  (d) =>
                                    d.toLowerCase() !==
                                    (selectedStaffForManage.adminDepartment || "").toLowerCase()
                                )
                                .map((dept) => (
                                  <option key={dept} value={dept}>
                                    {dept}
                                  </option>
                                ))}
                            </select>

                            <button
                              className="staff-assign-btn-simple"
                              disabled={
                                !selectedTeamDeptToAssign ||
                                processingId === selectedStaffForManage.id
                              }
                              onClick={() => {
                                if (!selectedTeamDeptToAssign) return;
                                handleRoleChange(
                                  selectedStaffForManage.id,
                                  "assign_team",
                                  selectedTeamDeptToAssign
                                );
                              }}
                            >
                              {processingId === selectedStaffForManage.id
                                ? "Assigning..."
                                : selectedStaffForManage.adminDepartment
                                  ? "Transfer Team"
                                  : "Add to Team"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                ) : !isMemberOfMyDept && effectiveDept && !selectedStaffForManage.isDeptAdmin ? (
                  <>
                    <div className="staff-modal-divider"></div>
                    <div className="staff-modal-block">
                      <div className="staff-modal-block-label">
                        <span>
                          {selectedStaffForManage.adminDepartment
                            ? `Transfer to ${effectiveDept} Team`
                            : `Add to ${effectiveDept} Team`}
                        </span>
                      </div>

                      <button
                        className="staff-assign-btn-simple"
                        style={{ width: "100%", justifyContent: "center" }}
                        disabled={processingId === selectedStaffForManage.id}
                        onClick={() => {
                          handleRoleChange(selectedStaffForManage.id, "promote", effectiveDept);
                        }}
                      >
                        {processingId === selectedStaffForManage.id
                          ? "Updating..."
                          : selectedStaffForManage.adminDepartment
                            ? `Transfer to ${effectiveDept} Team`
                            : `+ Add to ${effectiveDept} Team`}
                      </button>
                    </div>
                  </>
                ) : null}

                {/* SECTION 3: Delegated Feature Permissions (Ceiling rule applied) */}
                {(isMemberOfMyDept || isMasterAdmin || selectedStaffForManage.adminDepartment) && (
                  <>
                    <div className="staff-modal-divider"></div>
                    <div className="staff-modal-block">
                      <div className="staff-modal-block-label">
                        <span>Delegated Department Features</span>
                        {deptPermissionsForStaff.loading && (
                          <span style={{ fontSize: "0.72rem", color: "#94a3b8", textTransform: "none" }}>
                            Checking permissions...
                          </span>
                        )}
                      </div>

                      <div className="staff-delegated-perms-block">
                        <p className="staff-delegated-perms-desc">
                          Grant or revoke department-level tool access to this staff member. You can only delegate features that Super Admin has enabled for this department.
                        </p>

                        {!deptPermissionsForStaff.loading &&
                          !deptPermissionsForStaff.allowStudentRecords &&
                          !deptPermissionsForStaff.allowStaffRecords &&
                          !deptPermissionsForStaff.allowRegisteredStudents &&
                          !deptPermissionsForStaff.allowRegisteredStaff ? (
                          <div style={{ padding: "10px 12px", background: "#f1f5f9", borderRadius: "6px", fontSize: "0.78rem", color: "#64748b" }}>
                            <AlertCircleIcon width="13" height="13" style={{ verticalAlign: "middle", marginRight: "4px" }} />
                            This department has no Super Admin-delegated feature permissions to grant. Once Super Admin enables them for this department, they will appear here.
                          </div>
                        ) : (
                          <div className="staff-perms-grid">
                            {/* 1. Student Records */}
                            <div className={`staff-perm-toggle-row ${!deptPermissionsForStaff.allowStudentRecords ? "disabled-dept" : "enabled"}`}>
                              <div className="staff-perm-info">
                                <span className="staff-perm-title">
                                  Student Master Records
                                  {deptPermissionsForStaff.allowStudentRecords ? (
                                    <span className="staff-perm-badge-dept active">Dept Permitted</span>
                                  ) : (
                                    <span className="staff-perm-badge-dept locked">Dept Disabled</span>
                                  )}
                                </span>
                                <span className="staff-perm-subtitle">Allow browsing and searching student master database</span>
                              </div>
                              <input
                                type="checkbox"
                                className="staff-perm-checkbox"
                                disabled={!deptPermissionsForStaff.allowStudentRecords || savingPermissions}
                                checked={deptPermissionsForStaff.allowStudentRecords && !!staffPermissionsDraft.allowStudentRecords}
                                onChange={(e) =>
                                  setStaffPermissionsDraft((prev) => ({
                                    ...prev,
                                    allowStudentRecords: e.target.checked,
                                  }))
                                }
                              />
                            </div>

                            {/* 2. Staff Records */}
                            <div className={`staff-perm-toggle-row ${!deptPermissionsForStaff.allowStaffRecords ? "disabled-dept" : "enabled"}`}>
                              <div className="staff-perm-info">
                                <span className="staff-perm-title">
                                  Staff Master Records
                                  {deptPermissionsForStaff.allowStaffRecords ? (
                                    <span className="staff-perm-badge-dept active">Dept Permitted</span>
                                  ) : (
                                    <span className="staff-perm-badge-dept locked">Dept Disabled</span>
                                  )}
                                </span>
                                <span className="staff-perm-subtitle">Allow browsing and searching staff master database</span>
                              </div>
                              <input
                                type="checkbox"
                                className="staff-perm-checkbox"
                                disabled={!deptPermissionsForStaff.allowStaffRecords || savingPermissions}
                                checked={deptPermissionsForStaff.allowStaffRecords && !!staffPermissionsDraft.allowStaffRecords}
                                onChange={(e) =>
                                  setStaffPermissionsDraft((prev) => ({
                                    ...prev,
                                    allowStaffRecords: e.target.checked,
                                  }))
                                }
                              />
                            </div>

                            {/* 3. Live Registered Students */}
                            <div className={`staff-perm-toggle-row ${!deptPermissionsForStaff.allowRegisteredStudents ? "disabled-dept" : "enabled"}`}>
                              <div className="staff-perm-info">
                                <span className="staff-perm-title">
                                  Live Registered Students
                                  {deptPermissionsForStaff.allowRegisteredStudents ? (
                                    <span className="staff-perm-badge-dept active">Dept Permitted</span>
                                  ) : (
                                    <span className="staff-perm-badge-dept locked">Dept Disabled</span>
                                  )}
                                </span>
                                <span className="staff-perm-subtitle">Allow viewing students registered on the portal</span>
                              </div>
                              <input
                                type="checkbox"
                                className="staff-perm-checkbox"
                                disabled={!deptPermissionsForStaff.allowRegisteredStudents || savingPermissions}
                                checked={deptPermissionsForStaff.allowRegisteredStudents && !!staffPermissionsDraft.allowRegisteredStudents}
                                onChange={(e) =>
                                  setStaffPermissionsDraft((prev) => ({
                                    ...prev,
                                    allowRegisteredStudents: e.target.checked,
                                  }))
                                }
                              />
                            </div>

                            {/* 4. Live Registered Staff */}
                            <div className={`staff-perm-toggle-row ${!deptPermissionsForStaff.allowRegisteredStaff ? "disabled-dept" : "enabled"}`}>
                              <div className="staff-perm-info">
                                <span className="staff-perm-title">
                                  Live Registered Staff
                                  {deptPermissionsForStaff.allowRegisteredStaff ? (
                                    <span className="staff-perm-badge-dept active">Dept Permitted</span>
                                  ) : (
                                    <span className="staff-perm-badge-dept locked">Dept Disabled</span>
                                  )}
                                </span>
                                <span className="staff-perm-subtitle">Allow viewing staff registered on the portal</span>
                              </div>
                              <input
                                type="checkbox"
                                className="staff-perm-checkbox"
                                disabled={!deptPermissionsForStaff.allowRegisteredStaff || savingPermissions}
                                checked={deptPermissionsForStaff.allowRegisteredStaff && !!staffPermissionsDraft.allowRegisteredStaff}
                                onChange={(e) =>
                                  setStaffPermissionsDraft((prev) => ({
                                    ...prev,
                                    allowRegisteredStaff: e.target.checked,
                                  }))
                                }
                              />
                            </div>
                          </div>
                        )}

                        {(deptPermissionsForStaff.allowStudentRecords ||
                          deptPermissionsForStaff.allowStaffRecords ||
                          deptPermissionsForStaff.allowRegisteredStudents ||
                          deptPermissionsForStaff.allowRegisteredStaff) && (
                            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "6px" }}>
                              <button
                                className="staff-btn-save-perms"
                                disabled={savingPermissions || deptPermissionsForStaff.loading}
                                onClick={handleSavePermissions}
                              >
                                <SaveIcon width="13" height="13" />
                                {savingPermissions ? "Saving..." : "Save Feature Permissions"}
                              </button>
                            </div>
                          )}
                      </div>
                    </div>
                  </>
                )}

                {/* SECTION 4: Danger Zone - Master Admin Transfer / Revoke */}
                {isMasterAdmin && selectedStaffForManage.id !== requesterId && (
                  <>
                    <div className="staff-modal-divider"></div>
                    <div className="staff-modal-danger-simple">
                      <span style={{ fontSize: "0.82rem", color: "#64748b" }}>
                        {selectedStaffForManage.isMasterAdmin
                          ? "Super Administrator Rights Active"
                          : (String(requesterId || "").trim().toUpperCase() === "10001" ? "Super Admin Privileges" : "Master Admin Rights")}
                      </span>
                      {selectedStaffForManage.isMasterAdmin && String(requesterId || "").trim().toUpperCase() === "10001" ? (
                        <button
                          className="staff-btn-transfer-simple"
                          style={{ background: "#ef4444", borderColor: "#dc2626", color: "#ffffff" }}
                          disabled={revokingSuperAdmin}
                          onClick={() =>
                            handleRevokeSuperAdmin(
                              selectedStaffForManage.id,
                              selectedStaffForManage.fullName
                            )
                          }
                        >
                          {revokingSuperAdmin ? "Revoking..." : "Revoke Super Admin"}
                        </button>
                      ) : (
                        <button
                          className="staff-btn-transfer-simple"
                          style={String(requesterId || "").trim().toUpperCase() === "10001" ? { background: "#4f46e5", borderColor: "#4338ca", color: "#ffffff" } : {}}
                          onClick={() =>
                            handleTransferOwnership(
                              selectedStaffForManage.id,
                              selectedStaffForManage.fullName
                            )
                          }
                        >
                          {String(requesterId || "").trim().toUpperCase() === "10001" ? "Make Super Admin" : "Transfer Ownership"}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Modal Footer */}
              <div className="staff-modal-footer">
                <button
                  className="staff-modal-done-btn"
                  onClick={() => setSelectedStaffForManage(null)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================= */}
      {/* ⭐ STUDENT REVIEWS & RATINGS MODAL        */}
      {/* ========================================= */}
      {selectedReviewsStaff && (
        <div
          className="staff-modal-overlay"
          style={{ zIndex: 99999 }}
          onClick={() => setSelectedReviewsStaff(null)}
        >
          <div
            className="staff-modal-card simple"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "520px" }}
          >
            {/* Header */}
            <div className="staff-modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: "700", color: "#0f172a" }}>
                  Staff Ratings & Feedback
                </h3>
                <p style={{ margin: "2px 0 0 0", color: "#64748b", fontSize: "0.85rem" }}>
                  {selectedReviewsStaff.fullName} <span className="staff-id-pill">#{selectedReviewsStaff.id}</span>
                </p>
              </div>
              <button
                className="staff-modal-close-btn"
                onClick={() => setSelectedReviewsStaff(null)}
                title="Close"
              >
                <XIcon width="16" height="16" />
              </button>
            </div>

            {/* Body */}
            <div className="staff-modal-body">
              {/* Score Highlight Box */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "14px 18px",
                  background: "#fffbeb",
                  borderRadius: "10px",
                  border: "1px solid #fde68a"
                }}
              >
                <div>
                  <div style={{ fontSize: "2rem", fontWeight: "800", color: "#92400e", lineHeight: 1 }}>
                    {Number(selectedReviewsStaff.averageRating || 0).toFixed(1)}
                    <span style={{ fontSize: "1rem", fontWeight: "500", color: "#b45309" }}> / 5.0</span>
                  </div>
                  <div style={{ display: "flex", gap: "3px", color: "#f59e0b", marginTop: "4px" }}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <span
                        key={star}
                        style={{
                          color:
                            star <= Math.round(selectedReviewsStaff.averageRating || 0)
                              ? "#f59e0b"
                              : "#cbd5e1"
                        }}
                      >
                        <StarIcon width="15" height="15" />
                      </span>
                    ))}
                  </div>
                </div>

                <div style={{ textAlign: "right" }}>
                  <span
                    style={{
                      display: "inline-block",
                      background: "#ffffff",
                      padding: "3px 10px",
                      borderRadius: "16px",
                      fontWeight: "700",
                      color: "#78350f",
                      fontSize: "0.8rem",
                      border: "1px solid #fde68a"
                    }}
                  >
                    {selectedReviewsStaff.totalRatings} Total{" "}
                    {selectedReviewsStaff.totalRatings === 1 ? "Rating" : "Ratings"}
                  </span>
                  <div style={{ fontSize: "0.74rem", color: "#92400e", marginTop: "4px" }}>
                    {selectedReviewsStaff.adminDepartment || "General Staff"}
                  </div>
                </div>
              </div>

              {/* Reviews List */}
              <div style={{ marginTop: "4px" }}>
                <h4 style={{ margin: "0 0 10px 0", color: "#1e293b", fontSize: "0.88rem", fontWeight: "700" }}>
                  Student Reviews ({selectedReviewsStaff.ratingsList?.length || 0})
                </h4>

                {!selectedReviewsStaff.ratingsList || selectedReviewsStaff.ratingsList.length === 0 ? (
                  <p style={{ color: "#94a3b8", fontSize: "0.85rem", textAlign: "center", padding: "20px 0", background: "#f8fafc", borderRadius: "6px", border: "1px dashed #e2e8f0" }}>
                    No written feedback recorded yet.
                  </p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "300px", overflowY: "auto" }}>
                    {selectedReviewsStaff.ratingsList.map((rev, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: "10px 12px",
                          background: "#f8fafc",
                          borderRadius: "8px",
                          border: "1px solid #e2e8f0"
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "2px", color: "#f59e0b" }}>
                            {[1, 2, 3, 4, 5].map((star) => (
                              <span
                                key={star}
                                style={{
                                  color: star <= (rev.stars || 0) ? "#f59e0b" : "#cbd5e1"
                                }}
                              >
                                <StarIcon width="12" height="12" />
                              </span>
                            ))}
                            <span style={{ fontWeight: "700", color: "#334155", fontSize: "0.78rem", marginLeft: "4px" }}>
                              {rev.stars}.0
                            </span>
                          </div>

                          <span style={{ fontSize: "0.72rem", color: "#94a3b8" }}>
                            {rev.ratedAt
                              ? new Date(rev.ratedAt).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                                year: "numeric"
                              })
                              : "Recently"}
                          </span>
                        </div>

                        {rev.feedback ? (
                          <p style={{ margin: "2px 0 0 0", color: "#1e293b", fontSize: "0.82rem", fontStyle: "italic" }}>
                            "{rev.feedback}"
                          </p>
                        ) : (
                          <p style={{ margin: "2px 0 0 0", color: "#94a3b8", fontSize: "0.76rem" }}>
                            (No written comment provided)
                          </p>
                        )}

                        {rev.category && (
                          <div style={{ marginTop: "4px", fontSize: "0.7rem", color: "#64748b" }}>
                            Category: <span style={{ fontWeight: "600" }}>{rev.category}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="staff-modal-footer">
              <button
                className="staff-modal-done-btn"
                onClick={() => setSelectedReviewsStaff(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* 👑 CREATE DEDICATED SUPER ADMIN MODAL      */}
      {/* ========================================= */}
      {showCreateSuperAdminModal && (
        <div
          className="staff-modal-overlay"
          onClick={() => !creatingAdmin && setShowCreateSuperAdminModal(false)}
        >
          <div
            className="staff-modal-card simple"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "460px", padding: "24px", borderRadius: "16px" }}
          >
            {/* Modal Header */}
            <div style={{ display: "flex", alignItems: "flex-start", gap: "14px", marginBottom: "16px" }}>
              <div style={{
                width: "42px",
                height: "42px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#ffffff",
                flexShrink: 0,
                boxShadow: "0 4px 12px rgba(79, 70, 229, 0.3)"
              }}>
                <ShieldIcon width="22" height="22" />
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: "1.18rem", fontWeight: "700", color: "#0f172a" }}>
                  Create Dedicated Super Admin
                </h3>
                <p style={{ margin: "4px 0 0 0", color: "#64748b", fontSize: "0.82rem", lineHeight: "1.4" }}>
                  Directly provision Super Administrator login credentials with custom ID & password.
                </p>
              </div>
            </div>

            {/* Error / Info Notice */}
            {createAdminMsg && (
              <div
                className={`reg-users-alert ${createAdminMsgType === "error" ? "error" : "success"}`}
                style={{ marginBottom: "16px", padding: "8px 12px", fontSize: "0.84rem" }}
              >
                {createAdminMsgType === "error" ? (
                  <AlertCircleIcon width="15" height="15" />
                ) : (
                  <CheckCircleIcon width="15" height="15" />
                )}
                <span>{createAdminMsg}</span>
              </div>
            )}

            <form onSubmit={handleCreateSuperAdmin} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Admin ID */}
              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
                  Admin ID <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 10002"
                  value={createAdminForm.id}
                  onChange={(e) => setCreateAdminForm({ ...createAdminForm, id: e.target.value.toUpperCase() })}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.9rem",
                    fontWeight: "600",
                    letterSpacing: "0.02em",
                    boxSizing: "border-box"
                  }}
                />
                <span style={{ fontSize: "0.74rem", color: "#64748b", marginTop: "3px", display: "block" }}>
                  Enter a 5-digit ID (8-digit IDs are reserved for students).
                </span>
              </div>

              {/* Temporary Password */}
              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
                  Temporary Password <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showAdminPass ? "text" : "password"}
                    required
                    placeholder="Min. 6 characters"
                    value={createAdminForm.password}
                    onChange={(e) => setCreateAdminForm({ ...createAdminForm, password: e.target.value })}
                    style={{
                      width: "100%",
                      padding: "9px 38px 9px 12px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                      fontSize: "0.9rem",
                      boxSizing: "border-box"
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPass(!showAdminPass)}
                    style={{
                      position: "absolute",
                      right: "10px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: 0,
                      color: "#64748b"
                    }}
                  >
                    {showAdminPass ? <EyeOffIcon width="16" height="16" /> : <EyeIcon width="16" height="16" />}
                  </button>
                </div>
                <span style={{ fontSize: "0.74rem", color: "#64748b", marginTop: "3px", display: "block" }}>
                  The admin can update their password and profile after logging in.
                </span>
              </div>

              {/* Full Name (Optional) */}
              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
                  Full Name <span style={{ color: "#64748b", fontWeight: "normal" }}>(Optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. IT Super Administrator"
                  value={createAdminForm.fullName}
                  onChange={(e) => setCreateAdminForm({ ...createAdminForm, fullName: e.target.value })}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.9rem",
                    boxSizing: "border-box"
                  }}
                />
              </div>

              {/* Email (Optional) */}
              <div>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
                  Official Email <span style={{ color: "#64748b", fontWeight: "normal" }}>(Optional)</span>
                </label>
                <input
                  type="email"
                  placeholder="e.g. admin@ctuniversity.in"
                  value={createAdminForm.email}
                  onChange={(e) => setCreateAdminForm({ ...createAdminForm, email: e.target.value })}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    fontSize: "0.9rem",
                    boxSizing: "border-box"
                  }}
                />
              </div>

              {/* Action Buttons */}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "10px" }}>
                <button
                  type="button"
                  className="staff-modal-done-btn"
                  style={{ background: "#f1f5f9", color: "#475569", border: "1px solid #cbd5e1" }}
                  onClick={() => setShowCreateSuperAdminModal(false)}
                  disabled={creatingAdmin}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="staff-btn-create-superadmin"
                  style={{ padding: "9px 18px", borderRadius: "8px" }}
                  disabled={creatingAdmin}
                >
                  <ShieldIcon width="14" height="14" />
                  <span>{creatingAdmin ? "Creating..." : "Create Super Admin"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default StaffRoleManager;