import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import Verifications from "./Verifications";

describe("Verifications", () => {
  test("displays 36h auto-resolve countdown for active Verification grievances", () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const expiredProposed = new Date(Date.now() - 40 * 60 * 60 * 1000).toISOString();
    const onOpenModal = jest.fn();

    render(
      <Verifications
        history={[
          {
            _id: "v1",
            status: "Verification",
            category: "Accounts",
            message: "Fee receipt discrepancy needs verification",
            resolutionRemarks: "Updated receipt in ERP",
            resolutionProposedAt: twoHoursAgo,
            createdAt: twoHoursAgo,
          },
          {
            _id: "v2",
            status: "Verification",
            category: "Examination",
            message: "Marksheet correction pending approval",
            resolutionRemarks: "Marks updated",
            resolutionProposedAt: expiredProposed,
            createdAt: expiredProposed,
          },
          {
            _id: "r1",
            status: "Resolved",
            category: "Transport",
            message: "Already closed",
            createdAt: twoHoursAgo,
          },
        ]}
        onOpenModal={onOpenModal}
      />
    );

    expect(screen.getByText(/Action Required \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Auto-resolves in 33h|Auto-resolves in 34h/i)).toBeInTheDocument();
    expect(screen.getByText(/Verification window elapsed — auto-resolving shortly/i)).toBeInTheDocument();

    const buttons = screen.getAllByRole("button", { name: /Review & Verify/i });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    expect(onOpenModal).toHaveBeenCalledTimes(1);
  });
});
