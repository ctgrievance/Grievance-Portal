import React, { useMemo, useState } from "react";
import {
  HomeIcon,
  ClipboardIcon,
  CheckCircleIcon,
  ClockIcon,
  AlertCircleIcon,
  RerouteIcon,
  StarIcon,
  EditIcon,
  RefreshIcon,
  InboxIcon,
  MessageCircleIcon,
  DynamicLoadingState
} from "./Icons";
import { UserRoleBadge } from "../utils/userRoleHelper";
import TransferredActionDropdown from "./TransferredActionDropdown";
import { getTransferredActionPermissions } from "../utils/grievanceClassification";

const formatShortDate = (dateString) => {
  if (!dateString) return "—";
  const d = new Date(dateString);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
};

const getDeadlineMeta = (deadlineDateStr, status) => {
  if (!deadlineDateStr) return { label: "—", color: "#64748b", isOverdue: false, badge: null };
  if (status === "Resolved" || status === "Rejected") {
    return { label: formatShortDate(deadlineDateStr), color: "#64748b", isOverdue: false, badge: null };
  }
  const now = new Date();
  const deadline = new Date(deadlineDateStr);
  const hoursLeft = (deadline - now) / (1000 * 60 * 60);
  if (hoursLeft < 0) {
    return { label: formatShortDate(deadlineDateStr), color: "#dc2626", isOverdue: true, badge: "OVERDUE" };
  }
  if (hoursLeft < 24) {
    return { label: formatShortDate(deadlineDateStr), color: "#d97706", isOverdue: false, badge: "DUE SOON" };
  }
  return { label: formatShortDate(deadlineDateStr), color: "#16a34a", isOverdue: false, badge: null };
};

/**
 * Shared Dashboard Overview tab for StaffDashboard (/staff/general) and AdminStaffDashboard (/staff/admin).
 * Displays KPI summary counts and quick views of assigned, submitted, and transferred-out grievances.
 */
export default function StaffDashboardOverview({
  assignedGrievances = [],
  myGrievances = [],
  transferredGrievances = [],
  poolGrievances = [],
  showPoolCard = false,
  hasAssignedTab = false,
  ratingData = { averageRating: null, totalRatings: 0 },
  staffMap = {},
  currentUserId = "",
  currentDepartment = "",
  loading = false,
  onSelectGrievance,
  onSwitchTab,
  onResolve,
  onReject,
  onForward,
  onChat,
  unreadMap = {},
  onRefresh
}) {
  const [showAllAssigned, setShowAllAssigned] = useState(false);

  const stats = useMemo(() => {
    const now = Date.now();
    let activeAssigned = 0;
    let resolvedAssigned = 0;
    let verificationAssigned = 0;
    let overdueAssigned = 0;

    assignedGrievances.forEach((g) => {
      const st = g?.status || "";
      if (st === "Resolved") {
        resolvedAssigned += 1;
      } else if (st !== "Rejected") {
        activeAssigned += 1;
        if (st === "Verification") verificationAssigned += 1;
        const rawDeadline = g?.deadlineDate || g?.deadline || g?.deadline_date;
        if (rawDeadline && new Date(rawDeadline).getTime() < now) {
          overdueAssigned += 1;
        }
      }
    });

    const openSubmissions = myGrievances.filter(
      (g) => g?.status !== "Resolved" && g?.status !== "Rejected"
    ).length;

    const activeTransferred = transferredGrievances.filter(
      (g) => g?.status !== "Resolved" && g?.status !== "Rejected"
    ).length;

    return {
      totalAssigned: assignedGrievances.length,
      activeAssigned,
      resolvedAssigned,
      verificationAssigned,
      overdueAssigned,
      totalSubmissions: myGrievances.length,
      openSubmissions,
      totalTransferred: transferredGrievances.length,
      activeTransferred
    };
  }, [assignedGrievances, myGrievances, transferredGrievances]);

  const prioritizedAssigned = useMemo(() => {
    const sorted = [...assignedGrievances].sort((a, b) => {
      const aClosed = a?.status === "Resolved" || a?.status === "Rejected";
      const bClosed = b?.status === "Resolved" || b?.status === "Rejected";
      if (aClosed !== bClosed) return aClosed ? 1 : -1;
      return new Date(b?.updatedAt || b?.createdAt || 0) - new Date(a?.updatedAt || a?.createdAt || 0);
    });
    return showAllAssigned ? sorted : sorted.slice(0, 5);
  }, [assignedGrievances, showAllAssigned]);

  const recentSubmissions = useMemo(() => {
    return [...myGrievances]
      .sort((a, b) => new Date(b?.createdAt || 0) - new Date(a?.createdAt || 0))
      .slice(0, 4);
  }, [myGrievances]);

  const recentTransferred = useMemo(() => {
    return [...transferredGrievances]
      .sort((a, b) => new Date(b?.updatedAt || b?.createdAt || 0) - new Date(a?.updatedAt || a?.createdAt || 0))
      .slice(0, 4);
  }, [transferredGrievances]);

  const summaryCards = [
    {
      key: "assigned",
      title: "Assigned to Me",
      value: stats.totalAssigned,
      subtext:
        stats.overdueAssigned > 0
          ? `${stats.activeAssigned} active • ${stats.overdueAssigned} overdue`
          : `${stats.activeAssigned} active`,
      subtextColor: stats.overdueAssigned > 0 ? "#dc2626" : "#64748b",
      icon: <ClipboardIcon width="20" height="20" />,
      iconBg: "#eff6ff",
      iconColor: "#2563eb",
      onClick: hasAssignedTab && onSwitchTab ? () => onSwitchTab("assigned") : undefined
    },
    {
      key: "resolved",
      title: "Resolved Tasks",
      value: stats.resolvedAssigned,
      subtext:
        stats.verificationAssigned > 0
          ? `${stats.verificationAssigned} awaiting verification`
          : "Completed tickets",
      subtextColor: "#64748b",
      icon: <CheckCircleIcon width="20" height="20" />,
      iconBg: "#ecfdf5",
      iconColor: "#16a34a",
      onClick: hasAssignedTab && onSwitchTab ? () => onSwitchTab("assigned") : undefined
    },
    {
      key: "submissions",
      title: "My Submissions",
      value: stats.totalSubmissions,
      subtext: `${stats.openSubmissions} open`,
      subtextColor: "#64748b",
      icon: <EditIcon width="20" height="20" />,
      iconBg: "#f8fafc",
      iconColor: "#334155",
      onClick: onSwitchTab ? () => onSwitchTab("mine") : undefined
    },
    {
      key: "transferred",
      title: "Transferred Out",
      value: stats.totalTransferred,
      subtext: `${stats.activeTransferred} active`,
      subtextColor: "#64748b",
      icon: <RerouteIcon width="20" height="20" />,
      iconBg: "#eef2ff",
      iconColor: "#4f46e5",
      onClick: onSwitchTab ? () => onSwitchTab("transferred") : undefined
    },
    {
      key: "ratings",
      title: "Average Rating",
      value: ratingData?.totalRatings > 0 ? `${Number(ratingData.averageRating).toFixed(1)} / 5` : "—",
      subtext: `${ratingData?.totalRatings || 0} ${ratingData?.totalRatings === 1 ? "review" : "reviews"}`,
      subtextColor: "#b45309",
      icon: <StarIcon width="20" height="20" />,
      iconBg: "#fffbeb",
      iconColor: "#d97706",
      onClick: onSwitchTab ? () => onSwitchTab("ratings") : undefined
    }
  ];

  if (showPoolCard) {
    summaryCards.splice(2, 0, {
      key: "pool",
      title: "Pool Accept Queue",
      value: poolGrievances.length,
      subtext: poolGrievances.length > 0 ? "Available to accept" : "Queue empty",
      subtextColor: poolGrievances.length > 0 ? "#16a34a" : "#64748b",
      icon: <InboxIcon width="20" height="20" />,
      iconBg: "#f0fdf4",
      iconColor: "#15803d",
      onClick: onSwitchTab ? () => onSwitchTab("pool") : undefined
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px"
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              color: "#0f172a",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "1.3rem"
            }}
          >
            <HomeIcon width="20" height="20" style={{ color: "#2563eb" }} /> Staff Overview Dashboard
          </h2>
          <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: "0.9rem" }}>
            Summary of your assigned tasks, personal submissions, transfers, and ratings.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          {onSwitchTab && (
            <button
              type="button"
              onClick={() => onSwitchTab("submit")}
              style={{
                padding: "8px 16px",
                background: "#2563eb",
                color: "#ffffff",
                border: "none",
                borderRadius: "8px",
                fontWeight: "600",
                fontSize: "0.85rem",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px"
              }}
            >
              <EditIcon width="14" height="14" /> Submit Grievance
            </button>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              style={{
                padding: "8px 14px",
                background: "#ffffff",
                color: "#334155",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                fontWeight: "600",
                fontSize: "0.85rem",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px"
              }}
            >
              <RefreshIcon width="14" height="14" /> Refresh
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
          gap: "14px"
        }}
      >
        {summaryCards.map((card) => (
          <div
            key={card.key}
            onClick={card.onClick}
            role={card.onClick ? "button" : undefined}
            tabIndex={card.onClick ? 0 : undefined}
            onKeyDown={
              card.onClick
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      card.onClick();
                    }
                  }
                : undefined
            }
            style={{
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "12px",
              padding: "16px 18px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              cursor: card.onClick ? "pointer" : "default",
              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04)",
              transition: "transform 0.15s ease, box-shadow 0.15s ease"
            }}
            onMouseEnter={(e) => {
              if (card.onClick) {
                e.currentTarget.style.transform = "translateY(-2px)";
                e.currentTarget.style.boxShadow = "0 6px 16px rgba(15, 23, 42, 0.08)";
              }
            }}
            onMouseLeave={(e) => {
              if (card.onClick) {
                e.currentTarget.style.transform = "translateY(0)";
                e.currentTarget.style.boxShadow = "0 1px 3px rgba(0, 0, 0, 0.04)";
              }
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: "0.74rem",
                  color: "#64748b",
                  fontWeight: "700",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em"
                }}
              >
                {card.title}
              </div>
              <div
                style={{
                  marginTop: "4px",
                  fontSize: "1.65rem",
                  fontWeight: "800",
                  color: "#0f172a",
                  lineHeight: 1.15
                }}
              >
                {card.value}
              </div>
              <div
                style={{
                  marginTop: "4px",
                  fontSize: "0.76rem",
                  fontWeight: "600",
                  color: card.subtextColor
                }}
              >
                {card.subtext}
              </div>
            </div>
            <div
              style={{
                width: "42px",
                height: "42px",
                borderRadius: "10px",
                background: card.iconBg,
                color: card.iconColor,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0
              }}
            >
              {card.icon}
            </div>
          </div>
        ))}
      </div>

      {/* Assigned Grievances Quick View */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          padding: "18px 20px"
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
            marginBottom: "14px"
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#0f172a" }}>
              Assigned Grievances ({assignedGrievances.length})
            </h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
              Grievances currently allocated to you for action.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {hasAssignedTab && onSwitchTab && assignedGrievances.length > 0 && (
              <button
                type="button"
                onClick={() => onSwitchTab("assigned")}
                style={{
                  padding: "6px 12px",
                  background: "#eff6ff",
                  color: "#1d4ed8",
                  border: "1px solid #bfdbfe",
                  borderRadius: "6px",
                  fontWeight: "600",
                  fontSize: "0.8rem",
                  cursor: "pointer"
                }}
              >
                Open All Assigned Tasks →
              </button>
            )}
            {!hasAssignedTab && assignedGrievances.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllAssigned((prev) => !prev)}
                style={{
                  padding: "6px 12px",
                  background: "#f8fafc",
                  color: "#334155",
                  border: "1px solid #cbd5e1",
                  borderRadius: "6px",
                  fontWeight: "600",
                  fontSize: "0.8rem",
                  cursor: "pointer"
                }}
              >
                {showAllAssigned ? "Show Top 5" : `Show All (${assignedGrievances.length})`}
              </button>
            )}
          </div>
        </div>

        {loading && assignedGrievances.length === 0 ? (
          <DynamicLoadingState text="Loading dashboard summary..." minHeight="140px" />
        ) : assignedGrievances.length === 0 ? (
          <div
            style={{
              background: "#f8fafc",
              border: "1px dashed #cbd5e1",
              borderRadius: "10px",
              padding: "28px 16px",
              textAlign: "center",
              color: "#64748b",
              fontSize: "0.9rem"
            }}
          >
            No grievances are currently assigned to you.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="table-container staff-desktop-only">
              <table className="grievance-table">
                <thead>
                  <tr>
                    <th>Submitter</th>
                    <th>Department</th>
                    <th>Message</th>
                    <th>Deadline</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {prioritizedAssigned.map((g) => {
                    const ds = getDeadlineMeta(g.deadlineDate || g.deadline || g.deadline_date, g.status);
                    return (
                      <tr
                        key={g._id}
                        onClick={() => onSelectGrievance && onSelectGrievance(g)}
                        style={{ cursor: "pointer" }}
                      >
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <strong style={{ color: "#0f172a" }}>{g.name}</strong>
                            <UserRoleBadge grievance={g} />
                          </div>
                          <span style={{ fontSize: "0.76rem", color: "#64748b" }}>
                            {g.userId || g.regid || "—"}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: "600", color: "#334155", fontSize: "0.85rem" }}>
                            {g.category || g.school || "General"}
                          </span>
                        </td>
                        <td className="message-cell" style={{ maxWidth: "220px" }}>
                          <span style={{ color: "#334155", fontSize: "0.84rem", wordBreak: "break-word" }}>
                            {g.message
                              ? g.message.length > 48
                                ? `${g.message.substring(0, 48)}...`
                                : g.message
                              : "—"}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "2px" }}>
                            <span style={{ color: ds.color, fontWeight: ds.isOverdue ? "700" : "500", fontSize: "0.84rem" }}>
                              {ds.label}
                            </span>
                            {ds.badge && (
                              <span
                                style={{
                                  fontSize: "0.62rem",
                                  padding: "1px 5px",
                                  borderRadius: "4px",
                                  fontWeight: "700",
                                  background: ds.isOverdue ? "#fef2f2" : "#fffbeb",
                                  color: ds.color,
                                  border: `1px solid ${ds.color}30`
                                }}
                              >
                                {ds.badge}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={`status-badge status-${(g.status || "").toLowerCase().replace(" ", "")}`}>
                            {g.status}
                          </span>
                        </td>
                        <td className="action-cell" onClick={(e) => e.stopPropagation()}>
                          <TransferredActionDropdown
                            grievance={g}
                            mode="staff"
                            currentUserId={currentUserId}
                            currentDepartment={currentDepartment}
                            onViewDetails={onSelectGrievance}
                            onResolve={onResolve}
                            onReject={onReject}
                            onForward={onForward}
                            onChat={onChat}
                            hasUnread={Boolean(unreadMap[g._id])}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="staff-mobile-cards-list staff-mobile-only">
              {prioritizedAssigned.map((g) => {
                const ds = getDeadlineMeta(g.deadlineDate || g.deadline || g.deadline_date, g.status);
                return (
                  <div
                    key={g._id}
                    className="staff-mobile-card staff-mcard"
                    onClick={() => onSelectGrievance && onSelectGrievance(g)}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="staff-mcard-header">
                      <div className="staff-mcard-user">
                        <span className="staff-mcard-name">{g.name}</span>
                        <UserRoleBadge grievance={g} />
                      </div>
                      <div className="staff-mcard-status">
                        <span className={`status-badge status-${(g.status || "").toLowerCase().replace(" ", "")}`}>
                          {g.status}
                        </span>
                      </div>
                    </div>
                    <div className="staff-mcard-msg">{g.message}</div>
                    <div className="staff-mcard-meta-grid">
                      <div className="staff-mcard-meta-item">
                        <span className="staff-mcard-meta-label">Department</span>
                        <span className="staff-mcard-meta-value">{g.category || "General"}</span>
                      </div>
                      <div className="staff-mcard-meta-item">
                        <span className="staff-mcard-meta-label">Deadline</span>
                        <span className="staff-mcard-meta-value" style={{ color: ds.color }}>
                          {ds.label} {ds.badge ? `(${ds.badge})` : ""}
                        </span>
                      </div>
                    </div>
                    <div className="staff-mcard-footer" onClick={(e) => e.stopPropagation()}>
                      <span className="staff-mcard-hint" onClick={() => onSelectGrievance && onSelectGrievance(g)}>
                        Tap for details ➔
                      </span>
                      <div className="staff-mcard-actions">
                        {(() => {
                          const perms = getTransferredActionPermissions({
                            grievance: g,
                            mode: "staff",
                            currentUserId,
                            currentDepartment
                          });
                          return (
                            <>
                              {perms.isHeldByCurrentOwner && onResolve && (
                                <button
                                  type="button"
                                  className="staff-mcard-btn resolve"
                                  disabled={!perms.canResolve}
                                  onClick={() => onResolve(g)}
                                >
                                  Resolve
                                </button>
                              )}
                              {perms.isHeldByCurrentOwner && onReject && (
                                <button
                                  type="button"
                                  className="staff-mcard-btn reject"
                                  disabled={!perms.canReject}
                                  onClick={() => onReject(g)}
                                >
                                  Reject
                                </button>
                              )}
                              {perms.isHeldByCurrentOwner && onForward && (
                                <button
                                  type="button"
                                  className="staff-mcard-btn"
                                  disabled={!perms.canForward}
                                  title={perms.forwardBlockedReason || "Forward to another department"}
                                  style={{ background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe" }}
                                  onClick={() => onForward(g)}
                                >
                                  Forward
                                </button>
                              )}
                              {perms.isHeldByCurrentOwner && onChat && (
                                <div className="chat-btn-wrapper">
                                  <button
                                    type="button"
                                    className="staff-mcard-btn chat"
                                    onClick={() => onChat(g)}
                                    title="Open Chat"
                                  >
                                    <MessageCircleIcon width="13" height="13" />
                                    <span>Chat</span>
                                  </button>
                                  {unreadMap[g._id] && <span className="notification-dot"></span>}
                                </div>
                              )}
                              <button
                                type="button"
                                className="staff-mcard-btn"
                                style={{ background: "#f1f5f9", color: "#334155", border: "1px solid #cbd5e1" }}
                                onClick={() => onSelectGrievance && onSelectGrievance(g)}
                              >
                                View
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Recent Submissions & Recent Transferred Out */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "18px"
        }}
      >
        {/* Recent Submissions Card */}
        <div
          style={{
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "12px",
            padding: "18px 20px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <h3 style={{ margin: 0, fontSize: "1rem", color: "#0f172a" }}>
              Recent Submissions ({myGrievances.length})
            </h3>
            {onSwitchTab && (
              <button
                type="button"
                onClick={() => onSwitchTab("mine")}
                style={{
                  background: "none",
                  border: "none",
                  color: "#2563eb",
                  fontWeight: "600",
                  fontSize: "0.82rem",
                  cursor: "pointer",
                  padding: 0
                }}
              >
                View all →
              </button>
            )}
          </div>

          {recentSubmissions.length === 0 ? (
            <div style={{ color: "#64748b", fontSize: "0.86rem", padding: "12px 0" }}>
              You have not submitted any grievances yet.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {recentSubmissions.map((g) => (
                <div
                  key={g._id}
                  onClick={() => onSelectGrievance && onSelectGrievance(g)}
                  style={{
                    border: "1px solid #f1f5f9",
                    background: "#f8fafc",
                    borderRadius: "8px",
                    padding: "10px 12px",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "10px"
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: "600", fontSize: "0.85rem", color: "#0f172a" }}>
                      {g.category || "General"}
                    </div>
                    <div
                      style={{
                        fontSize: "0.78rem",
                        color: "#64748b",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        maxWidth: "240px"
                      }}
                    >
                      {g.message || "—"}
                    </div>
                    <div style={{ fontSize: "0.72rem", color: "#94a3b8", marginTop: "2px" }}>
                      {formatShortDate(g.createdAt)}
                      {g.assignedTo ? ` • Assigned: ${staffMap[g.assignedTo] || g.assignedTo}` : ""}
                    </div>
                  </div>
                  <span className={`status-badge status-${(g.status || "").toLowerCase().replace(" ", "")}`}>
                    {g.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Transferred Out Card */}
        <div
          style={{
            background: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "12px",
            padding: "18px 20px",
            display: "flex",
            flexDirection: "column",
            gap: "12px"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <h3 style={{ margin: 0, fontSize: "1rem", color: "#0f172a" }}>
              Recent Transferred Out ({transferredGrievances.length})
            </h3>
            {onSwitchTab && (
              <button
                type="button"
                onClick={() => onSwitchTab("transferred")}
                style={{
                  background: "none",
                  border: "none",
                  color: "#2563eb",
                  fontWeight: "600",
                  fontSize: "0.82rem",
                  cursor: "pointer",
                  padding: 0
                }}
              >
                View all →
              </button>
            )}
          </div>

          {recentTransferred.length === 0 ? (
            <div style={{ color: "#64748b", fontSize: "0.86rem", padding: "12px 0" }}>
              No transferred grievances recorded yet.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {recentTransferred.map((g) => {
                const holderDept = g.currentCustodian?.department || g.category || g.school || "Department";
                const holderStaff = g.currentCustodian?.staffName || (g.assignedTo ? (staffMap[g.assignedTo] || g.assignedTo) : "Unassigned");
                return (
                  <div
                    key={g._id}
                    onClick={() => onSelectGrievance && onSelectGrievance(g)}
                    style={{
                      border: "1px solid #f1f5f9",
                      background: "#f8fafc",
                      borderRadius: "8px",
                      padding: "10px 12px",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px"
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: "600", fontSize: "0.85rem", color: "#0f172a" }}>
                        {g.userId || `#${g._id?.slice(-6)}`} • {holderDept}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                        Custodian: {holderStaff}
                      </div>
                    </div>
                    <span className={`status-badge status-${(g.status || "").toLowerCase().replace(" ", "")}`}>
                      {g.status}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
