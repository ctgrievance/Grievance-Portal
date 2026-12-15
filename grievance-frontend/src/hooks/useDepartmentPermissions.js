import { useState, useEffect, useCallback } from "react";
import { getSocket } from "../services/socket";
import { getStoredDeptAdminAccessMode } from "../utils/departmentAdminAccess";

export const useDepartmentPermissions = (deptName) => {
  const initialMode = getStoredDeptAdminAccessMode(deptName);

  const [permissions, setPermissions] = useState({
    allowStudentRecords: false,
    studentRecordsMode: "write",
    allowStaffRecords: false,
    staffRecordsMode: "write",
    allowRegisteredStudents: false,
    registeredStudentsMode: "write",
    allowRegisteredStaff: false,
    registeredStaffMode: "write",
    grievanceAccessMode: initialMode,
    canResolveGrievances: initialMode !== "view_only",
    loading: true,
  });

  const fetchPermissions = useCallback(async (isMountedRef) => {
    if (!deptName) {
      if (!isMountedRef || isMountedRef.current) {
        setPermissions({
          allowStudentRecords: false,
          studentRecordsMode: "write",
          allowStaffRecords: false,
          staffRecordsMode: "write",
          allowRegisteredStudents: false,
          registeredStudentsMode: "write",
          allowRegisteredStaff: false,
          registeredStaffMode: "write",
          grievanceAccessMode: "resolve",
          canResolveGrievances: true,
          loading: false,
        });
      }
      return;
    }

    const fallbackMode = getStoredDeptAdminAccessMode(deptName);
    try {
      const token = localStorage.getItem("grievance_token");
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/departments/permissions/${encodeURIComponent(deptName)}`,
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
      );
      if (res.ok) {
        const data = await res.json();
        const mode = data.grievanceAccessMode === "view_only" ? "view_only" : "resolve";
        const canResolve =
          data.canResolveGrievances !== undefined
            ? Boolean(data.canResolveGrievances)
            : mode !== "view_only";
        if (!isMountedRef || isMountedRef.current) {
          setPermissions({
            allowStudentRecords: !!data.allowStudentRecords,
            studentRecordsMode: data.studentRecordsMode || "write",
            allowStaffRecords: !!data.allowStaffRecords,
            staffRecordsMode: data.staffRecordsMode || "write",
            allowRegisteredStudents: !!data.allowRegisteredStudents,
            registeredStudentsMode: data.registeredStudentsMode || "write",
            allowRegisteredStaff: !!data.allowRegisteredStaff,
            registeredStaffMode: data.registeredStaffMode || "write",
            grievanceAccessMode: mode,
            canResolveGrievances: canResolve,
            loading: false,
          });
        }
        return;
      }
    } catch (err) {
      console.warn("Could not fetch department permissions:", err);
    }

    // Graceful fallback if offline or request fails
    if (!isMountedRef || isMountedRef.current) {
      setPermissions({
        allowStudentRecords: false,
        studentRecordsMode: "write",
        allowStaffRecords: false,
        staffRecordsMode: "write",
        allowRegisteredStudents: false,
        registeredStudentsMode: "write",
        allowRegisteredStaff: false,
        registeredStaffMode: "write",
        grievanceAccessMode: fallbackMode,
        canResolveGrievances: fallbackMode !== "view_only",
        loading: false,
      });
    }
  }, [deptName]);

  useEffect(() => {
    const isMountedRef = { current: true };
    fetchPermissions(isMountedRef);

    const socket = getSocket();
    const handleLiveUpdate = () => {
      fetchPermissions(isMountedRef);
    };
    if (socket) {
      socket.on("departments:updated", handleLiveUpdate);
      socket.on("staff:updated", handleLiveUpdate);
    }

    return () => {
      isMountedRef.current = false;
      if (socket) {
        socket.off("departments:updated", handleLiveUpdate);
        socket.off("staff:updated", handleLiveUpdate);
      }
    };
  }, [fetchPermissions]);

  return permissions;
};

export default useDepartmentPermissions;
