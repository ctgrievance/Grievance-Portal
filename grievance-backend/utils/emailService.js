import nodemailer from "nodemailer";
import dotenv from "dotenv";
import User from "../models/UserModel.js";
import StaffUser from "../models/StaffUser.js";
import StaffRecord from "../models/StaffRecord.js";
import Grievance from "../models/GrievanceModel.js";

dotenv.config();

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 10000,
});

// Cooldown map to prevent spamming recipient with multiple emails in active chat (24-hour throttle per ticket & recipient)
const chatEmailCooldowns = new Map();

// Periodic cleanup of stale cooldown entries (older than 24 hours)
const chatCooldownCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, timestamp] of chatEmailCooldowns.entries()) {
    if (now - timestamp > 24 * 60 * 60 * 1000) {
      chatEmailCooldowns.delete(key);
    }
  }
}, 3600000); // Hourly cleanup
if (typeof chatCooldownCleanupTimer.unref === "function") {
  chatCooldownCleanupTimer.unref();
}

const escapeHtml = (unsafe) => {
  if (!unsafe) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

const getClientBaseUrl = () => {
  const url = process.env.CLIENT_URL || "https://rms.ctuniversity.in";
  return url.replace(/\/+$/, "");
};

// Send Promotion Email
export const sendPromotionEmail = async (staffEmail, staffName, newRole, department, staffId) => {
  try {
    const promotionDate = new Date().toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata"
    });

    const emailSubject = `🎉 Promotion Notification - ${newRole} Role`;
    const emailBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2563eb;">Congratulations!</h2>
        <p>Dear ${staffName},</p>
        <p>You have been promoted to <strong>${newRole}</strong> for the <strong>${department}</strong> department.</p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
        
        <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0;">
          <p style="margin: 0 0 10px 0; font-weight: bold;">📋 Promotion Details:</p>
          <ul style="margin: 10px 0; padding-left: 20px;">
            <li><strong>Role:</strong> ${newRole}</li>
            <li><strong>Department:</strong> ${department}</li>
            <li><strong>Date & Time:</strong> ${promotionDate}</li>
            <li><strong>Staff ID:</strong> ${staffId}</li>
          </ul>
        </div>

        <div style="background: #fef3c7; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;">
          <p style="margin: 0; color: #92400e;"><strong>⚠️ Important:</strong> You may need to logout and login again to see your new dashboard and permissions.</p>
        </div>

        <p>If you have any questions, please contact your administrator.</p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
        <p style="color: #64748b; font-size: 0.9rem;">Best regards,<br><strong>Grievance Portal Team</strong></p>
      </div>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: staffEmail,
      subject: emailSubject,
      html: emailBody
    });

    console.log(`✅ Promotion email sent to ${staffEmail}`);
    return { success: true, message: "Email sent successfully" };
  } catch (error) {
    console.error("⚠️ Email sending failed:", error);
    return { success: false, message: "Email could not be sent" };
  }
};

// Send OTP Email
export const sendEmailOtp = async (email, otp, customSubject = null, customPurpose = null) => {
  try {
    const emailSubject = customSubject || `🔐 Your Registration OTP - Grievance Portal`;
    const purposeText = customPurpose || "for registration";
    const emailBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
        <div style="background-color: #2563eb; padding: 20px; text-align: center;">
          <h2 style="color: white; margin: 0;">Grievance Portal</h2>
        </div>
        <div style="padding: 20px;">
          <p>Dear User,</p>
          <p>Your One-Time Password (OTP) ${purposeText} is:</p>
          <div style="background-color: #f3f4f6; padding: 15px; text-align: center; border-radius: 8px; margin: 20px 0;">
            <h1 style="color: #1e40af; letter-spacing: 5px; margin: 0;">${otp}</h1>
          </div>
          <p>This OTP is valid for 10 minutes. Please do not share it with anyone.</p>
          <p>If you did not request this, please ignore this email.</p>
        </div>
        <div style="background-color: #f8fafc; padding: 15px; text-align: center; color: #64748b; font-size: 0.875rem;">
          <p style="margin: 0;">&copy; ${new Date().getFullYear()} CT University Grievance Portal. All rights reserved.</p>
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject: emailSubject,
      html: emailBody
    });

    console.log(`✅ OTP email sent to ${email}`);
    return { success: true, message: "OTP sent successfully" };
  } catch (error) {
    console.error("⚠️ OTP Email sending failed:", error);
    return { success: false, message: "OTP Email could not be sent" };
  }
};

// Send LinkedIn-Style Chat Message Email Notification
export const sendChatMessageEmail = async ({
  grievance,
  senderId,
  senderRole,
  senderName,
  messageText,
  hasAttachment,
  attachmentName,
}) => {
  try {
    if (!grievance) return { success: false, message: "No grievance provided" };

    const isStaffSender =
      senderRole === "staff" ||
      senderRole === "admin" ||
      (senderId && grievance.userId && senderId.toUpperCase() !== grievance.userId.toUpperCase());

    let recipientEmail = null;
    let recipientName = "User";
    let senderDisplayName = senderName || "Staff Member";
    let senderDesignation = "Department Staff Member";
    let departmentName = grievance.category || grievance.school || "University Department";
    let ticketDisplayId = grievance.userId || (grievance._id ? grievance._id.toString().slice(-6).toUpperCase() : "TICKET");

    if (isStaffSender) {
      // 1. Recipient is the student/complainant who submitted the grievance
      recipientEmail = grievance.email;
      recipientName = grievance.name || "Student";

      // Fallback lookup if student email is not on grievance document
      if (!recipientEmail && grievance.userId) {
        const studentUser = await User.findOne({ id: grievance.userId });
        if (studentUser && studentUser.email) recipientEmail = studentUser.email;
      }

      // Resolve staff's real full name & designation from database
      if (senderId) {
        const staff =
          (await StaffUser.findOne({ id: senderId })) ||
          (await User.findOne({ id: senderId })) ||
          (await StaffRecord.findOne({ id: senderId }));

        if (staff) {
          if (staff.fullName) senderDisplayName = staff.fullName;
          if (staff.adminDepartment || staff.department) {
            departmentName = staff.adminDepartment || staff.department;
          }
          if (staff.isDeptAdmin) senderDesignation = "Department Administrator";
          else if (staff.role === "admin" || staff.isMasterAdmin) senderDesignation = "Portal Administrator";
          else senderDesignation = "Department Staff Member";
        }
      }
    } else {
      // 2. Sender is student -> Recipient is the assigned staff member
      if (!grievance.assignedTo) {
        console.log("ℹ️ Chat email skipped: No staff currently assigned to this grievance.");
        return { success: false, message: "No assigned staff" };
      }

      const staff =
        (await StaffUser.findOne({ id: grievance.assignedTo })) ||
        (await User.findOne({ id: grievance.assignedTo })) ||
        (await StaffRecord.findOne({ id: grievance.assignedTo }));

      if (!staff || !staff.email) {
        console.warn(`⚠️ Chat email skipped: No email found for assigned staff "${grievance.assignedTo}"`);
        return { success: false, message: "No staff email found" };
      }

      recipientEmail = staff.email;
      recipientName = staff.fullName || "Staff Member";

      senderDisplayName = grievance.name || senderName || "Student";
      senderDesignation = grievance.studentProgram ? `Student (${grievance.studentProgram})` : "Student";
    }

    if (!recipientEmail) {
      console.warn(`⚠️ Chat email skipped: Recipient email could not be resolved.`);
      return { success: false, message: "No recipient email found" };
    }

    // 24-HOUR CHAT EMAIL RATE LIMIT: At most 1 chat notification email per recipient per grievance every 24 hours.
    // In-app notifications/sockets are delivered in real time for every message, while email is rate-limited to 24h.
    const CHAT_EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours = 86,400,000 ms
    const cooldownKey = `${grievance._id}:${recipientEmail.toLowerCase()}`;
    const now = Date.now();

    // 1. Check in-memory fast cache
    const memLastSent = chatEmailCooldowns.get(cooldownKey);
    if (memLastSent && (now - memLastSent) < CHAT_EMAIL_WINDOW_MS) {
      const hoursRemaining = Math.ceil((CHAT_EMAIL_WINDOW_MS - (now - memLastSent)) / (1000 * 60 * 60));
      console.log(`⏳ Chat email to ${recipientEmail} throttled by 24h limit (${hoursRemaining}h remaining). In-app notification active.`);
      return { success: false, throttled: true, message: "Chat email throttled by 24-hour limit" };
    }

    // 2. Check persistent timestamp on Grievance document in database
    const dbLastSent = isStaffSender ? grievance.lastChatEmailToStudent : grievance.lastChatEmailToStaff;
    if (dbLastSent && (now - new Date(dbLastSent).getTime()) < CHAT_EMAIL_WINDOW_MS) {
      const hoursRemaining = Math.ceil((CHAT_EMAIL_WINDOW_MS - (now - new Date(dbLastSent).getTime())) / (1000 * 60 * 60));
      chatEmailCooldowns.set(cooldownKey, new Date(dbLastSent).getTime());
      console.log(`⏳ Chat email to ${recipientEmail} throttled by persistent 24h limit (${hoursRemaining}h remaining). In-app notification active.`);
      return { success: false, throttled: true, message: "Chat email throttled by persistent 24-hour limit" };
    }

    // Prepare initials for LinkedIn-style avatar circle
    const initials =
      senderDisplayName
        .split(" ")
        .filter(Boolean)
        .map((part) => part[0])
        .join("")
        .substring(0, 2)
        .toUpperCase() || "GP";

    const portalUrl = getClientBaseUrl();
    const previewMessage = escapeHtml(messageText || (hasAttachment ? "Shared an attachment" : "Sent a message"));

    const emailSubject = isStaffSender
      ? `💬 ${senderDisplayName} from Grievance Portal is trying to reach you`
      : `💬 ${senderDisplayName} sent a reply on Grievance #${ticketDisplayId}`;

    const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;" cellspacing="0" cellpadding="0">
          
          <!-- TOP HERO BRAND HEADER -->
          <tr>
            <td style="background: linear-gradient(135deg, #0a66c2 0%, #004182 100%); padding: 24px 30px;">
              <table width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size: 18px; font-weight: 800; color: #ffffff; letter-spacing: 0.5px;">CT UNIVERSITY</div>
                    <div style="font-size: 11px; color: #bae6fd; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; margin-top: 2px;">Official Grievance Redressal Portal</div>
                  </td>
                  <td align="right">
                    <span style="background: rgba(255, 255, 255, 0.2); color: #ffffff; padding: 5px 12px; border-radius: 14px; font-size: 11px; font-weight: 700; letter-spacing: 0.5px;">
                      💬 NEW MESSAGE
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- MAIN BODY CONTENT -->
          <tr>
            <td style="padding: 30px 30px 24px 30px;">
              <p style="margin: 0 0 20px 0; font-size: 15px; color: #475569;">
                Hello <strong>${escapeHtml(recipientName)}</strong>,
              </p>

              <!-- LINKEDIN-STYLE SENDER INTRO -->
              <table width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px;">
                <tr>
                  <td width="52" valign="top">
                    <!-- SENDER AVATAR / INITIALS -->
                    <div style="width: 48px; height: 48px; border-radius: 50%; background: linear-gradient(135deg, #0a66c2 0%, #3b82f6 100%); color: #ffffff; font-size: 17px; font-weight: 700; line-height: 48px; text-align: center; box-shadow: 0 2px 6px rgba(10, 102, 194, 0.25);">
                      ${initials}
                    </div>
                  </td>
                  <td style="padding-left: 14px;" valign="middle">
                    <h3 style="margin: 0; color: #0f172a; font-size: 16px; font-weight: 700;">${escapeHtml(senderDisplayName)}</h3>
                    <p style="margin: 2px 0 0 0; color: #64748b; font-size: 13px;">
                      ${escapeHtml(senderDesignation)} • ${escapeHtml(departmentName)}
                    </p>
                    <p style="margin: 4px 0 0 0; color: #0a66c2; font-size: 12px; font-weight: 600;">
                      ${isStaffSender ? "is trying to reach you regarding your grievance" : "replied to the grievance chat"}
                    </p>
                  </td>
                </tr>
              </table>

              <!-- MESSAGE SPEECH BUBBLE (LinkedIn Quoted Message) -->
              <div style="background: #ffffff; border: 1px solid #cbd5e1; border-left: 5px solid #0a66c2; border-radius: 0 10px 10px 0; padding: 18px 20px; margin-bottom: 24px; box-shadow: 0 2px 8px rgba(0,0,0,0.03);">
                <div style="font-size: 11px; color: #64748b; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                  Message Preview:
                </div>
                <div style="font-size: 15px; color: #1e293b; line-height: 1.6; font-style: italic; word-break: break-word;">
                  "${previewMessage}"
                </div>
                ${
                  hasAttachment
                    ? `
                <div style="margin-top: 12px; padding-top: 10px; border-top: 1px dashed #e2e8f0; font-size: 13px; color: #0284c7; font-weight: 600;">
                  📎 Attachment: ${escapeHtml(attachmentName || "File attached")}
                </div>`
                    : ""
                }
              </div>

              <!-- GRIEVANCE TICKET META CARD -->
              <table width="100%" cellspacing="0" cellpadding="0" style="background: #f1f5f9; border-radius: 8px; padding: 12px 16px; margin-bottom: 28px; font-size: 13px; color: #334155;">
                <tr>
                  <td><strong>Ticket:</strong> #${escapeHtml(ticketDisplayId)}</td>
                  <td align="right"><strong>Department:</strong> ${escapeHtml(departmentName)}</td>
                </tr>
              </table>

              <!-- CTA BUTTON -->
              <table width="100%" cellspacing="0" cellpadding="0" style="margin-bottom: 12px;">
                <tr>
                  <td align="center">
                    <a href="${portalUrl}" target="_blank" style="background: linear-gradient(135deg, #0a66c2 0%, #004182 100%); color: #ffffff; text-decoration: none; padding: 14px 34px; border-radius: 26px; font-size: 15px; font-weight: 700; display: inline-block; box-shadow: 0 4px 12px rgba(10, 102, 194, 0.35);">
                      View Message & Reply →
                    </a>
                  </td>
                </tr>
              </table>
              <p style="text-align: center; margin: 8px 0 0 0; font-size: 12px; color: #94a3b8;">
                Quick response helps resolve grievances faster.
              </p>
            </td>
          </tr>

          <!-- EMAIL FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; padding: 22px 30px; border-top: 1px solid #e2e8f0; text-align: center; color: #94a3b8; font-size: 12px; line-height: 1.5;">
              <p style="margin: 0 0 4px 0;">This email was sent automatically by the <strong>CT University Grievance Portal</strong>.</p>
              <p style="margin: 0;">Please do not reply directly to this email address. Use the button above to log into the portal and respond in chat.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: recipientEmail,
      subject: emailSubject,
      html: emailHtml,
    });

    // Record timestamp in both memory and database
    chatEmailCooldowns.set(cooldownKey, now);
    const updateField = isStaffSender ? "lastChatEmailToStudent" : "lastChatEmailToStaff";
    await Grievance.findByIdAndUpdate(grievance._id, { [updateField]: new Date(now) }).catch((dbErr) => {
      console.error("⚠️ Failed to update chat email timestamp on grievance:", dbErr);
    });

    console.log(`✅ LinkedIn-style chat notification email sent to ${recipientEmail} from ${senderDisplayName} (24h rate limit recorded)`);
    return { success: true, message: "Email sent successfully" };
  } catch (error) {
    console.error("⚠️ Failed to send chat email notification:", error);
    return { success: false, message: error.message };
  }
};

// ============================================================================
// 📢 SEND REJECTION NOTIFICATION TO DEPARTMENT ADMIN (INFORMATIONAL ONLY)
// ============================================================================
export const sendStaffRejectionNotificationToAdmin = async ({
  grievance,
  staffName,
  staffId,
  rejectionReason,
  adminEmail,
  adminName
}) => {
  try {
    if (!adminEmail) return { success: false, message: "No admin email provided" };

    const ticketDisplayId = grievance._id ? grievance._id.toString().slice(-8).toUpperCase() : "TICKET";
    const rejectionDate = new Date().toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata"
    });

    const emailSubject = `ℹ️ Notice: Grievance #${ticketDisplayId} Rejected by ${escapeHtml(staffName)} (${escapeHtml(grievance.category)})`;

    const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          
          <!-- HEADER -->
          <tr>
            <td style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); padding: 24px 30px; color: #ffffff;">
              <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; font-weight: 700; margin-bottom: 4px;">
                CT University Grievance Portal
              </div>
              <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #ffffff;">
                Staff Grievance Rejection Notice
              </h2>
            </td>
          </tr>

          <!-- NOTICE BANNER -->
          <tr>
            <td style="padding: 20px 30px 10px 30px;">
              <div style="background-color: #eff6ff; border-left: 4px solid #3b82f6; border-radius: 6px; padding: 12px 16px; color: #1e40af; font-size: 13px; line-height: 1.5;">
                <strong>📌 Informational Notice:</strong> This email is sent to notify you that an assigned staff member from your department has rejected this grievance. <em>No administrative approval or action is required.</em>
              </div>
            </td>
          </tr>

          <!-- BODY CONTENT -->
          <tr>
            <td style="padding: 15px 30px 25px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0;">Dear <strong>${escapeHtml(adminName || "Department Admin")}</strong>,</p>
              <p>Staff member <strong>${escapeHtml(staffName)} (${escapeHtml(staffId)})</strong> has marked the following grievance as <strong>Rejected</strong> in the <strong>${escapeHtml(grievance.category)}</strong> department.</p>

              <!-- GRIEVANCE DETAILS CARD -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; margin: 18px 0; font-size: 13px;">
                <tr>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 35%;">Grievance ID</td>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">#${ticketDisplayId}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Department</td>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">${escapeHtml(grievance.category)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Student / Submitter</td>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #0f172a;">
                    ${escapeHtml(grievance.name || "Student")} ${grievance.studentRegId ? `(${escapeHtml(grievance.studentRegId)})` : ""}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Rejected By</td>
                  <td style="padding: 10px 16px; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #dc2626;">
                    ${escapeHtml(staffName)} (${escapeHtml(staffId)})
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; color: #64748b;">Date & Time</td>
                  <td style="padding: 10px 16px; color: #0f172a;">${rejectionDate} IST</td>
                </tr>
              </table>

              <!-- REJECTION REASON BOX -->
              <div style="margin-top: 16px;">
                <div style="font-weight: 700; color: #991b1b; font-size: 13px; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">
                  Reason for Rejection:
                </div>
                <div style="background-color: #fef2f2; border: 1.5px solid #fecaca; border-left: 5px solid #ef4444; border-radius: 8px; padding: 14px 16px; color: #991b1b; font-size: 14px; line-height: 1.5;">
                  ${escapeHtml(rejectionReason)}
                </div>
              </div>

              <!-- ORIGINAL GRIEVANCE SUMMARY -->
              <div style="margin-top: 20px;">
                <div style="font-weight: 600; color: #64748b; font-size: 12px; margin-bottom: 4px; text-transform: uppercase;">
                  Original Complaint Summary:
                </div>
                <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; color: #475569; font-size: 13px; font-style: italic;">
                  "${escapeHtml(grievance.message ? grievance.message.substring(0, 300) : "No description provided")}${grievance.message && grievance.message.length > 300 ? "..." : ""}"
                </div>
              </div>
            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; padding: 18px 30px; border-top: 1px solid #e2e8f0; text-align: center; color: #94a3b8; font-size: 12px; line-height: 1.5;">
              <p style="margin: 0 0 4px 0;">This is an automated departmental notification from <strong>CT University Grievance Portal</strong>.</p>
              <p style="margin: 0;">Log in to your Admin Dashboard to view full audit history.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: adminEmail,
      subject: emailSubject,
      html: emailHtml,
    });

    console.log(`✅ Staff rejection notice sent to Dept Admin ${adminEmail} for Grievance #${ticketDisplayId}`);
    return { success: true };
  } catch (error) {
    console.error("⚠️ Failed to send rejection notice to Dept Admin:", error);
    return { success: false, message: error.message };
  }
};

// ============================================================================
// 📢 SEND REJECTION NOTIFICATION TO STUDENT
// ============================================================================
export const sendGrievanceRejectionToStudent = async ({ grievance, rejectionReason, staffName }) => {
  try {
    if (!grievance.email) return { success: false, message: "No student email" };

    const ticketDisplayId = grievance._id ? grievance._id.toString().slice(-8).toUpperCase() : "TICKET";

    const emailSubject = `Update: Grievance #${ticketDisplayId} Status has been Marked as Rejected`;

    const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          
          <!-- HEADER -->
          <tr>
            <td style="background: linear-gradient(135deg, #dc2626 0%, #991b1b 100%); padding: 24px 30px; color: #ffffff;">
              <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #fecaca; font-weight: 700; margin-bottom: 4px;">
                CT University Grievance Portal
              </div>
              <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #ffffff;">
                Grievance Status: Rejected
              </h2>
            </td>
          </tr>

          <!-- BODY -->
          <tr>
            <td style="padding: 25px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0;">Dear <strong>${escapeHtml(grievance.name || "Student")}</strong>,</p>
              <p>Your grievance (Ticket <strong>#${ticketDisplayId}</strong>) under the <strong>${escapeHtml(grievance.category)}</strong> department has been reviewed and marked as <strong>Rejected</strong>.</p>

              <div style="margin: 20px 0;">
                <div style="font-weight: 700; color: #991b1b; font-size: 13px; margin-bottom: 6px; text-transform: uppercase;">
                  Reason for Rejection:
                </div>
                <div style="background-color: #fef2f2; border: 1.5px solid #fecaca; border-left: 5px solid #ef4444; border-radius: 8px; padding: 14px 16px; color: #991b1b; font-size: 14px; line-height: 1.5;">
                  ${escapeHtml(rejectionReason)}
                </div>
              </div>

              <p style="color: #64748b; font-size: 13px;">
                If you believe this was in error or require further clarification, please contact your department office or submit a revised grievance with the required details.
              </p>
            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; padding: 18px 30px; border-top: 1px solid #e2e8f0; text-align: center; color: #94a3b8; font-size: 12px; line-height: 1.5;">
              <p style="margin: 0;">CT University Grievance Portal &bull; Automated Notification</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: grievance.email,
      subject: emailSubject,
      html: emailHtml,
    });

    console.log(`✅ Rejection email sent to student ${grievance.email} for Grievance #${ticketDisplayId}`);
    return { success: true };
  } catch (error) {
    console.error("⚠️ Failed to send rejection email to student:", error);
    return { success: false, message: error.message };
  }
};

/**
 * Send Automated Routing Setup Reminder to Department Administrator
 */
export const sendRoutingReminderEmail = async ({
  toEmail,
  adminName,
  department,
  unroutedIssues = [],
  customNote = "",
  superAdminName = "Super Administrator"
}) => {
  try {
    const portalUrl = `${getClientBaseUrl()}/admin/smart-assignment`;
    const emailSubject = `⚠️ Action Required: Configure Smart Routing for ${department} Department`;

    const unroutedListHtml = unroutedIssues.length > 0
      ? unroutedIssues
          .map(
            (issue) => `
              <li style="margin-bottom: 8px; color: #334155; font-size: 14px;">
                <strong>${escapeHtml(issue.issueName)}</strong>
                <span style="font-size: 11px; background: #e2e8f0; color: #475569; padding: 2px 7px; border-radius: 999px; margin-left: 6px; font-weight: 600;">
                  ${issue.targetAudience === "staff" ? "👔 Staff" : "🎓 Student"}
                </span>
                ${issue.description ? `<br><span style="font-size: 12px; color: #64748b;">${escapeHtml(issue.description)}</span>` : ""}
              </li>`
          )
          .join("")
      : `<li style="color: #64748b; font-size: 13px;">Multiple categories currently lack routing rules.</li>`;

    const customNoteHtml = customNote && customNote.trim()
      ? `
        <div style="background-color: #eff6ff; border: 1.5px solid #bfdbfe; border-left: 4px solid #3b82f6; border-radius: 8px; padding: 14px 16px; margin: 20px 0; color: #1e3a8a; font-size: 13px; line-height: 1.5;">
          <strong style="display: block; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #2563eb; margin-bottom: 4px;">
            💬 Note from ${escapeHtml(superAdminName)}:
          </strong>
          ${escapeHtml(customNote)}
        </div>`
      : "";

    const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Smart Routing Configuration Reminder</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          
          <!-- HEADER -->
          <tr>
            <td style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); padding: 26px 30px; color: #ffffff;">
              <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #94a3b8; font-weight: 700; margin-bottom: 6px;">
                CT University Grievance Portal &bull; System Audit
              </div>
              <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #ffffff;">
                Action Required: Configure Smart Routing
              </h2>
              <div style="font-size: 13px; color: #38bdf8; margin-top: 4px; font-weight: 600;">
                Department: ${escapeHtml(department)}
              </div>
            </td>
          </tr>

          <!-- BODY -->
          <tr>
            <td style="padding: 28px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0;">Dear <strong>${escapeHtml(adminName || "Department Administrator")}</strong>,</p>
              
              <p>
                Our portal automation audit detected that several complaint categories in the 
                <strong>${escapeHtml(department)}</strong> department have been created, but 
                <strong>do not have automated staff routing rules configured</strong>.
              </p>

              <p style="background: #fffbeb; border: 1px solid #fef3c7; border-left: 4px solid #f59e0b; padding: 12px 14px; border-radius: 6px; color: #92400e; font-size: 13px; margin: 18px 0;">
                ⚠️ <strong>Impact:</strong> Inquiries or complaints submitted by students or staff under unrouted categories cannot be auto-dispatched to officers and will remain stalled in your manual queue.
              </p>

              ${customNoteHtml}

              <!-- UNROUTED CATEGORIES LIST -->
              <div style="margin: 22px 0; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px 20px;">
                <div style="font-weight: 700; color: #0f172a; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 12px;">
                  📋 Categories Requiring Staff Routing (${unroutedIssues.length}):
                </div>
                <ul style="margin: 0; padding-left: 20px;">
                  ${unroutedListHtml}
                </ul>
              </div>

              <!-- INSTRUCTIONS -->
              <div style="margin: 22px 0;">
                <div style="font-weight: 700; color: #0f172a; font-size: 13px; margin-bottom: 8px;">
                  🛠️ How to complete setup (takes ~2 minutes):
                </div>
                <ol style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px; line-height: 1.6;">
                  <li>Log in to your <strong>Department Admin Dashboard</strong>.</li>
                  <li>Click on <strong>✨ Smart Assignment</strong> in the top menu.</li>
                  <li>Go to the <strong>Routing Rules</strong> tab and click <strong>+ Create Rule</strong>.</li>
                  <li>Select the category, choose the assignment mode (Single, Round-Robin, or Pool), and select your staff officer(s).</li>
                  <li>Click <strong>Save Routing Rule</strong>.</li>
                </ol>
              </div>

              <!-- ACTION BUTTON -->
              <div style="text-align: center; margin: 30px 0 10px 0;">
                <a href="${portalUrl}" 
                   style="display: inline-block; background: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 600; font-size: 14px; box-shadow: 0 4px 10px rgba(15, 23, 42, 0.2);">
                  Go to Smart Assignment Console &rarr;
                </a>
              </div>

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; padding: 20px 30px; border-top: 1px solid #e2e8f0; text-align: center; color: #94a3b8; font-size: 12px; line-height: 1.5;">
              <p style="margin: 0 0 4px 0;">CT University Grievance & Student Welfare Administration Cell</p>
              <p style="margin: 0; font-size: 11px; color: #cbd5e1;">This is an administrative audit notification sent via CT University Grievance Portal.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: toEmail,
      subject: emailSubject,
      html: emailHtml
    });

    console.log(`✅ Routing reminder email sent to ${toEmail} for department ${department}`);
    return { success: true };
  } catch (error) {
    console.error("⚠️ Failed to send routing reminder email:", error);
    return { success: false, message: error.message };
  }
};

// ============================================================================
// ⏱️ SEND AUTO-RESOLUTION NOTIFICATION TO STUDENT (36H VERIFICATION TIMEOUT)
// ============================================================================
export const sendAutoResolutionEmailToStudent = async ({
  grievance,
  verificationWindowHours = 36,
}) => {
  try {
    if (!grievance?.email) return { success: false, message: "No student email" };
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      return { success: false, message: "Email credentials not configured" };
    }

    const ticketDisplayId = grievance._id
      ? grievance._id.toString().slice(-8).toUpperCase()
      : "TICKET";
    const portalUrl = getClientBaseUrl();
    const emailSubject = `Grievance #${ticketDisplayId} Automatically Marked as Resolved`;

    const remarksHtml = grievance.resolutionRemarks
      ? `
        <div style="margin: 18px 0;">
          <div style="font-weight: 700; color: #166534; font-size: 12px; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px;">
            Resolution Remarks:
          </div>
          <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #16a34a; border-radius: 8px; padding: 12px 14px; color: #14532d; font-size: 14px; line-height: 1.5;">
            ${escapeHtml(grievance.resolutionRemarks)}
          </div>
        </div>`
      : "";

    const emailHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #16a34a 0%, #15803d 100%); padding: 24px 30px; color: #ffffff;">
              <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #dcfce7; font-weight: 700; margin-bottom: 4px;">
                CT University Grievance Portal
              </div>
              <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #ffffff;">
                Grievance Automatically Resolved
              </h2>
            </td>
          </tr>
          <tr>
            <td style="padding: 25px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0;">Dear <strong>${escapeHtml(grievance.name || "Student")}</strong>,</p>
              <p>
                No verification response was received within the <strong>${verificationWindowHours}-hour</strong> verification window for your grievance
                (Ticket <strong>#${ticketDisplayId}</strong>) under <strong>${escapeHtml(grievance.category || "General")}</strong>.
              </p>
              <p>
                As per portal policy, this grievance has now been automatically marked as <strong>Resolved</strong>.
              </p>
              ${remarksHtml}
              <p style="color: #475569; font-size: 13px;">
                You can log in to your dashboard at <a href="${portalUrl}" style="color: #2563eb;">${escapeHtml(portalUrl)}</a> to view the details and rate the resolution.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 18px 30px; border-top: 1px solid #e2e8f0; text-align: center; color: #94a3b8; font-size: 12px; line-height: 1.5;">
              <p style="margin: 0;">CT University Grievance Portal &bull; Automated Notification</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: grievance.email,
      subject: emailSubject,
      html: emailHtml,
    });

    console.log(`✅ Auto-resolution email sent to ${grievance.email} for Grievance #${ticketDisplayId}`);
    return { success: true };
  } catch (error) {
    console.error("⚠️ Failed to send auto-resolution email:", error);
    return { success: false, message: error.message };
  }
};

export default transporter;
