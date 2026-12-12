import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import "../styles/Dashboard.css";
// ChatPopup Import
import ChatPopup from "../components/ChatPopup";
import ChatNotificationToast from "../components/ChatNotificationToast";
import { connectSocketUser } from "../services/socket";
import { playNotificationSound } from "../utils/soundAlert";
import Verifications from "../components/Verifications";
import StudentNavbar from "../components/StudentNavbar";
import StudentServiceGrid from "../components/StudentServiceGrid";
import SubmissionLimitBanner from "../components/SubmissionLimitBanner";
import MaintenanceNoticeBanner from "../components/MaintenanceNoticeBanner";
import ProfileHeaderButton from "../components/ProfileHeaderButton";
import ctLogo from "../assets/ct-logo.png";
import {
  BellIcon, GraduationCapIcon, ChartBarIcon, ClockIcon, CheckCircleIcon,
  PaperclipIcon, TrashIcon, MessageCircleIcon, DynamicSpinner, DynamicLoadingState
} from "../components/Icons";


// ✅ HELPER FUNCTION
const formatDate = (dateString) => {
  if (!dateString) return "N/A";
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric", month: "short", day: "numeric"
  });
};

const computeHistoryStats = (items = []) => {
  const total = items.length;
  const resolved = items.filter((g) => g.status === "Resolved").length;
  const rejected = items.filter((g) => g.status === "Rejected").length;
  return { total, resolved, rejected, pending: total - resolved - rejected };
};

function StudentDashboard() {
  const navigate = useNavigate();
  const userId = localStorage.getItem("grievance_id");
  const role = localStorage.getItem("grievance_role");

  // ✅ STATE FOR POPUP & DATA
  const [selectedGrievance, setSelectedGrievance] = useState(null);
  const [history, setHistory] = useState([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, resolved: 0, rejected: 0 });
  const [msg, setMsg] = useState("");
  const [statusType, setStatusType] = useState(""); // success | error
  const [loading, setLoading] = useState(true);


  const handleDeleteGrievance = async (id) => {
    if (!window.confirm("Are you sure you want to remove this grievance from your list?")) return;
    try {
      const token = localStorage.getItem("grievance_token");
      const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/hide/${id}`, {
        method: "PUT",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        setHistory(prev => prev.filter(g => g._id !== id));
        setSelectedGrievance(null);
        setMsg("Grievance removed from view.");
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

  // ✅ User Details State
  const [studentName, setStudentName] = useState("");
  const [studentDept, setStudentDept] = useState(""); // 🔥 Department State Added
  const [departments, setDepartments] = useState([]); // Services Grid Departments
  const [staffMap, setStaffMap] = useState({}); // ✅ Store Staff Names for "Assigned To"

  // Chat State
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatGrievanceId, setChatGrievanceId] = useState(null);

  // --- NOTIFICATION STATE ---
  const [unreadMap, setUnreadMap] = useState({});
  const [chatNotification, setChatNotification] = useState(null);
  const [toast, setToast] = useState({ show: false, message: "" });

  // ✅ FILTER STATES
  const [searchStaffId, setSearchStaffId] = useState("");
  const [filterStatus, setFilterStatus] = useState("All");
  const [isVerificationPopupOpen, setIsVerificationPopupOpen] = useState(false);
  const [filterDepartment, setFilterDepartment] = useState("All");

  const [filterMonth, setFilterMonth] = useState("");

  const [activeTab, setActiveTab] = useState("activity"); // 'activity' | 'verifications'
  // ⭐ Rating State
  const [ratingStars, setRatingStars] = useState(0);
  const [ratingFeedback, setRatingFeedback] = useState("");
  const [ratingSubmitting, setRatingSubmitting] = useState(false);

  useEffect(() => {
    if (selectedGrievance) {
      setRatingStars(0);
      setRatingFeedback("");
    }
  }, [selectedGrievance]);

  useEffect(() => {
    if (!role || role !== "student") navigate("/");
  }, [role, navigate]);

  // Fetch Data
  useEffect(() => {
    const fetchData = async () => {
      try {
        // 1. User Info Fetch
        const userRes = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/auth/user/${userId}`);
        const userData = await userRes.json();

        if (userRes.ok) {
          setStudentName(userData.fullName);
          // ✅ Ab server se 'department' / 'school' sahi aa raha hai
          setStudentDept(userData.school || userData.department || userData.program || "");
        }

        // 2. Grievance History
        const histRes = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/user/${userId}`);
        const histData = await histRes.json();

        if (histRes.ok) {
          setHistory(histData);
          setStats(computeHistoryStats(histData));
        }

        // 3. Departments for Service Grid
        const deptRes = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/departments`);
        if (deptRes.ok) {
          const deptData = await deptRes.json();
          if (Array.isArray(deptData)) {
            const studentDepts = deptData.filter(
              (d) => d.targetAudience === "both" || d.targetAudience === "student" || !d.targetAudience
            );
            setDepartments(studentDepts);
          }
        }
      } catch (err) {
        console.error("Error fetching data:", err);
      } finally {
        setLoading(false);
      }
    };

    if (userId) fetchData();
    fetchStaffNames(); // ✅ Fetch staff list
  }, [userId]);

  // ✅ Fetch Staff List to Map IDs to Names
  const fetchStaffNames = async () => {
    try {
      const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/admin-staff/all`);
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

  // --- REAL-TIME SOCKET CHAT & NOTIFICATIONS ---
  useEffect(() => {
    if (!userId) return;

    // Connect socket and join student's room
    const socket = connectSocketUser(userId);

    const handleChatNotification = (notif) => {
      if (!notif) return;

      const isMyGrievance = history.some(g => String(g._id) === String(notif.grievanceId)) ||
        (notif.studentId && notif.studentId.toUpperCase() === userId.toUpperCase());

      const isFromStaffOrAdmin = notif.senderId !== userId && notif.senderRole !== "student";

      if (isMyGrievance && isFromStaffOrAdmin) {
        if (!isChatOpen || chatGrievanceId !== notif.grievanceId) {
          setUnreadMap((prev) => ({ ...prev, [notif.grievanceId]: true }));
          setChatNotification(notif);
          playNotificationSound();
        }
      }
    };

    const handleGrievanceUpdated = async (payload) => {
      if (!payload) return;
      const matchesUser =
        payload.userId && String(payload.userId).toUpperCase() === userId.toUpperCase();
      const matchesHistory = history.some(
        (g) => String(g._id) === String(payload.grievanceId)
      );
      if (!matchesUser && !matchesHistory) return;

      try {
        const histRes = await fetch(
          `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/user/${userId}`
        );
        if (!histRes.ok) return;
        const histData = await histRes.json();
        setHistory(histData);
        setStats(computeHistoryStats(histData));
        if (selectedGrievance) {
          const fresh = histData.find((g) => String(g._id) === String(selectedGrievance._id));
          if (fresh) setSelectedGrievance(fresh);
        }
      } catch (err) {
        console.warn("Failed to refresh grievances on socket update:", err);
      }
    };

    socket.on("chat_notification", handleChatNotification);
    socket.on("global_chat_notification", handleChatNotification);
    socket.on("grievance:updated", handleGrievanceUpdated);

    return () => {
      socket.off("chat_notification", handleChatNotification);
      socket.off("global_chat_notification", handleChatNotification);
      socket.off("grievance:updated", handleGrievanceUpdated);
    };
  }, [userId, history, isChatOpen, chatGrievanceId, selectedGrievance]);

  // Initial check for unread messages on load
  useEffect(() => {
    if (!userId || history.length === 0) return;

    let isMounted = true;
    const checkInitialUnread = async () => {
      const initialMap = {};
      await Promise.all(history.map(async (g) => {
        try {
          const res = await fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/chat/${g._id}`);
          if (res.ok) {
            const msgs = await res.json();
            if (msgs.length > 0) {
              const lastMsg = msgs[msgs.length - 1];
              const isStaffSender = (lastMsg.senderRole !== "student" && lastMsg.senderId !== userId);
              if (isStaffSender) {
                initialMap[g._id] = true;
              }
            }
          }
        } catch (err) {
          // ignore
        }
      }));

      if (isMounted) {
        setUnreadMap(prev => ({ ...prev, ...initialMap }));
      }
    };

    checkInitialUnread();
    return () => { isMounted = false; };
  }, [history.length, userId]);

  const openChat = (gId) => {
    const grievance = history.find((item) => item._id === gId);
    if (grievance && (!grievance.assignedTo || grievance.status === "Pending")) {
      return;
    }
    setChatGrievanceId(gId);
    setIsChatOpen(true);
    // Remove red dot immediately
    setUnreadMap(prev => ({ ...prev, [gId]: false }));
    setChatNotification(prev => (prev && prev.grievanceId === gId ? null : prev));
  };

  const handleLogout = () => {
    localStorage.clear();
    navigate("/");
  };

  // ✅ FILTER LOGIC
  const filteredHistory = history.filter((g) => {
    const searchLower = (searchStaffId || "").toLowerCase().trim();
    const matchSearch = !searchLower ||
      (g.assignedTo || "").toLowerCase().includes(searchLower) ||
      (staffMap[g.assignedTo] || "").toLowerCase().includes(searchLower) ||
      (g.category || g.school || "").toLowerCase().includes(searchLower) ||
      (g.message || "").toLowerCase().includes(searchLower) ||
      (g._id || "").toLowerCase().includes(searchLower);

    const matchStatus = filterStatus === "All" || g.status === filterStatus;
    const matchDept = filterDepartment === "All" || (g.category || g.school || "") === filterDepartment;

    let matchMonth = true;
    if (filterMonth) {
      const gDate = new Date(g.createdAt);
      const [year, month] = filterMonth.split("-");
      matchMonth = gDate.getFullYear() === parseInt(year) && (gDate.getMonth() + 1) === parseInt(month);
    }

    return matchSearch && matchStatus && matchDept && matchMonth;
  });

  // ✅ Dynamic & Historic Departments for Dropdown
  const [activeDepts, setActiveDepts] = useState([]);
  useEffect(() => {
    fetch(`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/departments`)
      .then(r => r.json())
      .then(data => { if (Array.isArray(data)) setActiveDepts(data.map(d => d.name)); })
      .catch(() => { });
  }, []);

  const uniqueDepartments = [...new Set([...activeDepts, ...history.map(g => g.category || g.school).filter(Boolean)])];

  // Graph Percentages
  const totalG = stats.total || 1;
  const resolvedPct = (stats.resolved / totalG) * 100;
  const pendingPct = (stats.pending / totalG) * 100;
  const rejectedPct = (stats.rejected / totalG) * 100;

  // Inline Styles for Graph (Clean & Executive Slate Aesthetic)
  const graphStyles = {
    statsContainer: {
      display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '24px', width: '100%'
    },
    statCard: {
      background: '#ffffff', padding: '18px 22px', borderRadius: '10px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
    },
    statIcon: {
      width: '46px', height: '46px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center'
    },
    graphSection: {
      background: '#ffffff', padding: '20px 24px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '24px', width: '100%', boxSizing: 'border-box'
    },
    barGroup: { display: 'flex', alignItems: 'center', gap: '15px', marginBottom: '12px' },
    barTrack: { flex: 1, height: '10px', background: '#f1f5f9', borderRadius: '6px', overflow: 'hidden' },
    barLabel: { width: '100px', fontWeight: '600', color: '#475569', fontSize: '0.85rem' }
  };
  const StarRating = ({ value, onChange }) => (
    <div style={{ fontSize: "1.8rem", marginBottom: "10px" }}>
      {[1, 2, 3, 4, 5].map((star) => (
        <span
          key={star}
          onClick={() => onChange(star)}
          style={{
            cursor: "pointer",
            color: star <= value ? "#facc15" : "#cbd5e1",
            transition: "0.2s"
          }}
        >
          ★
        </span>
      ))}
    </div>
  );
  const submitRating = async () => {
    if (ratingStars === 0) return alert("Mandatory Rating: Please select 1 to 5 stars before submitting!");
    if (ratingStars < 3 && !ratingFeedback.trim()) {
      return alert("Please provide a reason for giving a low rating.");
    }

    try {
      setRatingSubmitting(true);
      const token = localStorage.getItem("grievance_token");

      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/rate/${selectedGrievance._id}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            stars: ratingStars,
            feedback: ratingFeedback
          }),
        }
      );

      const data = await res.json();

      if (res.ok) {
        alert("Thank you for your feedback!");
        setHistory(prev =>
          prev.map(g =>
            g._id === selectedGrievance._id
              ? { ...g, isRated: true, rating: { stars: ratingStars } }
              : g
          )
        );
        setSelectedGrievance(null);
      } else {
        alert(data.message || "Rating failed");
      }
    } catch (err) {
      alert("Error submitting rating");
    } finally {
      setRatingSubmitting(false);
    }
  };
  const fetchGrievanceHistory = async () => {
    try {
      const res = await fetch(
        `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/grievances/user/${userId}`
      );
      const data = await res.json();

      if (res.ok) {
        setHistory(data);

        // 🔥 IMPORTANT: recompute stats
        const total = data.length;
        const resolved = data.filter(g => g.status === "Resolved").length;
        const rejected = data.filter(g => g.status === "Rejected").length;
        const pending = total - resolved - rejected;

        setStats({ total, resolved, rejected, pending });
      }
    } catch (err) {
      console.error("Failed to refresh grievance history", err);
    }
  };





  return (
    <div className="dashboard-container">

      {/* Toast Notification */}
      {toast.show && (
        <div className="toast-notification">
          <span><BellIcon width="16" height="16" /></span>
          {toast.message}
        </div>
      )}

      <header className="dashboard-header admin-dashboard-header">
        <div className="admin-header-brand-wrap">
          <img src={ctLogo} alt="CT University" className="admin-header-logo" />
          <div className="header-content">
            <h1>Student Dashboard</h1>
            <p className="admin-header-user-info">
              Welcome back, <strong>{studentName || userId}</strong>
              {studentDept && (
                <span className="admin-master-badge">
                  <GraduationCapIcon width="12" height="12" /> {studentDept}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="admin-header-actions">
          <ProfileHeaderButton />
          <button className="logout-btn-header" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </header>

      {/* ✅ DYNAMIC NAVBAR */}
      <StudentNavbar activeCategory="dashboard" />

      <main className="dashboard-body">

        {/* ✅ 1. STATS OVERVIEW CARDS */}
        <div style={graphStyles.statsContainer}>
          <div style={graphStyles.statCard}>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.74rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>Total Grievances</h3>
              <p style={{ margin: '4px 0 0', fontSize: '1.85rem', fontWeight: 700, color: '#0f172a' }}>{stats.total}</p>
            </div>
            <div style={{ ...graphStyles.statIcon, background: '#f1f5f9', color: '#334155' }}><ChartBarIcon width="22" height="22" /></div>
          </div>

          <div style={graphStyles.statCard}>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.74rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>Pending</h3>
              <p style={{ margin: '4px 0 0', fontSize: '1.85rem', fontWeight: 700, color: '#0f172a' }}>{stats.pending}</p>
            </div>
            <div style={{ ...graphStyles.statIcon, background: '#fffbeb', color: '#b45309' }}><ClockIcon width="22" height="22" /></div>
          </div>

          <div style={graphStyles.statCard}>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.74rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>Resolved</h3>
              <p style={{ margin: '4px 0 0', fontSize: '1.85rem', fontWeight: 700, color: '#0f172a' }}>{stats.resolved}</p>
            </div>
            <div style={{ ...graphStyles.statIcon, background: '#ecfdf5', color: '#16a34a' }}><CheckCircleIcon width="22" height="22" /></div>
          </div>
        </div>

        {/* ✅ 2. GRAPH / VISUAL REPRESENTATION */}
        {stats.total > 0 && (
          <div style={graphStyles.graphSection}>
            <h2 style={{ margin: '0 0 16px', fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>Resolution Status</h2>

            {/* Resolved Bar */}
            <div style={graphStyles.barGroup}>
              <span style={graphStyles.barLabel}>Resolved</span>
              <div style={graphStyles.barTrack}>
                <div style={{ height: '100%', width: `${resolvedPct}%`, background: '#10b981', borderRadius: '6px', transition: 'width 0.5s' }}></div>
              </div>
              <span style={{ fontWeight: 600, color: '#334155', width: '40px', textAlign: 'right' }}>{stats.resolved}</span>
            </div>

            {/* Pending Bar */}
            <div style={graphStyles.barGroup}>
              <span style={graphStyles.barLabel}>Pending</span>
              <div style={graphStyles.barTrack}>
                <div style={{ height: '100%', width: `${pendingPct}%`, background: '#f59e0b', borderRadius: '6px', transition: 'width 0.5s' }}></div>
              </div>
              <span style={{ fontWeight: 600, color: '#334155', width: '40px', textAlign: 'right' }}>{stats.pending}</span>
            </div>

            {/* Rejected Bar */}
            <div style={graphStyles.barGroup}>
              <span style={graphStyles.barLabel}>Rejected</span>
              <div style={graphStyles.barTrack}>
                <div style={{ height: '100%', width: `${rejectedPct}%`, background: '#ef4444', borderRadius: '6px', transition: 'width 0.5s' }}></div>
              </div>
              <span style={{ fontWeight: 600, color: '#334155', width: '40px', textAlign: 'right' }}>{stats.rejected}</span>
            </div>
          </div>
        )}

        {/* 🛠️ System Maintenance Announcement */}
        <MaintenanceNoticeBanner mode="dashboard" />

        {/* ⏱️ 24-Hour Grievance Cooldown Notification (Timer Only) */}
        <SubmissionLimitBanner userId={userId} timerOnly={true} />

        {/* ✅ 2. SERVICES GRID (Lodge Grievance) */}
        <StudentServiceGrid departments={departments} />

        {/* ✅ TAB SWITCHER (Makhan UI) */}
        <div id="recent-activity-section" className="dashboard-tabs">
          <button
            onClick={() => setActiveTab('activity')}
            className={`tab-btn ${activeTab === 'activity' ? 'active' : ''}`}
          >
            Recent Activity
          </button>

          <button
            onClick={() => setActiveTab('verifications')}
            className={`tab-btn tab-verifications ${activeTab === 'verifications' ? 'active' : ''}`}
          >
            Verifications
            {history.filter(g => g.status === 'Verification').length > 0 && (
              <span className="badge-count">
                {history.filter(g => g.status === 'Verification').length}
              </span>
            )}
          </button>
        </div>

        {/* ✅ TAB CONTENT */}
        {activeTab === 'verifications' ? (
          <Verifications
            history={history}
            onOpenModal={(g) => { setSelectedGrievance(g); setIsVerificationPopupOpen(true); }}
          />
        ) : (
          <div className="card">
            <h2>Recent Activity</h2>

            {/* FILTER BAR */}
            <div className="mobile-filter-bar filter-bar" style={{
              display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "18px",
              padding: "12px 14px", background: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0"
            }}>
              <input
                type="text" placeholder="Search grievance, staff, keyword..."
                value={searchStaffId} onChange={(e) => setSearchStaffId(e.target.value)}
                style={{ padding: "8px 12px", borderRadius: "6px", border: "1px solid #cbd5e1", flex: "1 1 180px", fontSize: "0.85rem", background: "#ffffff" }}
              />
              <select
                value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}
                style={{ padding: "8px 12px", borderRadius: "6px", border: "1px solid #cbd5e1", flex: "1 1 120px", cursor: "pointer", fontSize: "0.85rem", background: "#ffffff" }}
              >
                <option value="All">All Status</option>
                <option value="Pending">Pending</option>
                <option value="Assigned">Assigned</option>
                <option value="Resolved">Resolved</option>
                <option value="Rejected">Rejected</option>
              </select>
              <select
                value={filterDepartment} onChange={(e) => setFilterDepartment(e.target.value)}
                style={{ padding: "8px 12px", borderRadius: "6px", border: "1px solid #cbd5e1", flex: "1 1 150px", cursor: "pointer", fontSize: "0.85rem", background: "#ffffff" }}
              >
                <option value="All">All Departments</option>
                {uniqueDepartments.map(dept => <option key={dept} value={dept}>{dept}</option>)}
              </select>
              <input
                type="month"
                value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)}
                style={{ padding: "8px 12px", borderRadius: "6px", border: "1px solid #cbd5e1", flex: "1 1 150px", cursor: "pointer", fontSize: "0.85rem", background: "#ffffff" }}
              />
              <button
                onClick={() => {
                  setSearchStaffId(""); setFilterStatus("All"); setFilterDepartment("All"); setFilterMonth("");
                }}
                style={{ padding: "8px 16px", borderRadius: "6px", border: "1px solid #cbd5e1", background: "#ffffff", color: "#334155", cursor: "pointer", fontWeight: "600", fontSize: "0.84rem", transition: "all 0.15s ease" }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "#f1f5f9"; e.currentTarget.style.color = "#0f172a"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "#ffffff"; e.currentTarget.style.color = "#334155"; }}
              >
                Reset
              </button>
            </div>

            {loading ? (
              <DynamicLoadingState text="Loading records..." minHeight="160px" />
            ) : filteredHistory.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', border: '1px dashed #cbd5e1', borderRadius: '12px' }}>
                <h3 style={{ color: "#0f172a" }}>No grievances found</h3>
                <p style={{ color: "#64748b" }}>{history.length === 0 ? "You haven't submitted any grievances yet." : "No grievances match your filters."}</p>
                {history.length === 0 && (
                  <button
                    style={{ marginTop: '15px', padding: '8px 18px', background: '#0f172a', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: "0.85rem" }}
                    onClick={() => {
                      document.getElementById("lodge-grievance-section")?.scrollIntoView({ behavior: "smooth" });
                    }}
                  >
                    Submit a Grievance
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop View: Full Table */}
                <div className="table-container student-desktop-only">
                  <table className="grievance-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Category / School</th>
                        <th>Message</th>
                        <th>Status</th>
                        <th>Assigned To</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHistory.map((g) => (
                        <tr key={g._id} onClick={() => setSelectedGrievance(g)} style={{ cursor: "pointer" }}>
                          <td>{formatDate(g.createdAt)}</td>
                          <td>{g.category || "General"}</td>

                          {/* --- FIXED MESSAGE CELL (Max Width 150px) --- */}
                          <td className="message-cell" style={{ maxWidth: '150px' }}>
                            <div
                              style={{ padding: "4px", borderRadius: "4px", transition: "background 0.22s" }}
                              onMouseEnter={(e) => e.currentTarget.style.background = "#f1f5f9"}
                              onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                            >
                              <span style={{ wordBreak: 'break-all', lineHeight: '1.2', color: "#334155", fontWeight: "500" }}>
                                {g.message.substring(0, 30)}{g.message.length > 30 ? "..." : ""}
                              </span>
                            </div>
                          </td>
                          {/* ------------------------------------------- */}

                          <td>
                            <span className={`status-badge status-${g.status.toLowerCase().replace(" ", "")}`}>
                              {g.status}
                            </span>
                          </td>

                          {/* ✅ ASSIGNED TO COLUMN */}
                          <td>
                            {g.assignedTo ? (
                              <span style={{ fontWeight: "500", color: "#1e293b" }}>
                                {staffMap[g.assignedTo] || "Staff"} <span style={{ fontSize: '0.85rem', color: '#64748b' }}>({g.assignedTo})</span>
                              </span>
                            ) : (
                              <span style={{ color: "#94a3b8", fontStyle: "italic" }}>Yet to assign</span>
                            )}
                          </td>

                          <td>
                            <div className="chat-btn-wrapper">
                              {(() => {
                                const isChatEnabled = Boolean(g.assignedTo) && g.status !== "Pending";
                                const isClosed = ["resolved", "rejected"].includes((g.status || "").toLowerCase());
                                return (
                                  <button
                                    className={`action-btn ${!isChatEnabled ? "disabled" : ""}`}
                                    disabled={!isChatEnabled}
                                    style={
                                      isChatEnabled
                                        ? (isClosed
                                          ? { backgroundColor: "#f8fafc", color: "#334155", border: "1px solid #cbd5e1" }
                                          : { backgroundColor: "#0f172a", color: "white" })
                                        : {
                                          backgroundColor: "#f1f5f9",
                                          color: "#94a3b8",
                                          border: "1px solid #e2e8f0",
                                          cursor: "not-allowed",
                                          opacity: 0.65
                                        }
                                    }
                                    title={
                                      !isChatEnabled
                                        ? "Chat will be enabled once staff is assigned"
                                        : (isClosed ? "View conversation history (Read-only)" : "Open chat with assigned staff")
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (isChatEnabled) openChat(g._id);
                                    }}
                                  >
                                    {isClosed ? "View Chat" : "Chat"}
                                  </button>
                                );
                              })()}
                              {/* 🔴 RED DOT */}
                              {Boolean(g.assignedTo) && g.status !== "Pending" && unreadMap[g._id] && (
                                <span className="notification-dot"></span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile View: Organized Grievance Cards */}
                <div className="student-mobile-cards-list student-mobile-only">
                  {filteredHistory.map((g) => (
                    <div
                      key={g._id}
                      className="student-mobile-card"
                      onClick={() => setSelectedGrievance(g)}
                      role="button"
                      tabIndex={0}
                    >
                      {/* Top Row: Category + ID on left, Status Badge on right */}
                      <div className="student-mcard-header">
                        <div className="student-mcard-header-left">
                          <span className="student-mcard-dept">
                            {g.category || g.school || "General"}
                          </span>
                          <span className="student-mcard-id">
                            #{g._id ? g._id.slice(-6) : ""}
                          </span>
                        </div>
                        <div className="student-mcard-status">
                          <span className={`status-badge status-${(g.status || "").toLowerCase().replace(" ", "")}`}>
                            {g.status}
                          </span>
                        </div>
                      </div>

                      {/* Message Preview Box */}
                      <div className="student-mcard-msg">
                        {g.message}
                      </div>

                      {/* Meta Grid: Submission Date, Assigned Staff, Rating */}
                      <div className="student-mcard-meta-grid">
                        <div className="student-mcard-meta-item">
                          <span className="student-mcard-meta-label">Submitted On</span>
                          <span className="student-mcard-meta-value">{formatDate(g.createdAt)}</span>
                        </div>
                        <div className="student-mcard-meta-item">
                          <span className="student-mcard-meta-label">Assigned Staff</span>
                          <span className="student-mcard-meta-value">
                            {g.assignedTo ? (staffMap[g.assignedTo] || g.assignedTo) : "Yet to assign"}
                          </span>
                        </div>
                        {g.status === "Resolved" && (
                          <div className="student-mcard-meta-item" style={{ gridColumn: "span 2" }}>
                            <span className="student-mcard-meta-label">Resolution Rating</span>
                            <span className="student-mcard-meta-value">
                              {g.rating?.stars ? (
                                <span style={{ color: "#f59e0b", fontWeight: "700" }}>
                                  {"★".repeat(g.rating.stars)} ({g.rating.stars}.0)
                                </span>
                              ) : (
                                <span style={{ color: "#2563eb", fontWeight: "600" }}>
                                  ★ Tap to rate resolution
                                </span>
                              )}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Footer: Tap hint + Chat Action Button */}
                      <div className="student-mcard-footer">
                        <span className="student-mcard-hint">
                          Tap to view details ➔
                        </span>

                        <div className="student-mcard-chat-wrap" onClick={(e) => e.stopPropagation()}>
                          <div className="chat-btn-wrapper">
                            {(() => {
                              const isChatEnabled = Boolean(g.assignedTo) && g.status !== "Pending";
                              const isClosed = ["resolved", "rejected"].includes((g.status || "").toLowerCase());
                              return (
                                <button
                                  type="button"
                                  className={`student-mcard-chat-btn ${!isChatEnabled ? "disabled" : ""}`}
                                  disabled={!isChatEnabled}
                                  style={
                                    isClosed && isChatEnabled
                                      ? { backgroundColor: "#f8fafc", color: "#334155", border: "1px solid #cbd5e1" }
                                      : undefined
                                  }
                                  title={
                                    !isChatEnabled
                                      ? "Chat will be enabled once staff is assigned"
                                      : (isClosed ? "View conversation history (Read-only)" : "Open chat with assigned staff")
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isChatEnabled) openChat(g._id);
                                  }}
                                >
                                  <MessageCircleIcon width="14" height="14" />
                                  <span>{isClosed ? "View Chat" : "Chat"}</span>
                                </button>
                              );
                            })()}
                            {Boolean(g.assignedTo) && g.status !== "Pending" && unreadMap[g._id] && (
                              <span className="notification-dot"></span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <style>{`
                  .student-desktop-only {
                    display: block !important;
                  }
                  .student-mobile-only {
                    display: none !important;
                  }

                  @media (max-width: 768px) {
                    .student-desktop-only {
                      display: none !important;
                    }
                    .student-mobile-only {
                      display: flex !important;
                      flex-direction: column !important;
                      gap: 10px !important;
                      width: 100% !important;
                    }

                    .mobile-filter-bar {
                      flex-direction: column !important;
                      gap: 8px !important;
                      padding: 10px 12px !important;
                    }
                    .mobile-filter-bar input,
                    .mobile-filter-bar select,
                    .mobile-filter-bar button {
                      width: 100% !important;
                      flex: none !important;
                      box-sizing: border-box !important;
                    }

                    .student-mobile-card {
                      background: #ffffff !important;
                      border: 1px solid #e2e8f0 !important;
                      border-radius: 12px !important;
                      padding: 14px !important;
                      display: flex !important;
                      flex-direction: column !important;
                      gap: 10px !important;
                      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04) !important;
                      cursor: pointer !important;
                      transition: all 0.15s ease !important;
                      user-select: none !important;
                      -webkit-tap-highlight-color: transparent !important;
                      box-sizing: border-box !important;
                    }

                    .student-mobile-card:hover {
                      border-color: #cbd5e1 !important;
                      box-shadow: 0 4px 10px rgba(15, 23, 42, 0.07) !important;
                    }

                    .student-mobile-card:active {
                      background: #f8fafc !important;
                      border-color: #94a3b8 !important;
                      transform: scale(0.99) !important;
                    }

                    .student-mcard-header {
                      display: flex !important;
                      justify-content: space-between !important;
                      align-items: center !important;
                      gap: 8px !important;
                    }

                    .student-mcard-header-left {
                      display: flex !important;
                      align-items: center !important;
                      gap: 6px !important;
                      flex-wrap: wrap !important;
                      min-width: 0 !important;
                    }

                    .student-mcard-dept {
                      font-size: 0.82rem !important;
                      font-weight: 700 !important;
                      color: #0f172a !important;
                      background: #f1f5f9 !important;
                      padding: 3px 8px !important;
                      border-radius: 6px !important;
                      border: 1px solid #e2e8f0 !important;
                    }

                    .student-mcard-id {
                      font-size: 0.75rem !important;
                      font-family: monospace !important;
                      color: #64748b !important;
                      font-weight: 600 !important;
                    }

                    .student-mcard-status {
                      flex-shrink: 0 !important;
                    }

                    .student-mcard-status .status-badge {
                      font-size: 0.72rem !important;
                      padding: 3px 8px !important;
                      font-weight: 700 !important;
                    }

                    .student-mcard-msg {
                      font-size: 0.85rem !important;
                      color: #334155 !important;
                      line-height: 1.45 !important;
                      background: #f8fafc !important;
                      border: 1px solid #f1f5f9 !important;
                      border-radius: 8px !important;
                      padding: 8px 10px !important;
                      display: -webkit-box !important;
                      -webkit-line-clamp: 2 !important;
                      -webkit-box-orient: vertical !important;
                      overflow: hidden !important;
                      text-overflow: ellipsis !important;
                      word-break: break-word !important;
                    }

                    .student-mcard-meta-grid {
                      display: grid !important;
                      grid-template-columns: 1fr 1fr !important;
                      gap: 8px !important;
                      font-size: 0.78rem !important;
                    }

                    .student-mcard-meta-item {
                      display: flex !important;
                      flex-direction: column !important;
                      gap: 2px !important;
                      min-width: 0 !important;
                    }

                    .student-mcard-meta-label {
                      font-size: 0.68rem !important;
                      font-weight: 600 !important;
                      color: #94a3b8 !important;
                      text-transform: uppercase !important;
                      letter-spacing: 0.4px !important;
                    }

                    .student-mcard-meta-value {
                      color: #1e293b !important;
                      font-weight: 500 !important;
                      white-space: nowrap !important;
                      overflow: hidden !important;
                      text-overflow: ellipsis !important;
                    }

                    .student-mcard-footer {
                      display: flex !important;
                      justify-content: space-between !important;
                      align-items: center !important;
                      padding-top: 8px !important;
                      border-top: 1px solid #f1f5f9 !important;
                      gap: 10px !important;
                    }

                    .student-mcard-hint {
                      font-size: 0.75rem !important;
                      color: #2563eb !important;
                      font-weight: 600 !important;
                      display: flex !important;
                      align-items: center !important;
                      gap: 4px !important;
                    }

                    .student-mcard-chat-btn {
                      display: inline-flex !important;
                      align-items: center !important;
                      gap: 6px !important;
                      background: #0f172a !important;
                      color: #ffffff !important;
                      border: none !important;
                      border-radius: 6px !important;
                      padding: 6px 14px !important;
                      font-size: 0.8rem !important;
                      font-weight: 600 !important;
                      cursor: pointer !important;
                      transition: all 0.15s ease !important;
                    }

                    .student-mcard-chat-btn:hover {
                      background: #1e293b !important;
                    }

                    .student-mcard-chat-btn:active {
                      transform: scale(0.96) !important;
                    }

                    .student-mcard-chat-btn:disabled,
                    .student-mcard-chat-btn.disabled {
                      background: #f1f5f9 !important;
                      color: #94a3b8 !important;
                      border: 1px solid #e2e8f0 !important;
                      cursor: not-allowed !important;
                      opacity: 0.65 !important;
                      transform: none !important;
                    }
                  }

                  @media (max-width: 480px) {
                    .student-mobile-card {
                      padding: 12px 10px !important;
                      border-radius: 10px !important;
                      gap: 8px !important;
                    }

                    .student-mcard-meta-grid {
                      grid-template-columns: 1fr !important;
                      gap: 6px !important;
                    }

                    .student-mcard-dept {
                      font-size: 0.76rem !important;
                      padding: 2px 6px !important;
                    }
                  }
                `}</style>
              </>
            )}
          </div>
        )}

        {/* --- DETAILS POPUP MODAL --- */}
        {selectedGrievance && !isVerificationPopupOpen && (
          <div
            className="student-modal-overlay"
            onClick={() => setSelectedGrievance(null)}
            style={{
              position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
              backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex',
              justifyContent: 'center', alignItems: 'center', zIndex: 1000,
              boxSizing: 'border-box'
            }}
          >
            <div
              className="student-modal-card"
              onClick={(e) => e.stopPropagation()}
              style={{
                background: 'white', padding: '25px', borderRadius: '12px', width: '90%', maxWidth: '500px',
                boxShadow: '0 10px 25px rgba(0,0,0,0.2)', position: 'relative', display: 'flex', flexDirection: 'column', maxHeight: '85vh',
                boxSizing: 'border-box'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #eee', paddingBottom: '15px', marginBottom: '15px' }}>
                <h3 style={{ margin: 0, color: '#1e293b', fontSize: '1.25rem' }}>Grievance Details</h3>
                <button onClick={() => setSelectedGrievance(null)} style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: '#64748b' }}>&times;</button>
              </div>

              <div style={{ overflowY: 'auto', paddingRight: '5px' }}>
                <p style={{ marginBottom: '10px', color: '#475569' }}><strong>Grievance ID:</strong> {selectedGrievance._id}</p>
                <p style={{ marginBottom: '10px', color: '#475569' }}><strong>Category:</strong> {selectedGrievance.category || selectedGrievance.school || "General"}</p>
                <p style={{ marginBottom: '10px', color: '#475569' }}><strong>Date:</strong> {formatDate(selectedGrievance.createdAt)}</p>
                <p style={{ marginBottom: '10px', color: '#475569' }}><strong>Status:</strong> <span className={`status-badge status-${(selectedGrievance.status || "").toLowerCase().replace(" ", "")}`}>{selectedGrievance.status}</span></p>

                <div style={{ backgroundColor: '#f8fafc', padding: '15px', borderRadius: '8px', border: '1px solid #e2e8f0', marginTop: '10px' }}>
                  <strong style={{ display: 'block', marginBottom: '8px', color: '#334155' }}>Full Message:</strong>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: '1.6', color: '#1e293b', wordBreak: 'break-word' }}>
                    {selectedGrievance.message}
                  </p>
                </div>

                {selectedGrievance.resolutionRemarks && (
                  <div style={{ backgroundColor: '#f0fdf4', padding: '12px 14px', borderRadius: '8px', border: '1px solid #bbf7d0', marginTop: '10px' }}>
                    <strong style={{ display: 'block', marginBottom: '4px', color: '#166534', fontSize: '0.85rem' }}>Resolution Remarks:</strong>
                    <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: '1.5', color: '#14532d', wordBreak: 'break-word', fontSize: '0.9rem', fontStyle: 'italic' }}>
                      {selectedGrievance.resolutionRemarks}
                    </p>
                  </div>
                )}

                {selectedGrievance.status === "Resolved" && selectedGrievance.autoClosed && (
                  <div style={{ backgroundColor: '#ecfdf5', padding: '10px 14px', borderRadius: '8px', border: '1px solid #a7f3d0', marginTop: '10px', color: '#065f46', fontSize: '0.84rem', fontWeight: '600' }}>
                    ✓ Auto-closed upon completion of the 36-hour student verification window.
                  </div>
                )}

                {selectedGrievance.rejectionReason && (
                  <div style={{ backgroundColor: '#fef2f2', padding: '12px 14px', borderRadius: '8px', border: '1px solid #fecaca', marginTop: '10px' }}>
                    <strong style={{ display: 'block', marginBottom: '4px', color: '#991b1b', fontSize: '0.85rem' }}>Reopen Reason:</strong>
                    <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: '1.5', color: '#b91c1c', wordBreak: 'break-word', fontSize: '0.9rem' }}>
                      {selectedGrievance.rejectionReason}
                    </p>
                  </div>
                )}

                {/* ✅ ATTACHMENT BUTTON */}
                {selectedGrievance.attachment && (

                  <div style={{ marginTop: '15px' }}>
                    <strong>Attachment: </strong>
                    <a
                      href={`${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/file/${selectedGrievance.attachment}`}
                      target="_blank" rel="noopener noreferrer"
                      style={{ color: '#2563eb', textDecoration: 'underline', fontWeight: '600' }}
                    >
                      View Document <PaperclipIcon width="14" height="14" style={{ marginLeft: '4px' }} />
                    </a>
                  </div>
                )}
                {/* ⭐ RATING SECTION */}
                {selectedGrievance.status === "Resolved" && (
                  <div style={{
                    marginTop: "20px",
                    paddingTop: "15px",
                    borderTop: "1px solid #e2e8f0"
                  }}>
                    <h4 style={{ marginBottom: "8px", color: "#1e293b" }}>
                      Rate this Resolution
                    </h4>

                    {selectedGrievance.isRated ? (
                      <div style={{ color: "#facc15", fontSize: "1.4rem" }}>
                        {"★".repeat(selectedGrievance.rating?.stars || 0)}
                        <span style={{ color: "#64748b", fontSize: "0.9rem", marginLeft: "8px" }}>
                          (Already rated)
                        </span>
                      </div>
                    ) : (
                      <>
                        <StarRating value={ratingStars} onChange={setRatingStars} />

                        <textarea
                          placeholder={ratingStars > 0 && ratingStars < 3 ? "Reason for low rating (Mandatory)..." : "Optional feedback..."}
                          value={ratingFeedback}
                          onChange={(e) => setRatingFeedback(e.target.value)}
                          style={{
                            width: "100%",
                            padding: "10px",
                            borderRadius: "8px",
                            border: "1px solid #cbd5e1",
                            marginBottom: "10px"
                          }}
                        />

                        <button
                          onClick={submitRating}
                          disabled={ratingSubmitting}
                          style={{
                            padding: "8px 18px",
                            background: "#0f172a",
                            color: "#ffffff",
                            border: "none",
                            borderRadius: "6px",
                            fontWeight: "600",
                            fontSize: "0.85rem",
                            cursor: "pointer"
                          }}
                        >
                          {ratingSubmitting ? "Submitting..." : "Submit Rating"}
                        </button>
                      </>
                    )}
                  </div>
                )}

              </div>

              <div className="modal-footer-btns student-modal-footer" style={{ textAlign: 'right', marginTop: '20px', paddingTop: '15px', borderTop: '1px solid #eee', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  onClick={() => setSelectedGrievance(null)}
                  style={{
                    padding: '10px 20px', backgroundColor: '#e2e8f0', border: 'none', borderRadius: '6px',
                    cursor: 'pointer', fontWeight: '600', color: '#475569', transition: 'background 0.2s'
                  }}
                  onMouseOver={(e) => e.target.style.backgroundColor = '#cbd5e1'}
                  onMouseOut={(e) => e.target.style.backgroundColor = '#e2e8f0'}
                >
                  Close
                </button>
                <button
                  onClick={() => handleDeleteGrievance(selectedGrievance._id)}
                  style={{
                    padding: '10px 20px', backgroundColor: '#fee2e2', border: '1px solid #ef4444', borderRadius: '6px',
                    cursor: 'pointer', fontWeight: '600', color: '#dc2626', transition: 'all 0.2s',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px'
                  }}
                  onMouseOver={(e) => e.target.style.backgroundColor = '#fecaca'}
                  onMouseOut={(e) => e.target.style.backgroundColor = '#fee2e2'}
                >
                  <TrashIcon width="16" height="16" /> Remove
                </button>
              </div>
            </div>
          </div>
        )}

      </main>

      {/* ✅ Chat Popup Component */}
      <ChatPopup
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        grievanceId={chatGrievanceId}
        grievanceStatus={history.find((g) => String(g._id) === String(chatGrievanceId))?.status}
        currentUserId={userId}
        currentUserRole="student"
      />

      {/* 🔔 Real-Time Chat Notification Toast */}
      <ChatNotificationToast
        notification={chatNotification}
        onOpenChat={openChat}
        onClose={() => setChatNotification(null)}
      />

      {/* 🔥 VERIFICATION POPUP (Glassmorphism) */}
      {isVerificationPopupOpen && selectedGrievance && (
        <VerificationModal
          grievance={selectedGrievance}
          onClose={() => {
            setIsVerificationPopupOpen(false);
            setSelectedGrievance(null);
          }}
          onVerify={async (id, action, feedback) => {
            try {
              const token = localStorage.getItem("grievance_token");
              const apiUrl = process.env.REACT_APP_API_URL || "http://localhost:5000";

              if (action === "reject") {
                // 🔄 REOPEN FLOW
                const currentAttempts = Math.max(
                  selectedGrievance.verificationAttempts || 0,
                  selectedGrievance.resolutionRemarks ? (selectedGrievance.resolutionRemarks.match(/\[Reopen/gi) || []).length : 0
                );

                if (currentAttempts >= 2) {
                  alert("Maximum reopen limit reached (2). Further rejection is not allowed. Please accept the resolution.");
                  return;
                }

                const nextAttempts = currentAttempts + 1;
                const reopenStatus = selectedGrievance.assignedTo ? "Assigned" : "Pending";
                const reopenRemarks = feedback?.trim()
                  ? `[Reopened #${nextAttempts} by Student: ${feedback.trim()}]`
                  : `[Reopened #${nextAttempts} by Student]`;

                let updatedGrievance = null;
                let rejectBlockedByServer = false;

                // 1. First call verify-resolution
                try {
                  const res = await fetch(
                    `${apiUrl}/api/grievances/verify-resolution/${id}`,
                    {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({ action: "reject", feedback: feedback?.trim() || "" }),
                    }
                  );
                  const data = await res.json().catch(() => ({}));
                  if (res.ok) {
                    if (data.grievance && data.grievance.status !== "Resolved") {
                      updatedGrievance = data.grievance;
                    }
                  } else if (res.status === 400 || data.alreadyResolved) {
                    rejectBlockedByServer = true;
                    if (data.grievance) {
                      setHistory((prev) => {
                        const nextHistory = prev.map((g) =>
                          g._id === data.grievance._id ? data.grievance : g
                        );
                        setStats(computeHistoryStats(nextHistory));
                        return nextHistory;
                      });
                    }
                    setIsVerificationPopupOpen(false);
                    setSelectedGrievance(null);
                    alert(data.message || "Verification failed");
                    return;
                  }
                } catch (e) {
                  console.warn("verify-resolution call warning:", e);
                }

                // 2. If verify-resolution returned 'Resolved' (legacy production stub) or did not update:
                // Call update endpoint to guarantee the status is Assigned/Pending in DB
                if (!updatedGrievance && !rejectBlockedByServer) {
                  try {
                    const updateRes = await fetch(
                      `${apiUrl}/api/grievances/update/${id}`,
                      {
                        method: "PUT",
                        headers: {
                          "Content-Type": "application/json",
                          Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({
                          status: reopenStatus,
                          resolutionRemarks: selectedGrievance.resolutionRemarks
                            ? `${selectedGrievance.resolutionRemarks}\n${reopenRemarks}`
                            : reopenRemarks,
                          verificationAttempts: nextAttempts,
                        }),
                      }
                    );
                    const updateData = await updateRes.json().catch(() => ({}));
                    if (updateRes.ok) {
                      if (updateData.grievance) {
                        updatedGrievance = updateData.grievance;
                      }
                    } else if (updateRes.status === 400 || updateData.alreadyResolved) {
                      if (updateData.grievance) {
                        setHistory((prev) => {
                          const nextHistory = prev.map((g) =>
                            g._id === updateData.grievance._id ? updateData.grievance : g
                          );
                          setStats(computeHistoryStats(nextHistory));
                          return nextHistory;
                        });
                      }
                      setIsVerificationPopupOpen(false);
                      setSelectedGrievance(null);
                      alert(updateData.message || "This grievance has already been resolved and closed.");
                      return;
                    }
                  } catch (e) {
                    console.error("Direct status update error:", e);
                  }
                }

                // Build the final reopened grievance object
                const finalGrievance = updatedGrievance || {
                  ...selectedGrievance,
                  status: reopenStatus,
                  verificationAttempts: nextAttempts,
                  rejectionReason: feedback?.trim() || "Resolution rejected by student",
                  resolutionRemarks: selectedGrievance.resolutionRemarks
                    ? `${selectedGrievance.resolutionRemarks}\n${reopenRemarks}`
                    : reopenRemarks,
                };

                // Instant UI state update with reopened status (NEVER 'Resolved')
                setHistory(prev =>
                  prev.map(g => (g._id === id ? { ...g, ...finalGrievance, status: reopenStatus, verificationAttempts: nextAttempts } : g))
                );

                setIsVerificationPopupOpen(false);
                setSelectedGrievance(null);

                alert(`Grievance reopened successfully (Attempt ${nextAttempts} of 2)! The grievance is now active again and has been returned to the assigned department/staff.`);
                return;
              }

              // ✅ ACCEPT / RESOLVE FLOW
              const res = await fetch(
                `${apiUrl}/api/grievances/verify-resolution/${id}`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ action: "accept", feedback: "" }),
                }
              );

              const data = await res.json();

              if (!res.ok) {
                alert(data.message || "Verification failed");
                if (data.grievance) {
                  setHistory(prev =>
                    prev.map(g =>
                      g._id === data.grievance._id ? data.grievance : g
                    )
                  );
                }
                setIsVerificationPopupOpen(false);
                setSelectedGrievance(null);
                return;
              }

              // Update history instantly from backend response
              setHistory(prev =>
                prev.map(g =>
                  g._id === data.grievance._id ? data.grievance : g
                )
              );

              setIsVerificationPopupOpen(false);
              // Open selectedGrievance with resolved status to allow student to rate resolution
              setSelectedGrievance(data.grievance);
              alert("Grievance Closed! Thank you. You can now rate this resolution.");
            } catch (err) {
              console.error(err);
              alert("Server error while verifying grievance");
            }
          }}
        />
      )}



      {/* ✅ SUPER SMOOTH INTERACTIONS */}
      <style>{`
        .dashboard-container { animation: fadeIn 0.3s ease-out; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

        /* Smooth Transitions */
        .card, .navbar, input, select, textarea, button, .action-btn, .submit-btn, .logout-btn-header {
          transition: all 0.15s ease !important;
        }

        /* Hover Effects */
        .card:hover { box-shadow: 0 4px 12px rgba(15, 23, 42, 0.04) !important; }
        
        button:hover, .action-btn:hover, .submit-btn:hover, .logout-btn-header:hover {
          transform: translateY(-1px);
        }
        button:disabled:hover, .action-btn:disabled:hover, .student-mcard-chat-btn:disabled:hover {
          transform: none !important;
        }
        button:active, .action-btn:active { transform: scale(0.98); }

        /* Inputs */
        input:focus, select:focus, textarea:focus {
          border-color: #0f172a !important;
          box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.08) !important;
          outline: none;
        }

        /* Table */
        tr { transition: background-color 0.15s ease; }
        tr:hover { background-color: #f8fafc !important; }
      `}</style>
    </div>
  );
}


// ✅ VERIFICATION MODAL COMPONENT (Internal)

function VerificationModal({ grievance, onVerify, onClose }) {
  const [feedback, setFeedback] = useState("");
  const [showRejectInput, setShowRejectInput] = useState(false);

  const attemptCount = Math.max(
    grievance.verificationAttempts || 0,
    grievance.resolutionRemarks ? (grievance.resolutionRemarks.match(/\[Reopen/gi) || []).length : 0
  );
  const isLastAttempt = attemptCount >= 2;
  const reopensRemaining = Math.max(0, 2 - attemptCount);

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
      background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(5px)',
      display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 9999,
      animation: 'fadeIn 0.3s ease-out'
    }}>
      <div style={{
        background: 'white', padding: '30px', borderRadius: '24px',
        width: '90%', maxwidth: '450px',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
        textAlign: 'center', position: 'relative', border: '1px solid rgba(255,255,255,0.8)',
        animation: 'slideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1)'
      }}>

        {/* ❌ CLOSE BUTTON */}
        <button
          onClick={onClose}
          style={{ position: 'absolute', top: '15px', right: '15px', background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: '#94a3b8' }}
        >
          &times;
        </button>
        {/* Header Icon */}
        <div style={{
          width: '60px', height: '60px', background: '#ecfdf5', color: '#10b981',
          borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 20px auto', fontSize: '2rem'
        }}>
          <CheckCircleIcon width="32" height="32" />
        </div>

        <h2 style={{ margin: '0 0 10px', color: '#1e293b' }}>Resolution Verified?</h2>
        <p style={{ color: '#64748b', fontSize: '0.95rem', lineHeight: '1.5', marginBottom: '20px' }}>
          The staff has marked your grievance regarding <strong>{grievance.category}</strong> as resolved.
          <br />Are you satisfied with the solution?
        </p>

        {/* Staff Remarks Preview */}
        {grievance.resolutionRemarks && (
          <div style={{ background: '#f8fafc', padding: '15px', borderRadius: '12px', fontSize: '0.9rem', color: '#334155', marginBottom: '25px', textAlign: 'left', border: '1px solid #e2e8f0' }}>
            <strong>Staff Remarks:</strong>
            <p style={{ margin: '5px 0 0', fontStyle: 'italic' }}>"{grievance.resolutionRemarks}"</p>
          </div>
        )}



        {/* Action Buttons */}
        {!showRejectInput ? (
          <div style={{ textAlign: "center" }}>

            {/* Warning when 2 reopens have been reached */}
            {isLastAttempt ? (
              <div style={{
                background: "#fef2f2",
                border: "1px solid #fecaca",
                borderRadius: "12px",
                padding: "12px 16px",
                marginBottom: "16px",
                textAlign: "center"
              }}>
                <p style={{
                  color: "#b91c1c",
                  fontSize: "0.9rem",
                  fontWeight: "700",
                  margin: "0 0 4px 0"
                }}>
                  ⚠️ Reopen Limit Reached (2 of 2 used)
                </p>
                <p style={{
                  color: "#7f1d1d",
                  fontSize: "0.82rem",
                  margin: 0,
                  lineHeight: "1.4"
                }}>
                  You have already reopened this grievance 2 times. As per university policy, further rejection is not allowed. Please accept the resolution.
                </p>
              </div>
            ) : (
              <p style={{
                color: "#64748b",
                fontSize: "0.82rem",
                marginBottom: "14px"
              }}>
                Reopen attempts remaining: <strong>{reopensRemaining} of 2</strong>
              </p>
            )}

            <div style={{ display: "flex", gap: "15px", justifyContent: "center" }}>

              {/* ❌ Reject button ONLY if under 2 reopens */}
              {!isLastAttempt && (
                <button
                  onClick={() => setShowRejectInput(true)}
                  style={{
                    padding: "12px 24px",
                    borderRadius: "12px",
                    border: "none",
                    background: "#fee2e2",
                    color: "#ef4444",
                    fontWeight: "600",
                    cursor: "pointer"
                  }}
                >
                  No, I'm not
                </button>
              )}

              {/* ✅ Accept always allowed */}
              <button
                type="button"
                onClick={() => onVerify(grievance._id, "accept", "")}
                disabled={grievance.status !== "Verification"}
                style={{
                  padding: "12px 24px",
                  borderRadius: "12px",
                  border: "none",
                  background: "#10b981",
                  color: "white",
                  fontWeight: "600",
                  cursor: "pointer"
                }}
              >
                Yes, Close It
              </button>

            </div>
          </div>
        ) : (
          /* REJECTION FEEDBACK TEXTAREA */
          <div style={{ animation: "fadeIn 0.3s" }}>
            <textarea
              placeholder="Please tell us why you are not satisfied..."
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "12px",
                border: "1px solid #cbd5e1",
                marginBottom: "15px",
                minHeight: "80px"
              }}
              autoFocus
            />

            <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
              <button
                onClick={() => setShowRejectInput(false)}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  border: "1px solid #e2e8f0",
                  background: "white",
                  color: "#64748b",
                  fontWeight: "600",
                  cursor: "pointer"
                }}
              >
                Cancel
              </button>

              <button
                onClick={() => onVerify(grievance._id, "reject", feedback)}
                disabled={!feedback.trim()}
                style={{
                  padding: "10px 20px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#ef4444",
                  color: "white",
                  fontWeight: "600",
                  cursor: "pointer",
                  opacity: feedback.trim() ? 1 : 0.6
                }}
              >
                Reopen Grievance
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default StudentDashboard;