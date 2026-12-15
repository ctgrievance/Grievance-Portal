import React from "react";
import { LockIcon } from "./Icons";

/**
 * Displays a concise notice when a Department Head has View-Only grievance access
 * for the active department.
 */
function ViewOnlyGrievanceBanner({ isVisible = false, departmentName = "" }) {
  if (!isVisible) return null;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "10px",
        padding: "10px 14px",
        marginBottom: "12px",
        borderRadius: "8px",
        background: "#fffbeb",
        border: "1px solid #fde68a",
        color: "#92400e",
        fontSize: "0.84rem",
        fontWeight: "600",
      }}
      role="status"
    >
      <LockIcon width="15" height="15" style={{ flexShrink: 0, color: "#b45309" }} />
      <span>
        View-Only Grievance Access{departmentName ? ` (${departmentName})` : ""}: You can view, filter, export grievances, and reply in chat. Assigning, resolving, rejecting, forwarding, extending, or removing grievances is disabled by Super Admin.
      </span>
    </div>
  );
}

export default ViewOnlyGrievanceBanner;
