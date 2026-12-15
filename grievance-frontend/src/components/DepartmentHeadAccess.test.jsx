import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import DepartmentGrievanceList from "./DepartmentGrievanceList";
import TransferredActionDropdown from "./TransferredActionDropdown";
import GrievanceDetailsModal from "./GrievanceDetailsModal";
import {
  getDeptAdminAccessMode,
  canResolveDepartmentGrievances,
  getStoredDeptAdminAccessMode,
} from "../utils/departmentAdminAccess";

describe("departmentAdminAccess helpers", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("resolves independent per-(admin, department) access modes", () => {
    const admin = {
      id: "31001",
      isDeptAdmin: true,
      isMasterAdmin: false,
      adminDepartments: ["Accounts", "HR"],
      adminDepartmentPermissions: [
        { department: "Accounts", accessMode: "view_only" },
        { department: "HR", accessMode: "resolve" },
      ],
    };

    expect(getDeptAdminAccessMode(admin, "Accounts")).toBe("view_only");
    expect(getDeptAdminAccessMode(admin, "HR")).toBe("resolve");
    expect(canResolveDepartmentGrievances(admin, "Accounts")).toBe(false);
    expect(canResolveDepartmentGrievances(admin, "HR")).toBe(true);
  });

  test("getStoredDeptAdminAccessMode reads per-department permissions from localStorage", () => {
    localStorage.setItem("grievance_id", "31001");
    localStorage.setItem("grievance_role", "admin");
    localStorage.setItem("is_dept_admin", "true");
    localStorage.setItem(
      "admin_department_permissions",
      JSON.stringify([
        { department: "Accounts", accessMode: "view_only" },
        { department: "HR", accessMode: "resolve" },
      ])
    );

    expect(getStoredDeptAdminAccessMode("Accounts")).toBe("view_only");
    expect(getStoredDeptAdminAccessMode("HR")).toBe("resolve");
  });
});

describe("View-Only Department Head UI restrictions", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const sampleGrievance = {
    _id: "67aabbccddeeff0011223344",
    userId: "24100101",
    name: "Student One",
    category: "Accounts",
    message: "Fee receipt discrepancy",
    status: "Pending",
    createdAt: "2026-12-10T10:00:00Z",
    currentCustodian: { department: "Accounts", staffId: null, role: "admin" },
    transferHistory: [],
    extensionRequest: {
      status: "Pending",
      requestedDate: "2026-12-22T00:00:00Z",
      reason: "Awaiting ledger audit",
    },
  };

  test("DepartmentGrievanceList hides Assign, Resolve, Reject when canResolveGrievances=false", () => {
    render(
      <DepartmentGrievanceList
        grievances={[sampleGrievance]}
        staffMap={{}}
        setSelectedGrievance={jest.fn()}
        openAssignPopup={jest.fn()}
        onResolve={jest.fn()}
        onReject={jest.fn()}
        currentDepartment="Accounts"
        canResolveGrievances={false}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /actions/i }));
    expect(screen.getByRole("button", { name: /view details/i })).toBeInTheDocument();
    expect(screen.getByText(/view only access/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^assign$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^resolve$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^reject$/i })).not.toBeInTheDocument();
  });

  test("TransferredActionDropdown omits Resolve/Reject/Forward but keeps View Details & Chat when View Only", () => {
    render(
      <TransferredActionDropdown
        grievance={sampleGrievance}
        mode="admin"
        currentUserId="31001"
        currentDepartment="Accounts"
        onViewDetails={jest.fn()}
        onResolve={jest.fn()}
        onReject={jest.fn()}
        onForward={jest.fn()}
        onChat={jest.fn()}
        canResolveGrievances={false}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /actions/i }));
    expect(screen.getByRole("button", { name: /view details/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /chat/i })).toBeInTheDocument();
    expect(screen.getByText(/view only access/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^resolve$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^reject$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^forward$/i })).not.toBeInTheDocument();
  });

  test("GrievanceDetailsModal hides mutation buttons while keeping Chat open in View-Only mode", () => {
    localStorage.setItem("grievance_id", "31001");
    localStorage.setItem("grievance_role", "admin");
    localStorage.setItem("is_dept_admin", "true");
    localStorage.setItem("admin_department", "Accounts");

    render(
      <GrievanceDetailsModal
        grievance={sampleGrievance}
        staffMap={{}}
        canTransfer={true}
        canResolveGrievances={false}
        onClose={jest.fn()}
        onDelete={jest.fn()}
        onResolveExtension={jest.fn()}
        onReject={jest.fn()}
        onAssign={jest.fn()}
        onOpenChat={jest.fn()}
      />
    );

    expect(screen.getByText(/view-only grievance access/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /chat with submitter/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /assign faculty/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /forward to department/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /approve extension/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /reject extension/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /remove from view/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /reject grievance/i })).not.toBeInTheDocument();
  });
});
