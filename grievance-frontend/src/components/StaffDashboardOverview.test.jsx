import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import StaffDashboardOverview from "./StaffDashboardOverview";

describe("StaffDashboardOverview", () => {
  const sampleAssigned = [
    {
      _id: "g1",
      name: "Manul Sahu",
      userId: "72411681",
      userType: "student",
      category: "Examination",
      message: "Mark sheet issue",
      status: "Assigned",
      assignedTo: "17284",
      deadlineDate: "2020-01-01T00:00:00.000Z", // overdue
      createdAt: "2026-11-16T00:00:00.000Z"
    },
    {
      _id: "g2",
      name: "Riya Verma",
      userId: "72411682",
      userType: "student",
      category: "Examination",
      message: "Degree verification",
      status: "Resolved",
      assignedTo: "17284",
      createdAt: "2026-11-18T00:00:00.000Z"
    }
  ];

  const sampleMine = [
    {
      _id: "m1",
      category: "HR",
      message: "Leave balance correction",
      status: "Pending",
      createdAt: "2026-12-01T00:00:00.000Z"
    }
  ];

  const sampleTransferred = [
    {
      _id: "t1",
      userId: "72411699",
      category: "Accounts",
      status: "Pending",
      currentCustodian: { department: "Accounts", staffName: "Accounts Admin" },
      updatedAt: "2026-12-05T00:00:00.000Z"
    }
  ];

  test("renders KPI summary cards, assigned quick view, recent lists, and triggers tab switch & Actions ▼", () => {
    const onSelectGrievance = jest.fn();
    const onSwitchTab = jest.fn();
    const onResolve = jest.fn();
    const onChat = jest.fn();

    render(
      <StaffDashboardOverview
        assignedGrievances={sampleAssigned}
        myGrievances={sampleMine}
        transferredGrievances={sampleTransferred}
        poolGrievances={[{ _id: "p1" }]}
        showPoolCard={true}
        hasAssignedTab={true}
        ratingData={{ averageRating: 4.5, totalRatings: 2 }}
        staffMap={{ "17284": "Harjot Singh" }}
        currentUserId="17284"
        currentDepartment="Examination"
        onSelectGrievance={onSelectGrievance}
        onSwitchTab={onSwitchTab}
        onResolve={onResolve}
        onReject={jest.fn()}
        onForward={jest.fn()}
        onChat={onChat}
        unreadMap={{ g1: true }}
      />
    );

    expect(screen.getByText("Staff Overview Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Assigned to Me")).toBeInTheDocument();
    expect(screen.getByText("1 active • 1 overdue")).toBeInTheDocument();
    expect(screen.getByText("Resolved Tasks")).toBeInTheDocument();
    expect(screen.getByText("Pool Accept Queue")).toBeInTheDocument();
    expect(screen.getByText("4.5 / 5")).toBeInTheDocument();
    expect(screen.getByText("Assigned Grievances (2)")).toBeInTheDocument();

    // Clicking "Open All Assigned Tasks →" switches to assigned tab
    fireEvent.click(screen.getByRole("button", { name: /Open All Assigned Tasks/i }));
    expect(onSwitchTab).toHaveBeenCalledWith("assigned");

    // Clicking Actions ▼ on active assigned grievance triggers Resolve from the dropdown menu
    const actionToggles = screen.getAllByRole("button", { name: /Actions ▼/i });
    fireEvent.click(actionToggles[0]);
    const dropdownResolveBtn = screen
      .getAllByRole("button", { name: "Resolve" })
      .find((btn) => btn.classList.contains("action-dropdown-item"));
    expect(dropdownResolveBtn).toBeTruthy();
    fireEvent.click(dropdownResolveBtn);
    expect(onResolve).toHaveBeenCalledWith(sampleAssigned[0]);

    // Clicking Actions ▼ also exposes Chat and triggers onChat
    fireEvent.click(actionToggles[0]);
    const dropdownChatBtn = screen
      .getAllByRole("button", { name: "Chat" })
      .find((btn) => btn.classList.contains("action-dropdown-item"));
    expect(dropdownChatBtn).toBeTruthy();
    fireEvent.click(dropdownChatBtn);
    expect(onChat).toHaveBeenCalledWith(sampleAssigned[0]);
  });

  test("hides Pool Accept Queue card when showPoolCard is false (general StaffDashboard)", () => {
    render(
      <StaffDashboardOverview
        assignedGrievances={[]}
        myGrievances={[]}
        transferredGrievances={[]}
        showPoolCard={false}
        hasAssignedTab={false}
        currentUserId="17284"
      />
    );

    expect(screen.queryByText("Pool Accept Queue")).not.toBeInTheDocument();
    expect(screen.getByText("No grievances are currently assigned to you.")).toBeInTheDocument();
  });
});
