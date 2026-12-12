import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import TransferredActionDropdown from "./TransferredActionDropdown";
import RejectGrievanceModal from "./RejectGrievanceModal";
import { getTransferredActionPermissions } from "../utils/grievanceClassification";

describe("getTransferredActionPermissions", () => {
  test("staff mode enables Resolve, Reject, Forward when assigned to current user and active", () => {
    const grievance = {
      _id: "g1",
      status: "Assigned",
      assignedTo: "17284",
      category: "Examination",
      currentCustodian: { department: "Examination", staffId: "17284" },
      transferHistory: [],
    };

    const perms = getTransferredActionPermissions({
      grievance,
      mode: "staff",
      currentUserId: "17284",
      currentDepartment: "Examination",
    });

    expect(perms.isHeldByCurrentOwner).toBe(true);
    expect(perms.canResolve).toBe(true);
    expect(perms.canReject).toBe(true);
    expect(perms.canForward).toBe(true);
  });

  test("staff mode blocks Forward if current user already forwarded once", () => {
    const grievance = {
      _id: "g2",
      status: "Assigned",
      assignedTo: "17284",
      category: "Examination",
      transferHistory: [{ transferredBy: "17284" }],
    };

    const perms = getTransferredActionPermissions({
      grievance,
      mode: "staff",
      currentUserId: "17284",
      currentDepartment: "Examination",
    });

    expect(perms.isHeldByCurrentOwner).toBe(true);
    expect(perms.canResolve).toBe(true);
    expect(perms.canReject).toBe(true);
    expect(perms.canForward).toBe(false);
    expect(perms.forwardBlockedReason).toMatch(/already forwarded/i);
  });

  test("staff mode locks actions when held by another staff/department", () => {
    const grievance = {
      _id: "g3",
      status: "Pending",
      assignedTo: null,
      category: "Accounts",
      currentCustodian: { department: "Accounts", staffId: null },
      transferHistory: [{ transferredBy: "17284", toDepartment: "Accounts" }],
    };

    const perms = getTransferredActionPermissions({
      grievance,
      mode: "staff",
      currentUserId: "17284",
      currentDepartment: "Examination",
    });

    expect(perms.isHeldByCurrentOwner).toBe(false);
    expect(perms.canResolve).toBe(false);
    expect(perms.canReject).toBe(false);
    expect(perms.canForward).toBe(false);
    expect(perms.lockLabel).toBe("Held by Accounts");
  });

  test("admin mode enables Resolve and Reject for department-held grievance and allows Forward only when unassigned", () => {
    const unassignedHeld = {
      _id: "g4",
      status: "Pending",
      assignedTo: null,
      category: "School of Design and innovation",
      currentCustodian: { department: "School of Design & Innovation" },
      transferHistory: [],
    };

    const unassignedPerms = getTransferredActionPermissions({
      grievance: unassignedHeld,
      mode: "admin",
      currentUserId: "26150",
      currentDepartment: "School of Design and Innovation",
    });

    expect(unassignedPerms.isHeldByCurrentOwner).toBe(true);
    expect(unassignedPerms.canResolve).toBe(true);
    expect(unassignedPerms.canReject).toBe(true);
    expect(unassignedPerms.canForward).toBe(true);

    const assignedHeld = {
      ...unassignedHeld,
      status: "Assigned",
      assignedTo: "99999",
    };

    const assignedPerms = getTransferredActionPermissions({
      grievance: assignedHeld,
      mode: "admin",
      currentUserId: "26150",
      currentDepartment: "School of Design and Innovation",
    });

    expect(assignedPerms.isHeldByCurrentOwner).toBe(true);
    expect(assignedPerms.canResolve).toBe(true);
    expect(assignedPerms.canReject).toBe(true);
    expect(assignedPerms.canForward).toBe(false);
  });

  test("disables Resolve, Reject, Forward when grievance is Resolved or Rejected", () => {
    const resolved = {
      _id: "g5",
      status: "Resolved",
      assignedTo: "17284",
      category: "Examination",
    };

    const perms = getTransferredActionPermissions({
      grievance: resolved,
      mode: "staff",
      currentUserId: "17284",
      currentDepartment: "Examination",
    });

    expect(perms.isHeldByCurrentOwner).toBe(true);
    expect(perms.isClosed).toBe(true);
    expect(perms.canResolve).toBe(false);
    expect(perms.canReject).toBe(false);
    expect(perms.canForward).toBe(false);
  });
});

describe("TransferredActionDropdown", () => {
  test("renders Actions ▼ button and triggers View, Resolve, Reject, Forward, Chat when held by current staff", () => {
    const grievance = {
      _id: "g10",
      status: "Assigned",
      assignedTo: "17284",
      category: "Examination",
    };
    const onViewDetails = jest.fn();
    const onResolve = jest.fn();
    const onReject = jest.fn();
    const onForward = jest.fn();
    const onChat = jest.fn();

    render(
      <TransferredActionDropdown
        grievance={grievance}
        mode="staff"
        currentUserId="17284"
        currentDepartment="Examination"
        onViewDetails={onViewDetails}
        onResolve={onResolve}
        onReject={onReject}
        onForward={onForward}
        onChat={onChat}
        hasUnread={true}
      />
    );

    const toggle = screen.getByRole("button", { name: /Actions ▼/i });
    expect(within(toggle).getByRole("status", { name: "Unread messages" })).toBeInTheDocument();
    fireEvent.click(toggle);

    fireEvent.click(screen.getByRole("button", { name: "View Details" }));
    expect(onViewDetails).toHaveBeenCalledWith(grievance);

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    expect(onResolve).toHaveBeenCalledWith(grievance);

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledWith(grievance);

    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    expect(onForward).toHaveBeenCalledWith(grievance);

    fireEvent.click(toggle);
    const chatBtn = screen.getByRole("button", { name: /Chat/i });
    expect(within(chatBtn).getByRole("status", { name: "Unread messages" })).toBeInTheDocument();
    fireEvent.click(chatBtn);
    expect(onChat).toHaveBeenCalledWith(grievance);
  });

  test("shows View Journey and Held-by lock notice when held by another department", () => {
    const grievance = {
      _id: "g11",
      status: "Pending",
      category: "Accounts",
      currentCustodian: { department: "Accounts" },
    };
    const onViewDetails = jest.fn();
    const onResolve = jest.fn();

    render(
      <TransferredActionDropdown
        grievance={grievance}
        mode="admin"
        currentUserId="26150"
        currentDepartment="School of Engineering and Technology"
        viewLabel="View Journey"
        onViewDetails={onViewDetails}
        onResolve={onResolve}
        onReject={jest.fn()}
        onForward={jest.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Actions ▼/i }));

    expect(screen.getByRole("button", { name: "View Journey" })).toBeInTheDocument();
    expect(screen.getByText("Held by Accounts")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resolve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Forward" })).not.toBeInTheDocument();
  });
});

describe("RejectGrievanceModal", () => {
  test("requires at least 5 characters before enabling Confirm Rejection", () => {
    const onSubmit = jest.fn();
    const setRejectionReason = jest.fn();
    const grievance = { _id: "6afa9935358d9ff571ae9878", name: "Manul Sahu", category: "Examination" };

    const { rerender } = render(
      <RejectGrievanceModal
        grievance={grievance}
        rejectionReason="abc"
        setRejectionReason={setRejectionReason}
        onClose={jest.fn()}
        onSubmit={onSubmit}
      />
    );

    const confirmBtn = screen.getByRole("button", { name: "Confirm Rejection" });
    expect(confirmBtn).toBeDisabled();

    rerender(
      <RejectGrievanceModal
        grievance={grievance}
        rejectionReason="Duplicate grievance submitted"
        setRejectionReason={setRejectionReason}
        onClose={jest.fn()}
        onSubmit={onSubmit}
      />
    );

    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
