import { useState, useEffect, useRef, useCallback } from "react";
import { connectSocketUser } from "../services/socket";
import { playNotificationSound } from "../utils/soundAlert";

/**
 * Shared real-time chat state, unread message tracking, and socket notification listener
 * for StaffDashboard (/staff/general) and AdminStaffDashboard (/staff/admin).
 */
export default function useStaffChat({ userId, grievances = [] }) {
  const [showChat, setShowChat] = useState(false);
  const [currentChatId, setCurrentChatId] = useState(null);
  const [unreadMap, setUnreadMap] = useState({});
  const [chatNotification, setChatNotification] = useState(null);

  const checkedIdsRef = useRef(new Set());

  // Real-time socket chat notification listener
  useEffect(() => {
    if (!userId) return;

    const socket = connectSocketUser(userId);
    const normalizedUser = String(userId).trim().toUpperCase();

    const handleChatNotification = (notif) => {
      if (!notif) return;

      const isForMyGrievance =
        grievances.some((g) => String(g._id) === String(notif.grievanceId)) ||
        (notif.assignedTo && String(notif.assignedTo).trim().toUpperCase() === normalizedUser);

      const isFromOther =
        String(notif.senderId || "").trim().toUpperCase() !== normalizedUser;

      if (isForMyGrievance && isFromOther) {
        if (!showChat || String(currentChatId) !== String(notif.grievanceId)) {
          setUnreadMap((prev) => ({ ...prev, [notif.grievanceId]: true }));
          setChatNotification(notif);
          playNotificationSound();
        }
      }
    };

    socket.on("chat_notification", handleChatNotification);
    socket.on("global_chat_notification", handleChatNotification);

    return () => {
      socket.off("chat_notification", handleChatNotification);
      socket.off("global_chat_notification", handleChatNotification);
    };
  }, [userId, grievances, showChat, currentChatId]);

  // Initial check for unread messages on unseen grievance IDs
  useEffect(() => {
    if (!userId || grievances.length === 0) return;

    const unchecked = grievances.filter(
      (g) => g?._id && !checkedIdsRef.current.has(String(g._id))
    );
    if (unchecked.length === 0) return;

    let isMounted = true;
    const normalizedUser = String(userId).trim().toUpperCase();

    const checkInitialUnread = async () => {
      const initialMap = {};
      await Promise.all(
        unchecked.map(async (g) => {
          const gid = String(g._id);
          checkedIdsRef.current.add(gid);
          try {
            const res = await fetch(
              `${process.env.REACT_APP_API_URL || "http://localhost:5000"}/api/chat/${gid}`
            );
            if (res.ok) {
              const msgs = await res.json();
              if (Array.isArray(msgs) && msgs.length > 0) {
                const lastMsg = msgs[msgs.length - 1];
                const isFromOther =
                  lastMsg.senderRole !== "staff" &&
                  String(lastMsg.senderId || "").trim().toUpperCase() !== normalizedUser;
                if (isFromOther) {
                  initialMap[gid] = true;
                }
              }
            }
          } catch (_) {
            // Non-blocking unread check
          }
        })
      );

      if (isMounted && Object.keys(initialMap).length > 0) {
        setUnreadMap((prev) => ({ ...initialMap, ...prev }));
      }
    };

    checkInitialUnread();
    return () => {
      isMounted = false;
    };
  }, [grievances, userId]);

  const openChat = useCallback((grievanceId) => {
    if (!grievanceId) return;
    setCurrentChatId(grievanceId);
    setShowChat(true);
    setUnreadMap((prev) => ({ ...prev, [grievanceId]: false }));
    setChatNotification((prev) =>
      prev && String(prev.grievanceId) === String(grievanceId) ? null : prev
    );
  }, []);

  const closeChat = useCallback(() => {
    setShowChat(false);
    setCurrentChatId(null);
  }, []);

  return {
    showChat,
    currentChatId,
    unreadMap,
    chatNotification,
    setChatNotification,
    openChat,
    closeChat,
  };
}
