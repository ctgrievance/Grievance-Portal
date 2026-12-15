import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "../styles/Dashboard.css";
import AssignStaffPopup from "../components/AssignStaffPopup";
import ExportPreviewModal from "../components/ExportPreviewModal";
import GrievanceDetailsModal from "../components/GrievanceDetailsModal";

import AdminStudentRecords from "../components/AdminStudentRecords";
import StaffRecordsTab from "../components/StaffRecordsTab";
import RegisteredUsersView from "../components/RegisteredUsersView";
import StaffRoleManager from "../components/StaffRoleManager";
import useDepartmentPermissions from "../hooks/useDepartmentPermissions";
import ctLogo from "../assets/ct-logo.png";
import { ShieldIcon, DownloadIcon, DynamicSpinner, DynamicLoadingState } from "../components/Icons";
import { UserRoleBadge } from "../utils/userRoleHelper";
import ProfileHeaderButton from "../components/ProfileHeaderButton";
import DepartmentSwitcher from "../components/DepartmentSwitcher";
import DepartmentAdminNavbar from "../components/DepartmentAdminNavbar";
import ViewOnlyGrievanceBanner from "../components/ViewOnlyGrievanceBanner";
import ActionDropdown from "../components/ActionDropdown";
import DepartmentFilterBar from "../components/DepartmentFilterBar";
import DepartmentGrievanceList from "../components/DepartmentGrievanceList";
import InterDepartmentTracker from "../components/InterDepartmentTracker";
import DepartmentGrievanceSectionTabs from "../components/DepartmentGrievanceSectionTabs";
import { splitGrievancesByOrigin } from "../utils/grievanceClassification";

const formatDate = (dateString) => {
    if (!dateString) return "N/A";
    return new Date(dateString).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

// Date-only formatter for deadlines (no time)
const formatDateDateOnly = (dateString) => {
  if (!dateString) return "-";
  const options = { year: "numeric", month: "short", day: "numeric" };
  return new Date(dateString).toLocaleDateString("en-US", options);
};

// Deadline status helper: returns { label, color, isOverdue, badge }
const getDeadlineStatus = (deadlineDateStr, status) => {
  if (!deadlineDateStr) return { label: "-", color: "#64748b", isOverdue: false };
  if (status === "Resolved" || status === "Rejected") return { label: formatDateDateOnly(deadlineDateStr), color: "#64748b", isOverdue: false };
  const now = new Date();
  const deadline = new Date(deadlineDateStr);
  const hoursLeft = (deadline - now) / (1000 * 60 * 60);
  if (hoursLeft < 0) return { label: formatDateDateOnly(deadlineDateStr), color: "#dc2626", isOverdue: true, badge: "OVERDUE" };
  if (hoursLeft < 24) return { label: formatDateDateOnly(deadlineDateStr), color: "#d97706", isOverdue: false, badge: "DUE SOON" };
  return { label: formatDateDateOnly(deadlineDateStr), color: "#16a34a", isOverdue: false };
};


function TransportAdminDashboard() {
    const navigate = useNavigate();

    // LocalStorage Data
    const userId = localStorage.getItem("grievance_id")?.toUpperCase();
    const adminDept = localStorage.getItem("admin_department");

    const [activeTab, setActiveTab] = useState("grievances");
    const {
    allowStudentRecords,
    studentRecordsMode,
    allowStaffRecords,
    staffRecordsMode,
    allowRegisteredStudents,
    registeredStudentsMode,
    allowRegisteredStaff,
    registeredStaffMode,
    canResolveGrievances
  } = useDepartmentPermissions(adminDept);

    const [grievances, setGrievances] = useState([]);
    const [msg, setMsg] = useState("");
    const [statusType, setStatusType] = useState("");
    const [loading, setLoading] = useState(true);
    const [staffMap, setStaffMap] = useState({});
    const [grievanceSection, setGrievanceSection] = useState("direct"); // "direct" | "forwarded"

    // Filter States
    const [searchId, setSearchId] = useState("");
    const [searchStaffId, setSearchStaffId] = useState("");
    const [statusFilter, setStatusFilter] = useState("All");
    const [filterMonth, setFilterMonth] = useState("");

    // Popups State
    const [isAssignPopupOpen, setIsAssignPopupOpen] = useState(false);
    const [assignGrievanceId, setAssignGrievanceId] = useState(null);
    const [selectedGrievance, setSelectedGrievance] = useState(null);
    const [showExportModal, setShowExportModal] = useState(false);

    useEffect(() => {
        // Security Check
        if (adminDept !== "Transport") {
            console.warn("Wrong Department Access");
        }

        fetchGrievances();
        fetchStaffNames();
    }, [adminDept]);

    const fetchGrievances = async () => {
        try {
            setLoading(true);

            const category = encodeURIComponent("Transport");
            const url = `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/category/${category}`;

            const res = await fetch(url);
            if (!res.ok) throw new Error("Failed to fetch");

            const data = await res.json();
            setGrievances(data);
        } catch (err) {
            console.error(err);
            setMsg("Failed to load grievances");
            setStatusType("error");
        } finally {
            setLoading(false);
        }
    };

    // Fetch Staff List to Map IDs to Names
    const fetchStaffNames = async () => {
        try {
            const token = localStorage.getItem("grievance_token");
            const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin-staff/all`, {
                headers: { "Authorization": `Bearer ${token}` }
            });
            if (res.ok) {
                const data = await res.json();
                const map = {};
                data.forEach((staff) => { map[staff.id] = staff.fullName; });
                setStaffMap(map);
            }
        } catch (error) {
            console.error("Error fetching staff list:", error);
        }
    };

    const resolveGrievance = async (id) => {
        if (!window.confirm("Resolve this grievance?")) return;
        try {
            const targetId = id?._id || id;
            const token = localStorage.getItem("grievance_token");
      const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/update/${targetId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Bearer ${token}` } : {})
                },
                body: JSON.stringify({ status: "Resolved", resolvedBy: userId }),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || "Resolve failed");
            }
            setMsg("✅ Grievance resolved");
            setStatusType("success");
            fetchGrievances();
        } catch (err) {
            setMsg(err.message);
            setStatusType("error");
        }
    };

    const rejectGrievance = async (g) => {
        if (!window.confirm("Are you sure you want to REJECT this grievance?")) return;
        try {
            const token = localStorage.getItem("grievance_token");
            const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/update/${g._id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Bearer ${token}` } : {})
                },
                body: JSON.stringify({ status: "Rejected", resolvedBy: userId }),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || "Reject failed");
            }
            setMsg("✅ Grievance rejected"); setStatusType("success"); fetchGrievances();
        } catch (err) { setMsg(err.message); setStatusType("error"); }
    };

    const openAssignPopup = (id) => {
        const targetG = typeof id === "object" ? id : (selectedGrievance?._id === id ? selectedGrievance : grievances.find(g => g._id === id));
        if (targetG) {
            const targetDept = (targetG.currentCustodian?.department || targetG.category || "").trim().toLowerCase();
            if (targetDept && targetDept !== "transport" && !targetDept.includes("transport")) {
                alert(`❌ This grievance has been assigned to ${targetG.currentCustodian?.department || targetG.category}. You cannot assign faculty to it.`);
                return;
            }
        }
        setAssignGrievanceId(typeof id === "object" ? id._id : id);
        setIsAssignPopupOpen(true);
    };

    const handleAssignSuccess = (message, type) => {
        setMsg(message);
        setStatusType(type);
        fetchGrievances();
    };

    const handleLogout = () => {
        localStorage.clear();
        navigate("/");
    };



    const handleDeleteGrievance = async (id) => {
        if (!window.confirm("Are you sure you want to remove this grievance from your list?")) return;
        try {
            const token = localStorage.getItem("grievance_token");
            const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/hide/${id}`, {
                method: "PUT",
                headers: { "Authorization": `Bearer ${token}` }
            });
            if (res.ok) {
                setGrievances(prev => prev.filter(g => g._id !== id));
                setSelectedGrievance(null);
                setMsg("✅ Grievance removed from view.");
                setStatusType("success");
                setTimeout(() => setMsg(""), 3000);
            } else {
                throw new Error("Failed to delete.");
            }
        } catch (err) {
            console.error(err);
            alert("Error removing grievance.");
        }
    };

    // ✅ 2 SECTIONS: DIRECT GRIEVANCES vs FORWARDED GRIEVANCES
    const { directGrievances, forwardedGrievances, unassignedForwardedCount } = splitGrievancesByOrigin(grievances, "Transport");
    const currentSectionGrievances = grievanceSection === "forwarded" ? forwardedGrievances : directGrievances;

    // Filter Logic
    const filteredGrievances = currentSectionGrievances.filter((g) => {
        const q = (searchId || searchStaffId || "").toLowerCase().trim();
        const matchSearch = !q ||
            (g.userId || "").toLowerCase().includes(q) ||
            (g.name || "").toLowerCase().includes(q) ||
            (g.category || "").toLowerCase().includes(q) ||
            (g.assignedTo || "").toLowerCase().includes(q) ||
            (staffMap[g.assignedTo] || "").toLowerCase().includes(q) ||
            (g.subject || "").toLowerCase().includes(q) ||
            (g.description || "").toLowerCase().includes(q);

        const matchStatus = statusFilter === "All" || g.status === statusFilter;

        let matchMonth = true;
        if (filterMonth) {
            const gDate = new Date(g.createdAt);
            const [year, month] = filterMonth.split("-");
            matchMonth = gDate.getFullYear() === parseInt(year) && (gDate.getMonth() + 1) === parseInt(month);
        }

        return matchSearch && matchStatus && matchMonth;
    });

    const resetFilters = () => { setSearchId(""); setSearchStaffId(""); setStatusFilter("All"); setFilterMonth(""); };
    const handleOpenExportModal = () => setShowExportModal(true);

    const handleExportSelected = (selectedData, selectedColumns, customName) => {
        const token = localStorage.getItem("grievance_token");
        const dateStr = new Date().toISOString().split('T')[0];
        const rawName = (customName && customName.trim()) ? customName.trim() : `Transport_${grievanceSection}_Grievances`;
        const safeBase = rawName.replace(/[*?:/\\\[\]]/g, "").trim().replace(/\s+/g, "_") || "Transport_Grievances";
        const fileName = `${safeBase}_${dateStr}.xlsx`;
        const sheetName = rawName;

        fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/export-selected`, {
            method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ grievanceIds: selectedData.map((g) => g._id), columns: selectedColumns, sheetName, fileName }),
        }).then((res) => { if (!res.ok) throw new Error(); return res.blob(); })
            .then((blob) => {
                const url = window.URL.createObjectURL(blob); const a = document.createElement("a");
                a.href = url; a.download = fileName;
                document.body.appendChild(a); a.click(); a.remove();
                setMsg("Export successful!"); setStatusType("success"); setTimeout(() => setMsg(""), 3000);
            }).catch(() => alert("Excel export failed"));
    };
  const handleResolveExtension = async (grievanceId, action) => {
    try {
      const token = localStorage.getItem("grievance_token");
      const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/extension/resolve/${grievanceId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ action, adminId: userId })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || "Failed to resolve extension");
      }
      alert(`Extension ${action.toLowerCase()} successfully`);
      window.location.reload();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="dashboard-container">
            <header className="dashboard-header admin-dashboard-header">
        <div className="admin-header-brand-wrap">
          <img src={ctLogo} alt="CT University" className="admin-header-logo" />
          <div className="header-content">
            <h1>Transport Department</h1>
            <p className="admin-header-user-info">
              Welcome, <strong>{userId}</strong>
              <span className="admin-master-badge">
                <ShieldIcon width="12" height="12" /> Transport
              </span>
            </p>
          </div>
        </div>
        <div className="admin-header-actions">
          <ProfileHeaderButton />
          <DepartmentSwitcher currentDepartment="Transport" />
          <button className="logout-btn-header" onClick={handleLogout}>Logout</button>
        </div>
      </header>

            <DepartmentAdminNavbar 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        allowStudentRecords={allowStudentRecords}
        allowStaffRecords={allowStaffRecords}
        allowRegisteredStudents={allowRegisteredStudents}
        allowRegisteredStaff={allowRegisteredStaff}
        departmentName="Transport"
      />

            <main className="dashboard-body">
                {activeTab === "student_records" && <AdminStudentRecords isReadOnly={studentRecordsMode === "read"} />}
                {activeTab === "staff_records" && <StaffRecordsTab isReadOnly={staffRecordsMode === "read"} />}
                {activeTab === "registered_users" && (allowRegisteredStudents || allowRegisteredStaff) && (
                    <RegisteredUsersView
                        allowRegisteredStudents={allowRegisteredStudents}
                        allowRegisteredStaff={allowRegisteredStaff}
                    />
                )}
                {activeTab === "manage_staff" && <StaffRoleManager />}
                {activeTab === "inter_department" && (
                  <InterDepartmentTracker
                    departmentName="Transport"
                    staffMap={staffMap}
                    onSelectGrievance={setSelectedGrievance}
                    onRefresh={fetchGrievances}
                    canResolveGrievances={canResolveGrievances}
                  />
                )}
                {activeTab === "grievances" && (
                    <div className="card">
                        <ViewOnlyGrievanceBanner isVisible={!canResolveGrievances} departmentName="Transport" />
                        <DepartmentGrievanceSectionTabs
                            grievanceSection={grievanceSection}
                            setGrievanceSection={setGrievanceSection}
                            directCount={directGrievances.length}
                            forwardedCount={forwardedGrievances.length}
                            unassignedForwardedCount={unassignedForwardedCount}
                            departmentName="Transport"
                            onTabChange={() => resetFilters()}
                        />

                        {msg && <div className={`alert-box ${statusType}`}>{msg}</div>}

                        {/* ✅ MODERN RESPONSIVE FILTER BAR */}
                        <DepartmentFilterBar
                            searchId={searchId}
                            setSearchId={setSearchId}
                            searchStaffId={searchStaffId}
                            setSearchStaffId={setSearchStaffId}
                            statusFilter={statusFilter}
                            setStatusFilter={setStatusFilter}
                            filterMonth={filterMonth}
                            setFilterMonth={setFilterMonth}
                            onReset={resetFilters}
                            onExport={handleOpenExportModal}
                        />

                        {loading ? (
                            <DynamicLoadingState text="Loading grievances..." minHeight="160px" />
                        ) : filteredGrievances.length === 0 ? (
                            <div className="empty-state">
                                <p>
                                    {currentSectionGrievances.length === 0
                                        ? (grievanceSection === "forwarded"
                                            ? "No forwarded grievances received from other departments."
                                            : "No direct grievances received yet.")
                                        : "No grievances match your filters."}
                                </p>
                            </div>
                        ) : (
                            <DepartmentGrievanceList
                                grievances={filteredGrievances}
                                staffMap={staffMap}
                                setSelectedGrievance={setSelectedGrievance}
                                openAssignPopup={canResolveGrievances ? openAssignPopup : undefined}
                                onResolve={canResolveGrievances ? resolveGrievance : undefined}
                                onReject={canResolveGrievances ? rejectGrievance : undefined}
                                getDeadlineStatus={getDeadlineStatus}
                                formatDate={formatDate}
                                isForwardedSection={grievanceSection === "forwarded"}
                                currentDepartment="Transport"
                                canResolveGrievances={canResolveGrievances}
                            />
                        )}
                    </div>
                )}
            </main>

            {/* Details Modal */}
            {selectedGrievance && (
                <GrievanceDetailsModal
                    grievance={selectedGrievance}
                    staffMap={staffMap}
                    canTransfer={canResolveGrievances}
                    canResolveGrievances={canResolveGrievances}
                    onClose={() => setSelectedGrievance(null)}
                    onDelete={canResolveGrievances ? handleDeleteGrievance : undefined}
                    onResolveExtension={canResolveGrievances ? handleResolveExtension : undefined}
                    onAssign={canResolveGrievances ? openAssignPopup : undefined}
                    onTransferred={() => {
                        fetchGrievances();
                        setSelectedGrievance(null);
                    }}
                />
            )}

            <AssignStaffPopup
                isOpen={isAssignPopupOpen}
                onClose={() => setIsAssignPopupOpen(false)}
                department="Transport"
                grievanceId={assignGrievanceId}
                adminId={userId}
                onAssigned={handleAssignSuccess}
            />
            <ExportPreviewModal isOpen={showExportModal} onClose={() => setShowExportModal(false)} grievances={filteredGrievances} staffMap={staffMap} onExport={handleExportSelected} />

            {/* Smooth Interactions */}
            <style>{`
        .dashboard-container { animation: fadeIn 0.4s ease-out; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }

        /* Smooth Transitions */
        .card, .navbar, input, select, textarea, button, .action-btn, .submit-btn, .logout-btn-header {
          transition: all 0.3s cubic-bezier(0.25, 0.8, 0.25, 1) !important;
        }

        /* Hover Effects */
        .card:hover { box-shadow: 0 15px 30px rgba(0,0,0,0.1) !important; }
        
        button:hover, .action-btn:hover, .submit-btn:hover, .logout-btn-header:hover {
          transform: translateY(-2px);
          box-shadow: 0 5px 15px rgba(0,0,0,0.1);
        }
        button:active, .action-btn:active { transform: scale(0.95); }

        /* Reject Button Style */
        .reject-btn { background-color: #fef2f2; color: #dc2626; border: 1px solid #fee2e2; }
        .reject-btn:hover {
          background-color: #dc2626; color: white; border-color: #dc2626;
          transform: translateY(-1px);
          box-shadow: 0 2px 4px rgba(220, 38, 38, 0.2);
        }

        /* Inputs */
        input:focus, select:focus, textarea:focus {
          transform: scale(1.01);
          border-color: #2563eb !important;
          box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.1) !important;
        }

        /* Table */
        tr { transition: background-color 0.2s ease; }
        tr:hover { background-color: #f8fafc !important; }
      `}</style>
        </div>
    );
}

export default TransportAdminDashboard;
