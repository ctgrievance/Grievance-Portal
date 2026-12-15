import React, { useState, useEffect } from "react";
import TransferDepartmentModal from "./TransferDepartmentModal";
import {
  ZapIcon, RerouteIcon, ClipboardIcon,
  XIcon,
  TrashIcon,
  ClockIcon,
  UserIcon,
  MailIcon,
  PhoneIcon,
  GraduationCapIcon,
  BookIcon,
  ShieldIcon,
  PaperclipIcon,
  CheckCircleIcon,
  AlertCircleIcon,
  FileIcon,
  ChevronDownIcon,
  ArrowRightLeftIcon,
  MessageCircleIcon
} from "./Icons";
import { UserRoleBadge, getSubmitterRole } from "../utils/userRoleHelper";
import { getStoredDeptAdminAccessMode } from "../utils/departmentAdminAccess";

// Helper: Format date with time
const formatDateTime = (dateString) => {
  if (!dateString) return "N/A";
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return "N/A";
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "N/A";
  }
};

// Helper: Format date only (no time)
const formatDateOnly = (dateString) => {
  if (!dateString) return "N/A";
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return "N/A";
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "N/A";
  }
};

// Helper: Format duration in human-readable words
const formatDuration = (ms) => {
  if (!ms || ms <= 0) return "< 1 min";
  const totalMins = Math.floor(ms / (1000 * 60));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  const parts = [];
  if (days > 0) parts.push(`${days} day${days > 1 ? "s" : ""}`);
  if (hours > 0) parts.push(`${hours} hr${hours > 1 ? "s" : ""}`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins} min${mins !== 1 ? "s" : ""}`);

  return parts.join(" ");
};

// Helper: Get Deadline Status
const getDeadlineStatus = (deadlineDateStr, status) => {
  if (!deadlineDateStr) return { label: "No Deadline Set", color: "#64748b", isOverdue: false };
  if (status === "Resolved" || status === "Rejected") {
    return { label: formatDateOnly(deadlineDateStr), color: "#64748b", isOverdue: false };
  }
  const now = new Date();
  const deadline = new Date(deadlineDateStr);
  const diffMs = deadline - now;
  const hoursLeft = diffMs / (1000 * 60 * 60);

  if (hoursLeft < 0) {
    const overdueDays = Math.max(1, Math.ceil(Math.abs(hoursLeft) / 24));
    return {
      label: `${formatDateOnly(deadlineDateStr)} (Overdue by ${overdueDays}d)`,
      color: "#dc2626",
      isOverdue: true,
      badge: "OVERDUE",
    };
  }
  if (hoursLeft < 24) {
    return {
      label: `${formatDateOnly(deadlineDateStr)} (Due Today)`,
      color: "#d97706",
      isOverdue: false,
      badge: "DUE SOON",
    };
  }
  return {
    label: `${formatDateOnly(deadlineDateStr)} (On Track)`,
    color: "#16a34a",
    isOverdue: false,
  };
};

// Component: GrievanceDetailsModal
const GrievanceDetailsModal = ({
  grievance,
  staffMap = {},
  onClose,
  onDelete,
  onResolveExtension,
  onRequestExtension,
  onTransferred,
  onReject,
  canTransfer = true,
  onAssign,
  onOpenChat,
  unreadChat = false,
  canResolveGrievances,
}) => {
  const [copied, setCopied] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);

  const hasJourney = Boolean(
    grievance?.isRerouted ||
    (grievance?.transferHistory && grievance.transferHistory.length > 0)
  );

  const storedUser = (() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
      return {};
    }
  })();

  const currentUserId = (
    localStorage.getItem("grievance_id") ||
    storedUser.id ||
    ""
  ).toString().trim().toUpperCase();

  const userRole = (
    localStorage.getItem("grievance_role") ||
    storedUser.role ||
    ""
  ).toLowerCase();

  const isMasterAdmin =
    localStorage.getItem("is_master_admin") === "true" ||
    storedUser.isMasterAdmin === true ||
    currentUserId === "10001";

  const userDept = (
    localStorage.getItem("admin_department") ||
    localStorage.getItem("staff_department") ||
    storedUser.adminDepartment ||
    storedUser.staffDepartment ||
    storedUser.department ||
    storedUser.school ||
    ""
  ).toString().trim().toLowerCase();

  const userDepts = (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("admin_departments") || "[]");
      const list = Array.isArray(parsed) ? parsed.map((d) => (d || "").toString().trim().toLowerCase()) : [];
      if (storedUser.adminDepartment) list.push(storedUser.adminDepartment.toString().trim().toLowerCase());
      if (storedUser.staffDepartment) list.push(storedUser.staffDepartment.toString().trim().toLowerCase());
      if (storedUser.department) list.push(storedUser.department.toString().trim().toLowerCase());
      if (storedUser.school) list.push(storedUser.school.toString().trim().toLowerCase());
      if (Array.isArray(storedUser.adminDepartments)) {
        storedUser.adminDepartments.forEach((d) => d && list.push(d.toString().trim().toLowerCase()));
      }
      if (Array.isArray(storedUser.departments)) {
        storedUser.departments.forEach((d) => d && list.push(d.toString().trim().toLowerCase()));
      }
      if (Array.isArray(storedUser.staffDepartments)) {
        storedUser.staffDepartments.forEach((d) => d && list.push(d.toString().trim().toLowerCase()));
      }
      return Array.from(new Set(list.filter(Boolean)));
    } catch {
      return [];
    }
  })();

  const isDeptAdminFlag =
    localStorage.getItem("is_dept_admin") === "true" ||
    storedUser.isDeptAdmin === true ||
    userRole === "admin";

  const normDept = (d) =>
    (d || "").toString().trim().toLowerCase().replace(/\s*(?:&|and)\s*/g, " and ").replace(/\s+/g, " ");

  const grievanceDept = normDept(
    grievance?.currentCustodian?.department ||
    grievance?.category ||
    ""
  );

  const isSameDept = Boolean(
    grievanceDept &&
    (
      (userDept && (normDept(userDept) === grievanceDept || grievanceDept.includes(normDept(userDept)) || normDept(userDept).includes(grievanceDept))) ||
      (userDepts.length > 0 && userDepts.some((d) => {
        const nd = normDept(d);
        return nd === grievanceDept || grievanceDept.includes(nd) || nd.includes(grievanceDept);
      }))
    )
  );

  const isDeptAdmin = isDeptAdminFlag && (isSameDept || !grievanceDept);

  // Submitter identification: Current user submitted this grievance
  const submitterId = (
    grievance?.userId ||
    grievance?.regid ||
    ""
  ).toString().trim().toUpperCase();

  const userEmail = (
    localStorage.getItem("grievance_email") ||
    storedUser.email ||
    ""
  ).toString().trim().toLowerCase();

  const grievanceEmail = (grievance?.email || "").toString().trim().toLowerCase();

  const isSubmitter = Boolean(
    (currentUserId && submitterId && currentUserId === submitterId) ||
    (userEmail && grievanceEmail && userEmail === grievanceEmail)
  );

  // Extract assigned staff ID safely whether string or object
  const assignedStaffId = (
    typeof grievance?.assignedTo === "object" && grievance?.assignedTo !== null
      ? (grievance.assignedTo.id || grievance.assignedTo._id || grievance.assignedTo.staffId || "")
      : (grievance?.assignedTo || "")
  ).toString().trim().toUpperCase();

  const custodianStaffId = (
    grievance?.currentCustodian?.staffId || ""
  ).toString().trim().toUpperCase();

  // Current assignee check (matches faculty/staff ID assigned to work on the grievance)
  const isCurrentAssignee = Boolean(
    currentUserId &&
    (
      (assignedStaffId && assignedStaffId === currentUserId) ||
      (custodianStaffId && custodianStaffId === currentUserId)
    )
  );

  // Whether a faculty member is already assigned to this grievance
  const isFacultyAssigned = Boolean(
    assignedStaffId ||
    grievance?.assignedTo ||
    grievance?.status === "Assigned"
  );

  // Faculty or staff member of the department holding the grievance
  const isDepartmentStaff = Boolean(
    (userRole === "staff" || userRole === "admin" || isDeptAdminFlag) &&
    isSameDept
  );

  // Per-(admin, department) grievance access level ("resolve" vs "view_only")
  const storedDeptCanResolve =
    getStoredDeptAdminAccessMode(
      grievance?.currentCustodian?.department || grievance?.category || userDept
    ) !== "view_only";
  const hasResolveRights =
    isMasterAdmin ||
    !isDeptAdminFlag ||
    (canResolveGrievances !== undefined ? Boolean(canResolveGrievances) : storedDeptCanResolve);

  // Rule 1: A faculty member who already forwarded this grievance can ONLY view the journey
  const hasAlreadyForwarded = Boolean(
    currentUserId &&
    grievance?.transferHistory?.some(
      (t) => t.transferredBy && t.transferredBy.toString().trim().toUpperCase() === currentUserId
    )
  );

  const isStaffOrAdmin = userRole === "staff" || userRole === "admin" || isDeptAdminFlag;

  if (!grievance) return null;

  const apiUrl = process.env.REACT_APP_API_URL || "http://localhost:5000";

  // Calculate resolution time or open duration
  const isResolved = grievance.status === "Resolved";
  const isRejected = grievance.status === "Rejected";
  const createdAt = grievance.createdAt ? new Date(grievance.createdAt) : null;
  const resolvedAt = grievance.resolutionProposedAt
    ? new Date(grievance.resolutionProposedAt)
    : isResolved && grievance.updatedAt
      ? new Date(grievance.updatedAt)
      : null;

  let timeTakenText = null;
  let openDurationText = null;

  if (isResolved && createdAt && resolvedAt) {
    const diff = resolvedAt.getTime() - createdAt.getTime();
    timeTakenText = formatDuration(diff);
  } else if (!isResolved && !isRejected && createdAt) {
    const diff = Date.now() - createdAt.getTime();
    openDurationText = formatDuration(diff);
  }

  // Deadline calculation
  const deadlineInfo = getDeadlineStatus(
    grievance.deadlineDate || grievance.deadline,
    grievance.status
  );

  // 🔒 STRICT CUSTODY & ASSIGNMENT RULES:
  // - Unassigned: Only the holding department admin/staff can forward it.
  // - Assigned: ONLY the currently assigned faculty member (isCurrentAssignee) has the right to forward it. Dept admin cannot forward an assigned grievance.
  // - Submitter: Can NEVER forward their own submitted grievance.
  const allowTransfer =
    canTransfer &&
    hasResolveRights &&
    !isSubmitter &&
    !isMasterAdmin &&
    !hasAlreadyForwarded &&
    isStaffOrAdmin &&
    (
      (!isFacultyAssigned && isSameDept && (isDeptAdmin || isDepartmentStaff)) ||
      isCurrentAssignee
    );

  const canAssignFaculty = Boolean(
    hasResolveRights &&
    !isSubmitter &&
    !isResolved &&
    !isRejected &&
    !isFacultyAssigned &&
    onAssign &&
    isSameDept &&
    (isDeptAdmin || isDeptAdminFlag)
  );

  // Copy ID handler
  const handleCopyId = () => {
    navigator.clipboard?.writeText(grievance._id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Staff mapping helper (exact match -> case-insensitive lookup -> backend-provided fallback name)
  const getStaffDisplayName = (sId, fallbackName = null) => {
    if (!sId) return null;
    const rawId = String(sId).trim();
    const directName =
      staffMap[rawId] ||
      Object.entries(staffMap).find(
        ([k]) => k.trim().toUpperCase() === rawId.toUpperCase()
      )?.[1] ||
      fallbackName;
    return directName ? `${directName} (${rawId})` : rawId;
  };

  // Format Assigned By field cleanly, replacing any internal sentinel tags
  const getAssignedByDisplay = (assignedByValue, assignedByName = null) => {
    if (!assignedByValue) return null;
    const upper = String(assignedByValue).trim().toUpperCase();
    if (upper === "SYSTEM_AUTO") {
      return assignedByName || "Department Admin (Auto-Assigned)";
    }
    if (upper === "STAFF_ACCEPT") {
      return "Self-Accepted (Staff Pool)";
    }
    if (upper === "SYSTEM_REROUTED") {
      return assignedByName || "Department Admin (Auto-Rerouted)";
    }
    return getStaffDisplayName(assignedByValue, assignedByName);
  };

  // Issue Type display
  const issueTypeName =
    grievance?.issueTypeId?.issueName ||
    (typeof grievance?.issueTypeId === "string" ? grievance.issueTypeId : null);
  const issueTypeDesc = grievance?.issueTypeId?.description || null;

  // Submitter / Student Profile Card
  const studentInfoCard = (
    <div
      className="g-details-card"
      style={{
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: "12px",
        boxShadow: "0 1px 3px rgba(0,0,0,0.02)",
        boxSizing: "border-box",
        flexShrink: 0,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          marginBottom: "14px",
          borderBottom: "1px solid #f1f5f9",
          paddingBottom: "8px",
        }}
      >
        <UserIcon width="18" height="18" style={{ color: "#3b82f6" }} />
        <h4 style={{ margin: 0, fontSize: "0.95rem", color: "#1e293b", fontWeight: "700" }}>
          Student / Submitter Information
        </h4>
      </div>

      <div
        className="g-details-grid"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          fontSize: "0.88rem",
        }}
      >
        <div>
          <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem" }}>Submitter Name</span>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "3px", flexWrap: "wrap" }}>
            <strong style={{ color: "#0f172a", fontSize: "0.95rem" }}>
              {grievance.name || "N/A"}
            </strong>
            <UserRoleBadge grievance={grievance} />
          </div>
        </div>

        <div>
          <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem" }}>User ID</span>
          <span style={{ color: "#0f172a", fontWeight: "600", fontFamily: "monospace", fontSize: "0.9rem" }}>
            {grievance.userId || "N/A"}
          </span>
        </div>

        <div>
          <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem" }}>Registration ID</span>
          <span style={{ color: "#0f172a", fontWeight: "600" }}>
            {grievance.regid || "—"}
          </span>
        </div>

        <div>
          <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem" }}>Academic Program / Course</span>
          <span
            style={{
              color: "#1e40af",
              fontWeight: "600",
              background: "#eff6ff",
              padding: "2px 8px",
              borderRadius: "6px",
              display: "inline-block",
              fontSize: "0.82rem",
            }}
          >
            <GraduationCapIcon width="13" height="13" style={{ verticalAlign: "-2px", marginRight: "4px" }} />
            {grievance.studentProgram || "Not Specified"}
          </span>
        </div>

        <div>
          <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem" }}>Email Address</span>
          {grievance.email ? (
            <a
              href={`mailto:${grievance.email}`}
              style={{ color: "#2563eb", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <MailIcon width="13" height="13" />
              {grievance.email}
            </a>
          ) : (
            <span style={{ color: "#94a3b8" }}>—</span>
          )}
        </div>

        <div>
          <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem" }}>Phone Number</span>
          {grievance.phone ? (
            <a
              href={`tel:${grievance.phone}`}
              style={{ color: "#0f172a", fontWeight: "600", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <PhoneIcon width="13" height="13" style={{ color: "#16a34a" }} />
              {grievance.phone}
            </a>
          ) : (
            <span style={{ color: "#94a3b8" }}>—</span>
          )}
        </div>
      </div>
    </div>
  );

  // Category & Classification + Assignment & Tracking Grid
  const categoryAndAssignmentGrid = (
    <div
      className="g-details-grid"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
        boxSizing: "border-box",
        flexShrink: 0,
      }}
    >
      {/* Card A: Category & Routing */}
      <div
        className="g-details-card"
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "12px",
            borderBottom: "1px solid #f1f5f9",
            paddingBottom: "8px",
          }}
        >
          <BookIcon width="17" height="17" style={{ color: "#8b5cf6" }} />
          <h4 style={{ margin: 0, fontSize: "0.92rem", color: "#1e293b", fontWeight: "700" }}>
            Category & Classification
          </h4>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.85rem" }}>
          <div>
            <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Department / Category</span>
            <strong style={{ color: "#0f172a", fontSize: "0.92rem" }}>
              {grievance.category || grievance.school || "N/A"}
            </strong>
          </div>

          {issueTypeName && (
            <div>
              <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Specific Issue Topic</span>
              <span style={{ color: "#4338ca", fontWeight: "600" }}>{issueTypeName}</span>
              {issueTypeDesc && (
                <span style={{ display: "block", fontSize: "0.78rem", color: "#64748b" }}>{issueTypeDesc}</span>
              )}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Routing Mode</span>
              <span style={{ textTransform: "capitalize", color: "#334155", fontWeight: "600" }}>
                {(grievance.assignmentMode || "Manual").replace("_", " ")}
              </span>
            </div>
            <div>
              <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Creation Date</span>
              <span style={{ color: "#334155", fontWeight: "600" }}>
                {formatDateTime(grievance.createdAt)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Card B: Staff Assignment Details */}
      <div
        className="g-details-card"
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "12px",
            borderBottom: "1px solid #f1f5f9",
            paddingBottom: "8px",
          }}
        >
          <ShieldIcon width="17" height="17" style={{ color: "#f59e0b" }} />
          <h4 style={{ margin: 0, fontSize: "0.92rem", color: "#1e293b", fontWeight: "700" }}>
            Assignment & Tracking
          </h4>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.85rem" }}>
          <div>
            <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Assigned Staff Member</span>
            {grievance.assignedTo ? (
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <strong style={{ color: "#0f172a" }}>
                  {getStaffDisplayName(grievance.assignedTo)}
                </strong>
                {grievance.assignedRole && (
                  <span style={{ fontSize: "0.7rem", padding: "1px 6px", background: "#f1f5f9", borderRadius: "4px", color: "#475569" }}>
                    {grievance.assignedRole}
                  </span>
                )}
              </div>
            ) : (
              <span style={{ color: "#94a3b8", fontStyle: "italic" }}>Not Assigned Yet</span>
            )}
          </div>

          {grievance.assignedBy && (
            <div>
              <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Assigned By (Admin)</span>
              <span style={{ color: "#334155", fontWeight: "600" }}>
                {getAssignedByDisplay(grievance.assignedBy, grievance.assignedByName)}
              </span>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
            <div>
              <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Assigned Deadline</span>
              <span style={{ fontWeight: "700", color: deadlineInfo.color }}>
                {formatDateOnly(grievance.deadlineDate || grievance.deadline)}
              </span>
            </div>
            <div>
              <span style={{ color: "#64748b", fontSize: "0.78rem", display: "block" }}>Last Updated</span>
              <span style={{ color: "#334155", fontWeight: "500" }}>
                {formatDateOnly(grievance.updatedAt)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  // Transfer History Timeline (Sleek Linear/GitHub style)
  const transferHistoryList = grievance?.transferHistory || [];
  const transferCount = transferHistoryList.length;

  const journeyStepperSection = hasJourney ? (
    <div
      className="g-details-card"
      style={{
        background: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: "12px",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        gap: "14px",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid #f1f5f9",
          paddingBottom: "10px",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <ArrowRightLeftIcon width="16" height="16" style={{ color: "#2563eb" }} />
          <h4 style={{ margin: 0, fontSize: "0.92rem", color: "#1e293b", fontWeight: "700" }}>
            Transfer History
          </h4>
        </div>
        <span
          style={{
            fontSize: "0.75rem",
            background: "#f1f5f9",
            color: "#475569",
            border: "1px solid #e2e8f0",
            padding: "2px 8px",
            borderRadius: "12px",
            fontWeight: "600",
          }}
        >
          {transferCount} {transferCount === 1 ? "Transfer" : "Transfers"}
        </span>
      </div>

      {/* Concurrent Multi-Dept info (only if multi-forwarded) */}
      {(grievance.isMultiForwarded || (grievance.forwardedDepartments && grievance.forwardedDepartments.length > 1)) && (
        <div
          style={{
            background: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "10px 12px",
            fontSize: "0.82rem",
            color: "#475569",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
            <span style={{ fontWeight: "600", color: "#1e293b" }}>Multi-Department Forwarded Ticket</span>
            <span style={{ fontSize: "0.72rem", background: "#e2e8f0", color: "#334155", padding: "1px 6px", borderRadius: "4px", fontWeight: "600" }}>
              {grievance.forwardedDepartments?.length || (grievance.linkedGrievances?.length ? grievance.linkedGrievances.length + 1 : 2)} Departments
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            <span style={{ background: "#ffffff", border: "1px solid #cbd5e1", padding: "2px 8px", borderRadius: "6px", fontWeight: "600", color: "#1e293b" }}>
              {grievance.category} (Current)
            </span>
            {grievance.linkedGrievances && grievance.linkedGrievances.map((linked, lIdx) => (
              <span key={lIdx} style={{ background: "#ffffff", border: "1px solid #e2e8f0", padding: "2px 8px", borderRadius: "6px", color: "#64748b" }}>
                {linked.category || "Department"} ({linked.status || "Pending"})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Timeline entries */}
      {transferCount > 0 ? (
        <div
          style={{
            position: "relative",
            paddingLeft: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          }}
        >
          {/* Continuous vertical track line */}
          <div
            style={{
              position: "absolute",
              top: "10px",
              bottom: "10px",
              left: "5px",
              width: "2px",
              background: "#e2e8f0",
            }}
          />

          {/* Step 0: Origination */}
          <div style={{ position: "relative" }}>
            <div
              style={{
                position: "absolute",
                left: "-24px",
                top: "4px",
                width: "12px",
                height: "12px",
                borderRadius: "50%",
                background: "#ffffff",
                border: "2px solid #94a3b8",
                boxSizing: "border-box",
              }}
            />

            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                <span style={{ fontSize: "0.85rem", color: "#334155" }}>
                  Originated in <strong style={{ color: "#0f172a" }}>{grievance.originatingDepartment || grievance.category}</strong>
                </span>
                <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                  {formatDateTime(grievance.createdAt)}
                </span>
              </div>
              <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                Submitted by <span style={{ fontWeight: "600", color: "#334155" }}>{grievance.name}</span>
              </div>
            </div>
          </div>

          {/* Steps 1..N */}
          {transferHistoryList.map((item, idx) => {
            const isLatest = idx === transferCount - 1;
            const isInternal = item.fromDepartment === item.toDepartment;

            return (
              <div key={idx} style={{ position: "relative" }}>
                <div
                  style={{
                    position: "absolute",
                    left: "-24px",
                    top: "4px",
                    width: "12px",
                    height: "12px",
                    borderRadius: "50%",
                    background: isLatest ? "#2563eb" : "#ffffff",
                    border: `2px solid ${isLatest ? "#2563eb" : "#94a3b8"}`,
                    boxSizing: "border-box",
                  }}
                />

                <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", fontSize: "0.85rem" }}>
                      {isInternal ? (
                        <span style={{ color: "#334155" }}>
                          Internal reassignment in <strong style={{ color: "#0f172a" }}>{item.toDepartment}</strong>
                        </span>
                      ) : (
                        <>
                          <span style={{ fontWeight: "600", color: "#334155" }}>{item.fromDepartment}</span>
                          <span style={{ color: "#94a3b8" }}>→</span>
                          <strong style={{ color: "#0f172a" }}>{item.toDepartment}</strong>
                        </>
                      )}
                    </div>
                    <span style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                      {formatDateTime(item.transferredAt)}
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", fontSize: "0.78rem", color: "#64748b" }}>
                    <span>
                      {isInternal ? "Reassigned by" : "Forwarded by"}{" "}
                      <strong style={{ color: "#334155", fontWeight: "600" }}>{item.transferredByName || "Staff Member"}</strong>
                      {item.transferredByRole && (
                        <span style={{ color: "#94a3b8", marginLeft: "4px" }}>({item.transferredByRole})</span>
                      )}
                    </span>

                    {(item.assignedToNameInNewDept || item.assignedToInNewDept) && (
                      <>
                        <span style={{ color: "#cbd5e1" }}>•</span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", color: "#15803d" }}>
                          <UserIcon width="12" height="12" />
                          Assigned to: <strong style={{ fontWeight: "600" }}>{item.assignedToNameInNewDept || item.assignedToInNewDept}</strong>
                        </span>
                      </>
                    )}
                  </div>

                  {item.reason && (
                    <div
                      style={{
                        background: "#f8fafc",
                        borderLeft: "2px solid #cbd5e1",
                        padding: "4px 10px",
                        borderRadius: "0 4px 4px 0",
                        fontSize: "0.82rem",
                        color: "#475569",
                        fontStyle: "italic",
                        marginTop: "2px",
                        wordBreak: "break-word",
                      }}
                    >
                      “{item.reason}”
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ fontSize: "0.85rem", color: "#64748b", fontStyle: "italic" }}>
          This grievance was re-routed from another department.
        </div>
      )}
    </div>
  ) : null;

  return (
    <div
      className="g-details-modal-overlay"
      onClick={onClose}
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: "100%",
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(4px)",
        WebkitBackdropFilter: "blur(4px)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        zIndex: 1100,
        boxSizing: "border-box",
      }}
    >
      <div
        className="g-details-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#ffffff",
          borderRadius: "16px",
          width: "100%",
          maxWidth: "760px",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
          animation: "modalFadeIn 0.25s ease-out",
          boxSizing: "border-box",
        }}
      >
        {/* ================= HEADER ================= */}
        <div
          className="g-details-modal-header"
          style={{
            borderBottom: "1px solid #f1f5f9",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            background: "#ffffff",
            boxSizing: "border-box",
          }}
        >
          <div className="g-details-header-left" style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: "700", color: "#0f172a" }}>
              Grievance Details
            </h2>

            {/* Grievance ID with 1-click copy */}
            <button
              onClick={handleCopyId}
              title="Click to copy ID"
              style={{
                background: "#f1f5f9",
                border: "1px solid #e2e8f0",
                borderRadius: "6px",
                padding: "3px 8px",
                fontSize: "0.75rem",
                fontFamily: "monospace",
                color: "#475569",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                transition: "all 0.2s",
              }}
            >
              #{grievance._id}
              <span style={{ fontSize: "0.7rem", color: copied ? "#16a34a" : "#94a3b8" }}>
                {copied ? "Copied" : <ClipboardIcon width="14" height="14" />}
              </span>
            </button>

            {/* Status Pill */}
            <span
              className={`status-badge status-${(grievance.status || "").toLowerCase().replace(" ", "")}`}
              style={{ fontSize: "0.8rem", padding: "4px 10px", fontWeight: "700" }}
            >
              {grievance.status}
            </span>
          </div>

          <button
            onClick={onClose}
            aria-label="Close modal"
            style={{
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: "50%",
              width: "36px",
              height: "36px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              color: "#64748b",
              transition: "all 0.2s",
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = "#fee2e2";
              e.currentTarget.style.color = "#dc2626";
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = "#f8fafc";
              e.currentTarget.style.color = "#64748b";
            }}
          >
            <XIcon width="18" height="18" />
          </button>
        </div>

        {/* ================= SCROLLABLE BODY ================= */}
        <div
          className="g-details-modal-body"
          style={{
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            boxSizing: "border-box",
          }}
        >
          {/* ⚡ HERO RESOLUTION & TIME METRICS BANNER */}
          {isResolved ? (
            <div
              className="g-details-hero-metric"
              style={{
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: "10px",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 16px",
                boxSizing: "border-box",
                gap: "12px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    background: "#dcfce7",
                    color: "#16a34a",
                    borderRadius: "50%",
                    width: "32px",
                    height: "32px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <CheckCircleIcon width="18" height="18" />
                </div>
                <div>
                  <div style={{ fontSize: "0.72rem", fontWeight: "700", textTransform: "uppercase", color: "#16a34a", letterSpacing: "0.5px" }}>
                    Resolution Time
                  </div>
                  <div style={{ fontSize: "1.05rem", fontWeight: "700", color: "#14532d" }}>
                    Solved in {timeTakenText || "Quick Turnaround"}
                  </div>
                  {grievance.autoClosed && (
                    <div style={{ fontSize: "0.72rem", color: "#166534", marginTop: "1px" }}>
                      ✓ Auto-closed upon completion of student verification window
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", gap: "16px", fontSize: "0.78rem", color: "#475569" }}>
                <div>
                  <span style={{ color: "#64748b" }}>Submitted: </span>
                  <strong style={{ color: "#1e293b" }}>{formatDateTime(grievance.createdAt)}</strong>
                </div>
                <div>
                  <span style={{ color: "#64748b" }}>Resolved: </span>
                  <strong style={{ color: "#1e293b" }}>{formatDateTime(resolvedAt || grievance.updatedAt)}</strong>
                </div>
              </div>
            </div>
          ) : !isRejected ? (
            <div
              className="g-details-hero-metric"
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "10px",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 16px",
                boxSizing: "border-box",
                gap: "12px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    background: "#e0f2fe",
                    color: "#0284c7",
                    borderRadius: "50%",
                    width: "32px",
                    height: "32px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <ClockIcon width="16" height="16" />
                </div>
                <div>
                  <div style={{ fontSize: "0.72rem", fontWeight: "700", textTransform: "uppercase", color: "#0369a1", letterSpacing: "0.5px" }}>
                    Active Grievance Age
                  </div>
                  <div style={{ fontSize: "1.05rem", fontWeight: "700", color: "#0f172a" }}>
                    Open for {openDurationText || "Just submitted"}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "0.72rem", color: "#64748b", fontWeight: "600" }}>
                    Target Deadline:
                  </div>
                  <div style={{ fontSize: "0.85rem", fontWeight: "700", color: deadlineInfo.color }}>
                    {deadlineInfo.label}
                  </div>
                </div>
                {deadlineInfo.badge && (
                  <span
                    style={{
                      fontSize: "0.7rem",
                      padding: "2px 8px",
                      borderRadius: "4px",
                      fontWeight: "700",
                      background: deadlineInfo.isOverdue ? "#fef2f2" : "#fffbeb",
                      color: deadlineInfo.color,
                      border: `1px solid ${deadlineInfo.color}40`,
                    }}
                  >
                    {deadlineInfo.badge}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div
              className="g-details-card"
              style={{
                background: "#fef2f2",
                border: "1.5px solid #fecaca",
                borderRadius: "12px",
                color: "#991b1b",
                display: "flex",
                alignItems: "flex-start",
                gap: "12px",
                boxSizing: "border-box",
              }}
            >
              <AlertCircleIcon width="22" height="22" style={{ color: "#ef4444", flexShrink: 0, marginTop: "2px" }} />
              <div style={{ flex: 1 }}>
                <span style={{ fontWeight: "700", fontSize: "0.95rem", display: "block", color: "#b91c1c" }}>
                  This grievance was rejected.
                </span>
                {(grievance.rejectionReason || grievance.resolutionRemarks) && (
                  <div style={{ marginTop: "6px", fontSize: "0.88rem", lineHeight: "1.5", color: "#7f1d1d" }}>
                    <strong>Reason:</strong> {grievance.rejectionReason || grievance.resolutionRemarks}
                  </div>
                )}
                {grievance.rejectedBy && (
                  <div style={{ marginTop: "6px", fontSize: "0.78rem", color: "#991b1b" }}>
                    Rejected by: <strong>{grievance.rejectedByName ? `${grievance.rejectedByName} (${grievance.rejectedBy})` : grievance.rejectedBy}</strong>
                    {grievance.rejectedAt && ` on ${formatDateTime(grievance.rejectedAt)}`}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Submitter / Student Information */}
          {studentInfoCard}

          {/* Department Classification & Staff Assignment */}
          {categoryAndAssignmentGrid}

          {/* Transfer History Timeline (if re-routed / transferred) */}
          {journeyStepperSection}

          {/* ⏳ SECTION 3: EXTENSION REQUEST (IF ANY) */}
          {grievance.extensionRequest &&
            grievance.extensionRequest.status &&
            grievance.extensionRequest.status !== "None" && (
              <div
                style={{
                  background:
                    grievance.extensionRequest.status === "Pending"
                      ? "#fffbeb"
                      : grievance.extensionRequest.status === "Approved"
                        ? "#f0fdf4"
                        : "#fef2f2",
                  border: `1px solid ${grievance.extensionRequest.status === "Pending"
                      ? "#fde68a"
                      : grievance.extensionRequest.status === "Approved"
                        ? "#bbf7d0"
                        : "#fecaca"
                    }`,
                  borderRadius: "12px",
                  padding: "16px 18px",
                  boxSizing: "border-box",
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                  <h4
                    style={{
                      margin: 0,
                      fontSize: "0.92rem",
                      fontWeight: "700",
                      color:
                        grievance.extensionRequest.status === "Pending"
                          ? "#b45309"
                          : grievance.extensionRequest.status === "Approved"
                            ? "#15803d"
                            : "#dc2626",
                    }}
                  >
                    ⏳ Deadline Extension Request
                  </h4>
                  <span
                    style={{
                      fontSize: "0.75rem",
                      fontWeight: "700",
                      padding: "2px 8px",
                      borderRadius: "6px",
                      textTransform: "uppercase",
                      background:
                        grievance.extensionRequest.status === "Pending"
                          ? "#fef3c7"
                          : grievance.extensionRequest.status === "Approved"
                            ? "#dcfce7"
                            : "#fee2e2",
                      color:
                        grievance.extensionRequest.status === "Pending"
                          ? "#92400e"
                          : grievance.extensionRequest.status === "Approved"
                            ? "#166534"
                            : "#991b1b",
                    }}
                  >
                    {grievance.extensionRequest.status}
                  </span>
                </div>

                <div style={{ fontSize: "0.85rem", color: "#334155" }}>
                  <p style={{ margin: "4px 0" }}>
                    <strong>Requested New Deadline:</strong>{" "}
                    {formatDateOnly(grievance.extensionRequest.requestedDate)}
                  </p>
                  <p style={{ margin: "4px 0" }}>
                    <strong>Reason for Extension:</strong> {grievance.extensionRequest.reason || "No reason given"}
                  </p>
                </div>

                {/* Admin Approve / Reject actions */}
                {grievance.extensionRequest.status === "Pending" && onResolveExtension && hasResolveRights && (
                  <div style={{ display: "flex", gap: "10px", marginTop: "12px" }}>
                    <button
                      onClick={() => onResolveExtension(grievance._id, "Approve")}
                      style={{
                        padding: "6px 14px",
                        background: "#16a34a",
                        color: "white",
                        border: "none",
                        borderRadius: "6px",
                        cursor: "pointer",
                        fontWeight: "700",
                        fontSize: "0.85rem",
                      }}
                    >
                      Approve Extension
                    </button>
                    <button
                      onClick={() => onResolveExtension(grievance._id, "Reject")}
                      style={{
                        padding: "6px 14px",
                        background: "#dc2626",
                        color: "white",
                        border: "none",
                        borderRadius: "6px",
                        cursor: "pointer",
                        fontWeight: "700",
                        fontSize: "0.85rem",
                      }}
                    >
                      Reject Extension
                    </button>
                  </div>
                )}
              </div>
            )}

          {/* Staff Extension Request Action Trigger (Only assigned staff handling the task can request extension, not the submitter) */}
          {onRequestExtension &&
            isCurrentAssignee &&
            !isSubmitter &&
            grievance.deadlineDate &&
            !isResolved &&
            !isRejected &&
            (!grievance.extensionRequest ||
              grievance.extensionRequest.status === "None" ||
              grievance.extensionRequest.status === "Rejected") && (
              <div>
                <button
                  onClick={() => onRequestExtension(grievance)}
                  style={{
                    padding: "8px 16px",
                    background: "#4f46e5",
                    color: "white",
                    border: "none",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "0.85rem",
                  }}
                >
                  <ClockIcon width="15" height="15" /> Request Deadline Extension
                </button>
              </div>
            )}

          {/* 📝 SECTION 4: GRIEVANCE MESSAGE & STATEMENT */}
          <div
            style={{
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: "12px",
              padding: "16px 18px",
              boxSizing: "border-box",
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
              <FileIcon width="16" height="16" style={{ color: "#475569" }} />
              <strong style={{ color: "#1e293b", fontSize: "0.92rem" }}>Grievance Statement / Query:</strong>
            </div>

            <div
              style={{
                color: "#1e293b",
                lineHeight: "1.6",
                fontSize: "0.92rem",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                background: "#ffffff",
                padding: "14px 16px",
                borderRadius: "8px",
                border: "1px solid #e2e8f0",
              }}
            >
              {grievance.message || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No message provided.</span>}
            </div>

            {/* Document Attachment Button */}
            {grievance.attachment && (
              <div style={{ marginTop: "14px", display: "flex", alignItems: "center", gap: "10px" }}>
                <span style={{ fontSize: "0.85rem", fontWeight: "600", color: "#475569" }}>
                  Attached File:
                </span>
                <a
                  href={`${apiUrl}/api/file/${grievance.attachment}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "6px 14px",
                    background: "#eff6ff",
                    color: "#1d4ed8",
                    border: "1px solid #bfdbfe",
                    borderRadius: "6px",
                    fontSize: "0.85rem",
                    fontWeight: "600",
                    textDecoration: "none",
                    transition: "all 0.2s",
                  }}
                  onMouseOver={(e) => (e.currentTarget.style.background = "#dbeafe")}
                  onMouseOut={(e) => (e.currentTarget.style.background = "#eff6ff")}
                >
                  <PaperclipIcon width="14" height="14" />
                  View / Download Document
                </a>
              </div>
            )}
          </div>

          {/* ✅ SECTION 5: RESOLUTION REMARKS (IF RESOLVED OR REMARKS EXIST) */}
          {(grievance.resolutionRemarks || grievance.resolvedBy || isResolved) && (
            <div
              style={{
                background: "#f0fdf4",
                border: "1px solid #bbf7d0",
                borderRadius: "12px",
                padding: "16px 18px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <CheckCircleIcon width="18" height="18" style={{ color: "#16a34a" }} />
                <h4 style={{ margin: 0, fontSize: "0.95rem", color: "#14532d", fontWeight: "700" }}>
                  Resolution Summary & Action Taken
                </h4>
              </div>

              {grievance.resolvedBy && (
                <p style={{ margin: "0 0 6px 0", fontSize: "0.85rem", color: "#166534" }}>
                  <strong>Resolved By:</strong> {getStaffDisplayName(grievance.resolvedBy)}
                </p>
              )}

              {grievance.resolutionRemarks ? (
                <div
                  style={{
                    background: "#ffffff",
                    padding: "12px 14px",
                    borderRadius: "8px",
                    border: "1px solid #dcfce7",
                    fontSize: "0.9rem",
                    color: "#14532d",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    marginTop: "6px",
                  }}
                >
                  {grievance.resolutionRemarks}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: "0.85rem", color: "#166534", fontStyle: "italic" }}>
                  Resolved without extra written remarks.
                </p>
              )}
            </div>
          )}

          {/* 🔄 STUDENT REOPEN / REJECTION FEEDBACK (IF REOPENED BY STUDENT) */}
          {grievance.rejectionReason && grievance.status !== "Rejected" && (
            <div
              style={{
                background: "#fff1f2",
                border: "1px solid #fecdd3",
                borderRadius: "12px",
                padding: "16px 18px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                <AlertCircleIcon width="18" height="18" style={{ color: "#e11d48" }} />
                <h4 style={{ margin: 0, fontSize: "0.95rem", color: "#9f1239", fontWeight: "700" }}>
                  Student Reopen Feedback / Dissatisfaction Reason
                </h4>
              </div>
              <div
                style={{
                  background: "#ffffff",
                  padding: "12px 14px",
                  borderRadius: "8px",
                  border: "1px solid #ffe4e6",
                  fontSize: "0.9rem",
                  color: "#881337",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  marginTop: "6px",
                }}
              >
                {grievance.rejectionReason}
              </div>
              {grievance.rejectedAt && (
                <p style={{ margin: "6px 0 0", fontSize: "0.78rem", color: "#9f1239" }}>
                  Submitted on {formatDateTime(grievance.rejectedAt)}
                </p>
              )}
            </div>
          )}

          {/* ⭐ SECTION 6: STUDENT FEEDBACK & STAR RATING */}
          {grievance.rating?.stars && (
            <div
              style={{
                background: "linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)",
                border: "1px solid #fde68a",
                borderRadius: "12px",
                padding: "16px 18px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <h4 style={{ margin: 0, fontSize: "0.95rem", color: "#92400e", fontWeight: "700" }}>
                  ⭐ Student Review & Satisfaction Rating
                </h4>
                <div style={{ fontSize: "1.1rem", color: "#f59e0b", letterSpacing: "2px" }}>
                  {"★".repeat(grievance.rating.stars)}
                  <span style={{ color: "#d1d5db" }}>{"★".repeat(5 - grievance.rating.stars)}</span>
                </div>
              </div>

              {grievance.rating.feedback && (
                <p
                  style={{
                    margin: "6px 0 0 0",
                    fontStyle: "italic",
                    fontSize: "0.9rem",
                    color: "#78350f",
                    background: "rgba(255,255,255,0.6)",
                    padding: "10px 12px",
                    borderRadius: "8px",
                  }}
                >
                  “{grievance.rating.feedback}”
                </p>
              )}

              {grievance.rating.ratedAt && (
                <div style={{ marginTop: "6px", fontSize: "0.75rem", color: "#b45309" }}>
                  Rated on {formatDateTime(grievance.rating.ratedAt)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ================= FOOTER ACTIONS ================= */}
        <div
          className="g-details-modal-footer"
          style={{
            borderTop: "1px solid #f1f5f9",
            background: "#f8fafc",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
            boxSizing: "border-box",
          }}
        >
          <div className="g-details-footer-actions" style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            {onDelete && !isSubmitter && hasResolveRights && (
              <button
                className="g-details-btn g-details-btn-danger"
                onClick={() => onDelete(grievance._id)}
                style={{
                  padding: "9px 16px",
                  backgroundColor: "#fee2e2",
                  border: "1px solid #ef4444",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: "600",
                  color: "#dc2626",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.85rem",
                  transition: "all 0.2s",
                }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "#fecaca")}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "#fee2e2")}
              >
                <TrashIcon width="15" height="15" /> {currentUserId === "10001" ? "Permanently Delete" : "Remove from View"}
              </button>
            )}

            {canAssignFaculty && (
              <button
                className="g-details-btn g-details-btn-assign"
                onClick={() => onAssign(grievance._id || grievance)}
                style={{
                  padding: "9px 16px",
                  backgroundColor: "#2563eb",
                  border: "1.5px solid #1d4ed8",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: "700",
                  color: "#ffffff",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.85rem",
                  transition: "all 0.2s",
                  boxShadow: "0 1px 3px rgba(37, 99, 235, 0.2)"
                }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "#1d4ed8")}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "#2563eb")}
              >
                ⚡ Assign Faculty
              </button>
            )}

            {!isResolved && !isRejected && allowTransfer && (
              <button
                className="g-details-btn g-details-btn-transfer"
                onClick={() => setShowTransferModal(true)}
                style={{
                  padding: "9px 16px",
                  backgroundColor: "#eff6ff",
                  border: "1.5px solid #bfdbfe",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: "700",
                  color: "#1d4ed8",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.85rem",
                  transition: "all 0.2s",
                  boxShadow: "0 1px 3px rgba(37, 99, 235, 0.1)"
                }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "#dbeafe")}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "#eff6ff")}
              >
                <RerouteIcon width="16" height="16" style={{ verticalAlign: "middle", marginRight: "6px" }} /> Forward to Department
              </button>
            )}

            {hasAlreadyForwarded && !isResolved && !isRejected && (
              <div
                style={{
                  padding: "8px 14px",
                  backgroundColor: "#f1f5f9",
                  border: "1.5px solid #cbd5e1",
                  borderRadius: "8px",
                  fontWeight: "700",
                  color: "#475569",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.82rem",
                }}
                title="You have already forwarded this grievance once. You can view its live journey."
              >
                <span style={{ fontSize: "0.95rem" }}>🔒</span> Forwarded by You &bull; View Journey Only
              </div>
            )}

            {!isSameDept && !isCurrentAssignee && !isMasterAdmin && !isResolved && !isRejected && !isSubmitter && (
              <div
                style={{
                  padding: "8px 14px",
                  backgroundColor: "#f8fafc",
                  border: "1.5px solid #e2e8f0",
                  borderRadius: "8px",
                  fontWeight: "600",
                  color: "#475569",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.82rem",
                }}
                title="This grievance is assigned to another department. Only the holding department can assign faculty or transfer."
              >
                <span>🔒</span> Assigned to {grievance?.currentCustodian?.department || grievance?.category} &bull; View Only
              </div>
            )}

            {!isResolved && !isRejected && onReject && isSameDept && !isSubmitter && hasResolveRights && (
              <button
                className="g-details-btn g-details-btn-reject"
                onClick={() => onReject(grievance)}
                style={{
                  padding: "9px 16px",
                  backgroundColor: "#fef2f2",
                  border: "1.5px solid #fecaca",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: "700",
                  color: "#dc2626",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.85rem",
                  transition: "all 0.2s",
                  boxShadow: "0 1px 3px rgba(220, 38, 38, 0.1)"
                }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "#fee2e2")}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "#fef2f2")}
              >
                <XIcon width="16" height="16" style={{ verticalAlign: "middle", marginRight: "6px" }} /> Reject Grievance
              </button>
            )}

            {isDeptAdminFlag && !isMasterAdmin && !hasResolveRights && !isSubmitter && (
              <div
                style={{
                  padding: "8px 14px",
                  backgroundColor: "#fffbeb",
                  border: "1.5px solid #fde68a",
                  borderRadius: "8px",
                  fontWeight: "700",
                  color: "#92400e",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.82rem",
                }}
                title="Your administrator access for this department is View-Only. You can inspect details and reply in chat."
              >
                <span>👁️</span> View-Only Grievance Access
              </div>
            )}

            {onOpenChat && !isSubmitter && (isCurrentAssignee || (isSameDept && isDeptAdmin)) && (
              <button
                type="button"
                className="g-details-btn"
                onClick={() => onOpenChat(grievance)}
                style={{
                  padding: "9px 16px",
                  backgroundColor: "#2563eb",
                  border: "1.5px solid #1d4ed8",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontWeight: "700",
                  color: "#ffffff",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "0.85rem",
                  position: "relative",
                  transition: "all 0.2s",
                  boxShadow: "0 1px 3px rgba(37, 99, 235, 0.2)"
                }}
                onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "#1d4ed8")}
                onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "#2563eb")}
              >
                <MessageCircleIcon width="16" height="16" />
                <span>Chat with Submitter</span>
                {unreadChat && <span className="notification-dot"></span>}
              </button>
            )}
          </div>

          <button
            className="g-details-footer-close-btn"
            onClick={onClose}
            style={{
              padding: "9px 24px",
              backgroundColor: "#e2e8f0",
              border: "none",
              borderRadius: "8px",
              cursor: "pointer",
              fontWeight: "600",
              color: "#334155",
              fontSize: "0.9rem",
              transition: "all 0.2s",
            }}
            onMouseOver={(e) => (e.currentTarget.style.backgroundColor = "#cbd5e1")}
            onMouseOut={(e) => (e.currentTarget.style.backgroundColor = "#e2e8f0")}
          >
            Close
          </button>
        </div>
      </div>

      {showTransferModal && allowTransfer && (
        <TransferDepartmentModal
          grievance={grievance}
          onClose={() => setShowTransferModal(false)}
          onTransferred={(msg, updated) => {
            setShowTransferModal(false);
            if (onTransferred) onTransferred(msg, updated);
            if (onClose) onClose();
          }}
        />
      )}

      <style>{`
        @keyframes modalFadeIn {
          from { opacity: 0; transform: scale(0.97); }
          to { opacity: 1; transform: scale(1); }
        }

        .g-details-modal-overlay {
          padding: 16px;
        }

        .g-details-modal-header {
          padding: 18px 24px;
        }

        .g-details-modal-body {
          padding: 22px 24px;
          gap: 18px;
        }

        .g-details-card {
          padding: 16px 20px;
        }

        .g-details-hero-metric {
          padding: 16px 20px;
          gap: 16px;
        }

        .g-details-grid {
          gap: 16px;
        }

        .g-details-modal-footer {
          padding: 14px 24px;
        }

        /* 📱 RESPONSIVE ADJUSTMENTS FOR TABLETS & MOBILES (<= 768px) */
        @media (max-width: 768px) {
          .g-details-modal-overlay {
            padding: 8px !important;
            align-items: center !important;
            justify-content: center !important;
          }

          .g-details-modal-card {
            width: 100% !important;
            max-width: 100% !important;
            max-height: 94vh !important;
            margin: 0 !important;
            padding: 0 !important;
            border-radius: 14px !important;
          }

          .g-details-modal-header {
            padding: 12px 14px !important;
            gap: 8px !important;
          }

          .g-details-modal-header h2 {
            font-size: 1.1rem !important;
          }

          .g-details-modal-body {
            padding: 12px 12px !important;
            gap: 12px !important;
          }

          .g-details-card {
            padding: 12px 12px !important;
            border-radius: 10px !important;
          }

          .g-details-hero-metric {
            padding: 12px 12px !important;
            flex-direction: column !important;
            align-items: flex-start !important;
            gap: 10px !important;
          }

          .g-details-grid {
            grid-template-columns: 1fr !important;
            gap: 12px !important;
          }

          .g-details-modal-footer {
            padding: 12px 12px !important;
            flex-direction: column-reverse !important;
            gap: 8px !important;
          }

          .g-details-footer-actions {
            width: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            gap: 8px !important;
          }

          .g-details-btn,
          .g-details-footer-close-btn {
            width: 100% !important;
            justify-content: center !important;
            padding: 10px 14px !important;
            font-size: 0.88rem !important;
          }
        }

        /* 📱 EXTRA COMPACT FOR PHONES (<= 480px) */
        @media (max-width: 480px) {
          .g-details-modal-overlay {
            padding: 4px !important;
          }

          .g-details-modal-card {
            border-radius: 12px !important;
            max-height: 96vh !important;
          }

          .g-details-modal-header {
            padding: 10px 10px !important;
          }

          .g-details-modal-body {
            padding: 10px 8px !important;
            gap: 10px !important;
          }

          .g-details-card {
            padding: 10px 8px !important;
          }
        }
      `}</style>
    </div>
  );
};

export default GrievanceDetailsModal;
