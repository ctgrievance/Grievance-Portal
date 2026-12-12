import React from "react";
import ActionDropdown from "./ActionDropdown";
import { LockIcon } from "./Icons";
import { getTransferredActionPermissions } from "../utils/grievanceClassification";

/**
 * Reusable "Actions ▼" dropdown for Transferred Out / Inter-Department tracker tables.
 * Matches the ActionDropdown UX used in Direct / Allocated grievances tables.
 */
export default function TransferredActionDropdown({
  grievance,
  mode = "staff",
  currentUserId = "",
  currentDepartment = "",
  viewLabel = "View Details",
  onViewDetails,
  onResolve,
  onReject,
  onForward
}) {
  if (!grievance) return null;

  const {
    isHeldByCurrentOwner,
    canResolve,
    canReject,
    canForward,
    forwardBlockedReason,
    lockLabel
  } = getTransferredActionPermissions({
    grievance,
    mode,
    currentUserId,
    currentDepartment
  });

  return (
    <ActionDropdown>
      <button
        type="button"
        className="action-btn view-btn"
        onClick={(e) => {
          e.stopPropagation();
          if (onViewDetails) onViewDetails(grievance);
        }}
      >
        {viewLabel}
      </button>

      {isHeldByCurrentOwner && onResolve && (
        <button
          type="button"
          className="action-btn resolve-btn"
          disabled={!canResolve}
          style={{
            opacity: canResolve ? 1 : 0.5,
            cursor: canResolve ? "pointer" : "not-allowed"
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (canResolve) onResolve(grievance);
          }}
        >
          Resolve
        </button>
      )}

      {isHeldByCurrentOwner && onReject && (
        <button
          type="button"
          className="action-btn reject-btn"
          disabled={!canReject}
          style={{
            background: "#fef2f2",
            color: "#dc2626",
            border: "1px solid #fecaca",
            opacity: canReject ? 1 : 0.5,
            cursor: canReject ? "pointer" : "not-allowed"
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (canReject) onReject(grievance);
          }}
        >
          Reject
        </button>
      )}

      {isHeldByCurrentOwner && onForward && (
        <button
          type="button"
          className="action-btn forward-btn"
          disabled={!canForward}
          title={forwardBlockedReason || "Forward to another department"}
          style={{
            background: "#eff6ff",
            color: "#1d4ed8",
            border: "1px solid #bfdbfe",
            fontWeight: "600",
            opacity: canForward ? 1 : 0.5,
            cursor: canForward ? "pointer" : "not-allowed"
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (canForward) onForward(grievance);
          }}
        >
          Forward
        </button>
      )}

      {!isHeldByCurrentOwner && lockLabel && (
        <div
          style={{
            padding: "6px 10px",
            fontSize: "0.76rem",
            color: "#64748b",
            fontStyle: "italic",
            whiteSpace: "nowrap",
            display: "flex",
            alignItems: "center",
            gap: "4px",
            pointerEvents: "none"
          }}
        >
          <LockIcon width="12" height="12" style={{ flexShrink: 0 }} />
          <span>{lockLabel}</span>
        </div>
      )}
    </ActionDropdown>
  );
}
