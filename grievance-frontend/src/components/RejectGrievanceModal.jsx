import React from "react";
import { AlertCircleIcon, XIcon } from "./Icons";

/**
 * Shared modal for rejecting a grievance with a mandatory reason (min 5 chars).
 */
export default function RejectGrievanceModal({
  grievance,
  rejectionReason,
  setRejectionReason,
  isSubmitting = false,
  onClose,
  onSubmit,
  isAdminView = false
}) {
  if (!grievance) return null;

  const isReasonValid = rejectionReason.trim().length >= 5;

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        background: "rgba(15, 23, 42, 0.65)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        zIndex: 2500,
        backdropFilter: "blur(4px)"
      }}
      onClick={() => {
        if (!isSubmitting && onClose) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "white",
          padding: "26px",
          borderRadius: "14px",
          width: "470px",
          maxWidth: "92%",
          boxShadow: "0 20px 40px rgba(0,0,0,0.2)",
          position: "relative",
          animation: "modalFadeIn 0.2s ease-out"
        }}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          style={{
            position: "absolute",
            top: "14px",
            right: "14px",
            background: "none",
            border: "none",
            cursor: "pointer",
            color: "#64748b"
          }}
        >
          <XIcon />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "14px" }}>
          <div
            style={{
              background: "#fee2e2",
              padding: "10px",
              borderRadius: "10px",
              color: "#ef4444",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}
          >
            <AlertCircleIcon width="24" height="24" />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: "1.2rem", color: "#0f172a" }}>Reject Grievance</h3>
            <span style={{ fontSize: "0.8rem", color: "#64748b" }}>
              Ticket #{grievance._id?.slice(-8).toUpperCase()} &bull; {grievance.category}
            </span>
          </div>
        </div>

        <div
          style={{
            background: "#eff6ff",
            border: "1px solid #bfdbfe",
            borderRadius: "8px",
            padding: "10px 14px",
            marginBottom: "16px",
            fontSize: "0.82rem",
            color: "#1e40af",
            lineHeight: "1.45"
          }}
        >
          <strong style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <AlertCircleIcon width="14" height="14" style={{ verticalAlign: "middle" }} />{" "}
            {isAdminView ? "Notice to Student:" : "Notice to Department Administrator:"}
          </strong>{" "}
          {isAdminView
            ? "When you reject, the submitter will be automatically notified via email with your explanation."
            : "When you reject, your Department Administrator will be automatically notified via email with your explanation (just to inform, not a permission)."}
        </div>

        <p style={{ margin: "0 0 8px 0", fontSize: "0.85rem", color: "#334155", fontWeight: "600" }}>
          Student:{" "}
          <span style={{ fontWeight: "400", color: "#64748b" }}>
            {grievance.name} {grievance.studentRegId ? `(${grievance.studentRegId})` : ""}
          </span>
        </p>

        <div style={{ marginBottom: "18px" }}>
          <label
            style={{
              display: "block",
              marginBottom: "6px",
              fontWeight: "600",
              fontSize: "0.88rem",
              color: "#1e293b"
            }}
          >
            Rejection Reason <span style={{ color: "#ef4444" }}>*</span>
          </label>
          <textarea
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            placeholder="Explain clearly why this grievance is being rejected (e.g. out of university policy, duplicate ticket, invalid details)..."
            rows={4}
            style={{
              width: "100%",
              padding: "10px 12px",
              border: "1.5px solid #cbd5e1",
              borderRadius: "8px",
              fontSize: "0.9rem",
              resize: "vertical",
              boxSizing: "border-box",
              fontFamily: "inherit"
            }}
          />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginTop: "4px",
              fontSize: "0.75rem",
              color: "#94a3b8"
            }}
          >
            <span>Minimum 5 characters required</span>
            <span>{rejectionReason.length} chars</span>
          </div>
        </div>

        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            style={{
              padding: "9px 18px",
              background: "#f1f5f9",
              color: "#475569",
              border: "none",
              borderRadius: "8px",
              fontWeight: "600",
              cursor: "pointer",
              fontSize: "0.88rem"
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting || !isReasonValid}
            style={{
              padding: "9px 20px",
              background: "#ef4444",
              color: "white",
              border: "none",
              borderRadius: "8px",
              fontWeight: "600",
              cursor: isSubmitting || !isReasonValid ? "not-allowed" : "pointer",
              opacity: isSubmitting || !isReasonValid ? 0.6 : 1,
              fontSize: "0.88rem"
            }}
          >
            {isSubmitting ? "Rejecting & Notifying..." : "Confirm Rejection"}
          </button>
        </div>
      </div>
    </div>
  );
}
