import User from "../models/UserModel.js"; // Legacy - kept for backup
import StudentRecord from "../models/StudentRecord.js"; // NEW: Student validation
import StaffRecord from "../models/StaffRecord.js"; // NEW: Staff/Admin validation
import StudentUser from "../models/StudentUser.js"; // NEW: Student users
import StaffUser from "../models/StaffUser.js"; // NEW: Staff/Admin users
import AdminStaffModel from "../models/AdminStaffModel.js";
import PendingRegistration from "../models/PendingRegistration.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { sendEmailOtp } from "../utils/emailService.js";
import { syncSingleStudentRegistration, syncSingleStaffRegistration } from "../utils/registrationSyncService.js";
import { invalidateComparisonCache } from "./registeredUserController.js";
import { mergeAdminDepartmentPermissions } from "../utils/departmentAdminAccess.js";


const sendSms = async (phone, otp, customMessage = null) => {
  try {
    if (!phone) return null;
    let digits = phone.toString().replace(/\D/g, "");
    if (digits.length > 10 && digits.startsWith("91")) {
      digits = digits.slice(2);
    } else if (digits.length > 10 && digits.startsWith("0")) {
      digits = digits.slice(1);
    }
    const clean10 = digits.slice(-10);
    const formattedPhone = "91" + clean10;

    const message = customMessage || `Dear User, Your One-Time Password (OTP) for registering on the CT University Grievance Portal is: ${otp} - CTU Support Team`;
    const encodedMessage = encodeURIComponent(message);

    const url = `${process.env.SMS_API_URL}&number=${encodeURIComponent(formattedPhone)}&text=${encodedMessage}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    const data = await response.text();
    
    console.log("✅ SMS API Called for:", formattedPhone);
    console.log("✅ SMS Response:", data);
    
    return data;
  } catch (error) {
    console.error("SMS API Network Error:", error.message);
    return null;
  }
};

// =================================================
// 🔍 REAL-TIME CHECK STUDENT ID / CTU ID REQUIREMENT
// =================================================
export const checkStudentId = async (req, res) => {
  try {
    const rawId = req.params.id;
    if (!rawId) {
      return res.status(400).json({ message: "Registration Number / ID is required" });
    }

    const safeId = rawId.toString().trim().toUpperCase();

    // Look up in StudentRecord by registration ID first, fallback to ctuId
    let record = await StudentRecord.findOne({ id: safeId });
    if (!record) {
      record = await StudentRecord.findOne({ ctuId: safeId });
    }

    if (!record) {
      return res.status(404).json({
        exists: false,
        message: "Registration Number not found in University Student Records. Please contact university support."
      });
    }

    const recId = (record.id || "").toString().trim().toUpperCase();
    const recCtuId = (record.ctuId || "").toString().trim().toUpperCase();

    // Rule: If record.ctuId exists, is not empty, and is NOT equal to record.id,
    // the student has a distinct CTU ID and must provide it.
    const requiresCtuId = Boolean(recCtuId && recCtuId !== recId);

    // Check if student is already registered & verified
    const registeredUser = await StudentUser.findOne({
      $or: [{ id: recId }, { ctuId: recCtuId }, { id: safeId }, { ctuId: safeId }]
    });

    const isAlreadyRegistered = Boolean(registeredUser && registeredUser.isVerified);

    return res.status(200).json({
      exists: true,
      requiresCtuId,
      isAlreadyRegistered,
      resolvedId: recId
    });
  } catch (error) {
    console.error("Check Student ID Error:", error);
    return res.status(500).json({ message: "Server error checking Student ID" });
  }
};

// =================================================
// 1️⃣ REGISTER REQUEST (SEND DUAL OTP) - UPDATED FOR SEPARATED DATA
// =================================================
export const registerRequest = async (req, res) => {
  try {
    const { email, password, id, ctuId, phone, role } = req.body;
    const safeId = (id || "").toString().trim().toUpperCase();
    const safeCtuId = (ctuId || "").toString().trim().toUpperCase();
    const cleanEmail = (email || "").toString().toLowerCase().trim();
    let cleanPhone = (phone || "").toString().replace(/\D/g, "");
    if (cleanPhone.length > 10 && cleanPhone.startsWith("91")) {
      cleanPhone = cleanPhone.slice(2);
    } else if (cleanPhone.length > 10 && cleanPhone.startsWith("0")) {
      cleanPhone = cleanPhone.slice(1);
    }
    cleanPhone = cleanPhone.slice(-10);
    const userRole = role ? role.toLowerCase().trim() : "student";

    // Check if user already exists in either collection
    let existingUser = null;
    if (userRole === "student") {
      const orConditions = [{ email: cleanEmail }, { id: safeId }, { ctuId: safeId }];
      if (safeCtuId) orConditions.push({ id: safeCtuId }, { ctuId: safeCtuId });
      existingUser = await StudentUser.findOne({ $or: orConditions });
    } else {
      existingUser = await StaffUser.findOne({ $or: [{ email: cleanEmail }, { id: safeId }] });
    }

    // Also check legacy User collection
    if (!existingUser) {
      const legacyConditions = [{ email: cleanEmail }, { id: safeId }];
      if (safeCtuId) legacyConditions.push({ ctuId: safeCtuId });
      existingUser = await User.findOne({ $or: legacyConditions });
    }

    // User exists check ENABLED (Testing mode disabled)
    if (existingUser && existingUser.isVerified) {
      return res.status(400).json({ message: "User already exists. Please log in." });
    }

    // ✅ Validate ID against official records (StudentRecord for students, StaffRecord for staff/admin)
    let validRecord = null;
    if (userRole === "student") {
      validRecord = await StudentRecord.findOne({ id: safeId });
      if (!validRecord) {
        validRecord = await StudentRecord.findOne({ ctuId: safeId });
      }
    } else {
      validRecord = await StaffRecord.findOne({ id: safeId });
    }

    if (!validRecord) {
      return res.status(403).json({ message: `ID not found in University ${userRole === "student" ? "Student" : "Staff"} Records.` });
    }

    const recRegId = (validRecord.id || "").toString().trim().toUpperCase();
    const recCtuId = (validRecord.ctuId || "").toString().trim().toUpperCase();
    const requiresCtuId = Boolean(userRole === "student" && recCtuId && recCtuId !== recRegId);

    // 🔒 Enforce CTU ID verification if student has a distinct CTU ID
    if (requiresCtuId) {
      if (!safeCtuId) {
        return res.status(400).json({ message: "CTU ID is required for your registration number." });
      }
      if (safeCtuId !== recCtuId) {
        return res.status(400).json({ message: "Entered CTU ID does not match university records for this student." });
      }
    }

    const finalStudentId = recRegId || safeId;
    const finalCtuId = recCtuId || (requiresCtuId ? safeCtuId : finalStudentId);

    // Generate OTPs
    const phoneOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const emailOtp = Math.floor(100000 + Math.random() * 900000).toString();

    // Hash Password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Prepare pending registration data based on role
    // NOTE: User is NOT added to StudentUser, StaffUser, or User until OTP is verified!
    const targetId = userRole === "student" ? finalStudentId : safeId;
    const studentSchool = req.body.department || req.body.school || validRecord.school || "";
    const studentProgram = validRecord.program || req.body.program || studentSchool;
    const staffDept = req.body.department || validRecord.department || "";
    const staffCategory = validRecord?.staffType || "Non-Teaching";

    const pendingData = {
      id: targetId,
      email: cleanEmail,
      phone: cleanPhone || phone || "",
      password: hashedPassword,
      fullName: validRecord.fullName || req.body.fullName || "",
      role: userRole,
      otp: emailOtp,
      otpExpires: Date.now() + 10 * 60 * 1000,
      phoneOtp: phoneOtp,
      phoneOtpExpires: Date.now() + 10 * 60 * 1000,
      ctuId: userRole === "student" ? finalCtuId : "",
      school: userRole === "student" ? studentSchool : "",
      department: userRole === "student" ? studentSchool : staffDept,
      program: userRole === "student" ? studentProgram : "",
      studentType: userRole === "student" ? (validRecord.studentType || req.body.studentType || "") : "",
      staffDepartment: userRole === "student" ? "" : staffDept,
      staffType: userRole === "student" ? "Non-Teaching" : staffCategory,
      createdAt: new Date(),
    };

    // Save strictly to temporary PendingRegistration (auto-expires in 15 mins via TTL)
    await PendingRegistration.findOneAndUpdate(
      { id: targetId },
      pendingData,
      { upsert: true, new: true }
    );

    // 📱 Send Phone OTP via Innuvis API & 📧 Send Email OTP concurrently
    const dispatchPromises = [];
    if (cleanPhone) {
      dispatchPromises.push(
        sendSms(cleanPhone, phoneOtp).catch((err) => console.error("SMS Dispatch Error:", err))
      );
    }
    if (cleanEmail) {
      dispatchPromises.push(
        sendEmailOtp(cleanEmail, emailOtp).catch((err) => console.error("Email Dispatch Error:", err))
      );
    }

    // Run dispatch concurrently to prevent reverse-proxy timeout
    await Promise.allSettled(dispatchPromises);

    // 🔐 Log OTP prominently in terminal
    if (global.logOTP) global.logOTP("REGISTRATION", cleanEmail, emailOtp, phoneOtp);
    
    res.status(200).json({ message: `Verification codes sent to ${cleanPhone || phone} and ${cleanEmail}` });

  } catch (err) {
    console.error("Register Error:", err);
    res.status(500).json({ message: err.message });
  }
};

// =================================================
// 2️⃣ VERIFY REGISTRATION (DUAL CHECK) - UPDATED FOR SEPARATED DATA
// =================================================
export const verifyRegistration = async (req, res) => {
  try {
    const { email, otpEmail, otpPhone, id, formData } = req.body;
    const cleanEmail = (email || formData?.email || "").toString().toLowerCase().trim();
    const safeId = (id || formData?.id || "").toString().trim().toUpperCase();

    if (!cleanEmail && !safeId) {
      return res.status(400).json({ message: "Email or University ID is required" });
    }

    const submittedPhoneOtp = (otpPhone || "").toString().trim();
    const submittedEmailOtp = (otpEmail || "").toString().trim();

    // 1️⃣ First look for temporary record in PendingRegistration
    const pendingQuery = safeId && cleanEmail
      ? { $or: [{ email: cleanEmail }, { id: safeId }, { ctuId: safeId }] }
      : (safeId ? { $or: [{ id: safeId }, { ctuId: safeId }] } : { email: cleanEmail });

    const pending = await PendingRegistration.findOne(pendingQuery);

    if (pending) {
      // Validate Phone OTP
      if (pending.phoneOtp !== submittedPhoneOtp || pending.phoneOtpExpires < Date.now()) {
        return res.status(400).json({ message: "Invalid or expired Phone OTP" });
      }

      // Validate Email OTP
      if (pending.otp !== submittedEmailOtp || pending.otpExpires < Date.now()) {
        return res.status(400).json({ message: "Invalid or expired Email OTP" });
      }

      // ✅ Valid OTPs! NOW, and ONLY NOW, add user to active database collections
      const isStudent = pending.role === "student";
      let user;

      if (isStudent) {
        const studentData = {
          id: pending.id,
          ctuId: pending.ctuId,
          fullName: pending.fullName,
          email: pending.email,
          phone: pending.phone,
          password: pending.password,
          role: "student",
          isVerified: true,
          school: pending.school,
          department: pending.department,
          program: pending.program,
          studentType: pending.studentType,
        };
        user = await StudentUser.findOneAndUpdate({ id: pending.id }, studentData, { upsert: true, new: true });

        // Update StudentRecord if any academic info was missing
        const sRec = await StudentRecord.findOne({ id: pending.id });
        if (sRec) {
          let ch = false;
          if (!sRec.school && pending.school) { sRec.school = pending.school; ch = true; }
          if (!sRec.department && pending.department) { sRec.department = pending.department; ch = true; }
          if (!sRec.program && pending.program) { sRec.program = pending.program; ch = true; }
          if (ch) await sRec.save();
        }
      } else {
        const staffData = {
          id: pending.id,
          fullName: pending.fullName,
          email: pending.email,
          phone: pending.phone,
          password: pending.password,
          role: "staff",
          isVerified: true,
          staffDepartment: pending.staffDepartment || pending.department,
          department: pending.department || pending.staffDepartment,
          staffType: pending.staffType || "Non-Teaching",
          isDeptAdmin: false,
          adminDepartment: "",
          adminDepartments: [],
          isMasterAdmin: false,
        };
        user = await StaffUser.findOneAndUpdate({ id: pending.id }, staffData, { upsert: true, new: true });
        await AdminStaffModel.deleteOne({ id: pending.id });

        const stRec = await StaffRecord.findOne({ id: pending.id });
        if (stRec && !stRec.department && (pending.staffDepartment || pending.department)) {
          stRec.department = pending.staffDepartment || pending.department;
          await stRec.save();
        }
      }

      // Also save to legacy User collection as verified backup
      await User.findOneAndUpdate(
        { id: pending.id },
        {
          id: pending.id,
          ctuId: pending.ctuId,
          fullName: pending.fullName,
          email: pending.email,
          phone: pending.phone,
          password: pending.password,
          role: pending.role,
          isVerified: true,
          school: pending.school,
          department: pending.department,
          program: pending.program,
          staffDepartment: pending.staffDepartment,
          staffType: pending.staffType,
          isDeptAdmin: false,
          adminDepartment: "",
          adminDepartments: [],
          isMasterAdmin: false,
        },
        { upsert: true, new: true }
      );

      // Clean up temporary pending registration document
      await PendingRegistration.deleteMany({
        $or: [{ id: pending.id }, { email: pending.email }]
      });

      // 🔥 Immediate sync to StudentRecord / StaffRecord for instant zero-lag comparison
      try {
        if (isStudent) {
          await syncSingleStudentRegistration(user, true);
        } else {
          await syncSingleStaffRegistration(user, true);
        }
        invalidateComparisonCache();
      } catch (syncErr) {
        console.warn("Non-fatal registration sync error:", syncErr.message);
      }

      return res.status(200).json({ message: "Account verified successfully! You can now login." });
    }

    // 2️⃣ Fallback for any legacy/in-flight records in StudentUser or StaffUser
    const userQuery = safeId && cleanEmail
      ? { $or: [{ email: cleanEmail }, { id: safeId }, { ctuId: safeId }] }
      : (safeId ? { $or: [{ id: safeId }, { ctuId: safeId }] } : { email: cleanEmail });

    let user = await StudentUser.findOne(userQuery);
    let isStudent = true;

    if (!user) {
      user = await StaffUser.findOne(userQuery);
      isStudent = false;
    }

    // Fallback to legacy User
    if (!user) {
      user = await User.findOne(userQuery);
      isStudent = null; // Unknown, use legacy
    }

    if (!user) return res.status(400).json({ message: "User not found or registration session expired. Please register again." });

    // Validate Phone OTP
    if (user.phoneOtp !== submittedPhoneOtp || user.phoneOtpExpires < Date.now()) {
      return res.status(400).json({ message: "Invalid or expired Phone OTP" });
    }

    // Validate Email OTP
    if (user.otp !== submittedEmailOtp || user.otpExpires < Date.now()) {
      return res.status(400).json({ message: "Invalid or expired Email OTP" });
    }

    // ✅ Success - Update verification status
    user.isVerified = true;
    user.otp = undefined;
    user.otpExpires = undefined;
    user.phoneOtp = undefined;
    user.phoneOtpExpires = undefined;
    await user.save();

    // Also update legacy User collection for sync
    await User.findOneAndUpdate(
      userQuery,
      { isVerified: true, otp: undefined, otpExpires: undefined, phoneOtp: undefined, phoneOtpExpires: undefined }
    );

    // 🔥 Immediate sync to StudentRecord / StaffRecord for instant zero-lag comparison
    try {
      if (user.role === "student" || isStudent === true) {
        await syncSingleStudentRegistration(user, true);
      } else {
        await syncSingleStaffRegistration(user, true);
      }
      invalidateComparisonCache();
    } catch (syncErr) {
      console.warn("Non-fatal registration sync error:", syncErr.message);
    }

    res.status(200).json({ message: "Account verified successfully! You can now login." });

  } catch (err) {
    console.error("Verification Error:", err);
    res.status(500).json({ message: err.message });
  }
};

// =================================================
// 🛡️ AUTHORITATIVE ROLE DETERMINATION HELPER
// =================================================
export const getAuthoritativeUserRole = (staffUser, studentUser, legacyUser) => {
  const safeId = String(staffUser?.id || studentUser?.id || legacyUser?.id || "").trim().toUpperCase();

  // 1. Super / Master Admin check
  if (
    staffUser?.isMasterAdmin ||
    legacyUser?.isMasterAdmin ||
    safeId === "10001"
  ) {
    return "admin";
  }

  // 2. Department Admin check
  if (
    staffUser?.isDeptAdmin ||
    staffUser?.role === "admin" ||
    legacyUser?.isDeptAdmin ||
    legacyUser?.role === "admin"
  ) {
    return "admin";
  }

  // 3. Student Check
  if (studentUser || legacyUser?.role === "student" || legacyUser?.school || legacyUser?.program) {
    return "student";
  }

  // 4. Staff Check
  if (staffUser || legacyUser?.role === "staff" || legacyUser?.staffDepartment) {
    return "staff";
  }

  // 5. Fallback based on ID format: 5 digits = staff, 8+ digits = student
  if (safeId.length === 5) return "staff";

  return "student";
};

// =================================================
// 3️⃣ LOGIN USER - STEP 1 (Credentials -> 2FA) - UPDATED FOR SEPARATED DATA
// =================================================
export const loginUser = async (req, res) => {
  try {
    const { id, password, role } = req.body;
    if (!id || !password) {
      return res.status(400).json({ message: "User ID and password are required" });
    }
    const safeId = id.toString().trim().toUpperCase();
    const userRole = role ? role.toLowerCase().trim() : null;

    // Search across collections in parallel to authoritatively locate user record
    const [studentUser, staffUser, legacyUser] = await Promise.all([
      StudentUser.findOne({ $or: [{ id: safeId }, { ctuId: safeId }] }),
      StaffUser.findOne({ id: safeId }),
      User.findOne({ $or: [{ id: safeId }, { ctuId: safeId }] })
    ]);

    const user = staffUser || studentUser || legacyUser;
    if (!user) {
      return res.status(404).json({
        message: "User not found, please register yourself.",
        notRegistered: true
      });
    }

    if (!user.isVerified) return res.status(403).json({ message: "Account not verified. Please complete your registration." });

    // Authoritatively determine user's actual role from database records
    const actualRole = getAuthoritativeUserRole(staffUser, studentUser, legacyUser);

    // 🛡️ Strict Role Check: If user selected a role tab that mismatches their actual role, reject with 403
    if (userRole && userRole !== actualRole) {
      const correctOption = actualRole === "admin" ? "Admin" : (actualRole === "staff" ? "Staff" : "Student");
      const roleName = actualRole === "admin" ? "an Administrator" : (actualRole === "staff" ? "University Staff" : "a Student");

      return res.status(403).json({
        message: `❌ Access Denied: This account is registered as ${roleName}. Please select the '${correctOption}' option on the left to log in.`,
        actualRole,
        selectedRole: userRole
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: "Invalid password" });

    const isMaster = (actualRole === "admin") && (user.isMasterAdmin || legacyUser?.isMasterAdmin || safeId === "10001");
    const isDept = (actualRole === "admin") && (user.isDeptAdmin || legacyUser?.isDeptAdmin || false);

    let effectiveAdminDept = "";
    let effectiveAdminDepts = [];
    if (actualRole === "admin") {
      const rawAdminDept = user.adminDepartment || legacyUser?.adminDepartment || "";
      effectiveAdminDepts = Array.isArray(user.adminDepartments) && user.adminDepartments.length > 0
        ? user.adminDepartments
        : (Array.isArray(legacyUser?.adminDepartments) && legacyUser.adminDepartments.length > 0 ? legacyUser.adminDepartments : (rawAdminDept ? [rawAdminDept] : []));
      effectiveAdminDept = rawAdminDept || effectiveAdminDepts[0] || "";
    } else if (actualRole === "staff") {
      // Regular staff only has adminDepartment if explicitly assigned to a team
      effectiveAdminDept = user.adminDepartment || "";
      effectiveAdminDepts = [];
    }

    const effectiveDeptAdminPermissions = (actualRole === "admin")
      ? mergeAdminDepartmentPermissions(user.adminDepartmentPermissions, legacyUser?.adminDepartmentPermissions)
      : [];

    const resolvedDept = (actualRole === "student")
      ? (user.school || user.department || user.program || legacyUser?.school || "")
      : (user.staffDepartment || legacyUser?.staffDepartment || user.department || legacyUser?.department || effectiveAdminDept || "");

    // Generate Token with strictly authoritative role info
    const tokenPayload = {
      id: user.id,
      role: actualRole,
      isDeptAdmin: isDept,
      adminDepartment: effectiveAdminDept,
      adminDepartments: effectiveAdminDepts,
      adminDepartmentPermissions: effectiveDeptAdminPermissions,
      isMasterAdmin: isMaster
    };

    const token = jwt.sign(
      tokenPayload,
      process.env.JWT_SECRET || "fallback_secret_key_123",
      { expiresIn: "7d" }
    );

    // Response Data
    res.status(200).json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        role: actualRole,
        fullName: user.fullName || legacyUser?.fullName || "",
        isDeptAdmin: isDept,
        adminDepartment: effectiveAdminDept,
        adminDepartments: effectiveAdminDepts,
        adminDepartmentPermissions: effectiveDeptAdminPermissions,
        isMasterAdmin: isMaster,
        school: user.school || legacyUser?.school || "",
        program: user.program || legacyUser?.program || "",
        department: resolvedDept,
        delegatedPermissions: user.delegatedPermissions || legacyUser?.delegatedPermissions || {
          allowStudentRecords: false,
          allowStaffRecords: false,
          allowRegisteredStudents: false,
          allowRegisteredStaff: false
        }
      },
    });

  } catch (err) {
    console.error("Login Error:", err);
    res.status(500).json({ message: err.message });
  }
};

// =================================================
// 4️⃣ LOGIN USER - STEP 2 (Verify OTP -> Token) - UPDATED FOR SEPARATED DATA
// =================================================
export const verifyLogin = async (req, res) => {
  try {
    const { id, otp, role } = req.body;
    if (!id || !otp) {
      return res.status(400).json({ message: "User ID and OTP are required" });
    }
    const safeId = id.toString().trim().toUpperCase();
    const userRole = role ? role.toLowerCase().trim() : null;

    const [studentUser, staffUser, legacyUser] = await Promise.all([
      StudentUser.findOne({ $or: [{ id: safeId }, { ctuId: safeId }] }),
      StaffUser.findOne({ id: safeId }),
      User.findOne({ $or: [{ id: safeId }, { ctuId: safeId }] })
    ]);

    const user = staffUser || studentUser || legacyUser;
    if (!user) return res.status(404).json({ message: "User not found, please register yourself.", notRegistered: true });

    if (user.otp !== otp || user.otpExpires < Date.now()) {
      return res.status(400).json({ message: "Invalid or expired Login OTP" });
    }

    // Clear OTP
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save();
    if (staffUser && user !== staffUser) {
      staffUser.otp = undefined;
      staffUser.otpExpires = undefined;
      await staffUser.save().catch(() => {});
    }
    if (studentUser && user !== studentUser) {
      studentUser.otp = undefined;
      studentUser.otpExpires = undefined;
      await studentUser.save().catch(() => {});
    }

    // Authoritatively determine user's actual role from database records
    const actualRole = getAuthoritativeUserRole(staffUser, studentUser, legacyUser);

    // 🛡️ Strict Role Check: If user selected a role tab that mismatches their actual role, reject with 403
    if (userRole && userRole !== actualRole) {
      const correctOption = actualRole === "admin" ? "Admin" : (actualRole === "staff" ? "Staff" : "Student");
      const roleName = actualRole === "admin" ? "an Administrator" : (actualRole === "staff" ? "University Staff" : "a Student");

      return res.status(403).json({
        message: `❌ Access Denied: This account is registered as ${roleName}. Please select the '${correctOption}' option on the left to log in.`,
        actualRole,
        selectedRole: userRole
      });
    }

    const isMaster = (actualRole === "admin") && (user.isMasterAdmin || legacyUser?.isMasterAdmin || safeId === "10001");
    const isDept = (actualRole === "admin") && (user.isDeptAdmin || legacyUser?.isDeptAdmin || false);

    let effectiveAdminDept = "";
    let effectiveAdminDepts = [];
    if (actualRole === "admin") {
      const rawAdminDept = user.adminDepartment || legacyUser?.adminDepartment || "";
      effectiveAdminDepts = Array.isArray(user.adminDepartments) && user.adminDepartments.length > 0
        ? user.adminDepartments
        : (Array.isArray(legacyUser?.adminDepartments) && legacyUser.adminDepartments.length > 0 ? legacyUser.adminDepartments : (rawAdminDept ? [rawAdminDept] : []));
      effectiveAdminDept = rawAdminDept || effectiveAdminDepts[0] || "";
    } else if (actualRole === "staff") {
      // Regular staff only has adminDepartment if explicitly assigned to a team
      effectiveAdminDept = user.adminDepartment || "";
      effectiveAdminDepts = [];
    }

    const effectiveDeptAdminPermissions = (actualRole === "admin")
      ? mergeAdminDepartmentPermissions(user.adminDepartmentPermissions, legacyUser?.adminDepartmentPermissions)
      : [];

    const resolvedDept = (actualRole === "student")
      ? (user.school || user.department || user.program || legacyUser?.school || "")
      : (user.staffDepartment || legacyUser?.staffDepartment || user.department || legacyUser?.department || effectiveAdminDept || "");

    // Generate Token with strictly authoritative role info
    const tokenPayload = {
      id: user.id,
      role: actualRole,
      isDeptAdmin: isDept,
      adminDepartment: effectiveAdminDept,
      adminDepartments: effectiveAdminDepts,
      adminDepartmentPermissions: effectiveDeptAdminPermissions,
      isMasterAdmin: isMaster,
      delegatedPermissions: user.delegatedPermissions || legacyUser?.delegatedPermissions || {}
    };

    const token = jwt.sign(
      tokenPayload,
      process.env.JWT_SECRET || "fallback_secret_key_123",
      { expiresIn: "7d" }
    );

    // Response Data
    res.status(200).json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        role: actualRole,
        fullName: user.fullName || legacyUser?.fullName || "",
        isDeptAdmin: isDept,
        adminDepartment: effectiveAdminDept,
        adminDepartments: effectiveAdminDepts,
        adminDepartmentPermissions: effectiveDeptAdminPermissions,
        isMasterAdmin: isMaster,
        school: user.school || legacyUser?.school || "",
        program: user.program || legacyUser?.program || "",
        department: resolvedDept,
        delegatedPermissions: user.delegatedPermissions || legacyUser?.delegatedPermissions || {
          allowStudentRecords: false,
          allowStaffRecords: false,
          allowRegisteredStudents: false,
          allowRegisteredStaff: false
        }
      },
    });

  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// =================================================
// 🛡️ CONTACT MASKING HELPERS (Half-Masked)
// =================================================
export const maskPhone = (phone) => {
  if (!phone) return "";
  const cleaned = phone.toString().trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length <= 4) return digits;

  // For 10-digit Indian numbers: show first 2 and last 3, mask middle 5 (e.g. +91 83•••••144)
  const last10 = digits.slice(-10);
  const start = last10.slice(0, 2);
  const end = last10.slice(-3);
  const maskedCount = Math.max(3, last10.length - start.length - end.length);
  return `+91 ${start}${"•".repeat(maskedCount)}${end}`;
};

export const maskEmail = (email) => {
  if (!email || !email.includes("@")) return "";
  const [local, domain] = email.trim().toLowerCase().split("@");
  if (local.length <= 2) {
    return `${local[0]}•@${domain}`;
  }
  const visibleStart = Math.min(3, Math.ceil(local.length / 3));
  const visibleEnd = local.length > 5 ? 2 : 1;
  const start = local.slice(0, visibleStart);
  const end = local.slice(-visibleEnd);
  const maskedCount = Math.max(3, local.length - visibleStart - visibleEnd);
  return `${start}${"•".repeat(maskedCount)}${end}@${domain}`;
};

// =================================================
// 5️⃣ FORGOT PASSWORD (ID -> Send OTP strictly via Email)
// =================================================
export const forgotPassword = async (req, res) => {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ message: "University ID is required." });
    }
    const safeId = id.toString().trim().toUpperCase();

    // Find user across collections in parallel
    const [studentUser, staffUser, legacyUser] = await Promise.all([
      StudentUser.findOne({ id: safeId }),
      StaffUser.findOne({ id: safeId }),
      User.findOne({ id: safeId })
    ]);

    const user = staffUser || studentUser || legacyUser;
    if (!user) {
      return res.status(404).json({ message: "No registered user found with this University ID." });
    }

    let email = user.email || staffUser?.email || studentUser?.email || legacyUser?.email || "";

    // Fallback to official records if email is missing on user document
    if (!email) {
      const [studentRecord, staffRecord] = await Promise.all([
        StudentRecord.findOne({ id: safeId }),
        StaffRecord.findOne({ id: safeId })
      ]);
      email = studentRecord?.email || staffRecord?.email || "";
    }

    if (!email) {
      return res.status(400).json({ message: "No registered email address found for this account. Please contact Administrator." });
    }

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    // Hash OTP before storing
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expires = Date.now() + 10 * 60 * 1000; // 10 minutes

    const updatePayload = { resetOtp: hashedOtp, resetOtpExpires: expires };
    await Promise.all([
      StudentUser.updateOne({ id: safeId }, updatePayload),
      StaffUser.updateOne({ id: safeId }, updatePayload),
      User.updateOne({ id: safeId }, updatePayload)
    ]);

    const maskedEmail = maskEmail(email);

    // Send OTP strictly via Email (saves SMS API cost)
    if (global.logOTP) global.logOTP("PASSWORD RESET (EMAIL)", email, otp);
    console.log(`🔑 [PASSWORD RESET OTP] ID: ${safeId} | Email: ${email} | OTP: ${otp}`);
    const emailResult = await sendEmailOtp(email, otp, "🔐 Your Password Reset OTP - Grievance Portal", "to reset your password");

    if (emailResult && emailResult.success === false) {
      return res.status(500).json({ message: "Failed to send reset email. Please try again later or contact support." });
    }

    return res.status(200).json({
      message: `Password reset OTP has been sent to your registered email (${maskedEmail}).`,
      id: safeId,
      maskedEmail
    });

  } catch (err) {
    console.error("Forgot Password Error:", err);
    res.status(500).json({ message: "Failed to process forgot password request." });
  }
};

// =================================================
// 5️⃣b VERIFY RESET OTP (Validates OTP before password fields are shown)
// =================================================
export const verifyResetOtp = async (req, res) => {
  try {
    const { id, otp } = req.body;
    if (!id || !otp) {
      return res.status(400).json({ message: "University ID and OTP are required." });
    }
    const safeId = id.toString().trim().toUpperCase();

    const [studentUser, staffUser, legacyUser] = await Promise.all([
      StudentUser.findOne({ id: safeId, resetOtpExpires: { $gt: Date.now() } }),
      StaffUser.findOne({ id: safeId, resetOtpExpires: { $gt: Date.now() } }),
      User.findOne({ id: safeId, resetOtpExpires: { $gt: Date.now() } })
    ]);

    const user = staffUser || studentUser || legacyUser;
    if (!user || !user.resetOtp) {
      return res.status(400).json({ message: "Invalid or expired OTP. Please request a new OTP code." });
    }

    const isOtpValid = await bcrypt.compare(otp.toString().trim(), user.resetOtp);
    if (!isOtpValid) {
      return res.status(400).json({ message: "Incorrect OTP code. Please check your email and try again." });
    }

    return res.status(200).json({
      message: "✅ OTP verified successfully! Now set your new password.",
      valid: true
    });
  } catch (err) {
    console.error("Verify Reset OTP Error:", err);
    res.status(500).json({ message: "Failed to verify OTP. Please try again." });
  }
};

// =================================================
// 6️⃣ RESET PASSWORD (Verify OTP -> New Password)
// =================================================
export const resetPassword = async (req, res) => {
  try {
    const { id, otp, newPassword } = req.body;
    if (!id || !otp || !newPassword) {
      return res.status(400).json({ message: "University ID, OTP, and new password are required." });
    }
    const safeId = id.toString().trim().toUpperCase();

    // Find user across collections with valid OTP
    const [studentUser, staffUser, legacyUser] = await Promise.all([
      StudentUser.findOne({ id: safeId, resetOtpExpires: { $gt: Date.now() } }),
      StaffUser.findOne({ id: safeId, resetOtpExpires: { $gt: Date.now() } }),
      User.findOne({ id: safeId, resetOtpExpires: { $gt: Date.now() } })
    ]);

    const user = staffUser || studentUser || legacyUser;
    if (!user || !user.resetOtp) {
      return res.status(400).json({ message: "Invalid or expired OTP. Please request a new OTP code." });
    }

    const isOtpValid = await bcrypt.compare(otp.toString().trim(), user.resetOtp);
    if (!isOtpValid) {
      return res.status(400).json({ message: "Incorrect OTP code. Please check and try again." });
    }

    if (newPassword.length < 3) {
      return res.status(400).json({ message: "Password must be at least 3 characters." });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const updateDoc = {
      $set: { password: hashedPassword },
      $unset: { resetOtp: "", resetOtpExpires: "" }
    };

    // Update across all collections to stay in sync
    await Promise.all([
      StudentUser.updateOne({ id: safeId }, updateDoc),
      StaffUser.updateOne({ id: safeId }, updateDoc),
      User.updateOne({ id: safeId }, updateDoc)
    ]);

    res.status(200).json({ message: "✅ Password reset successfully. You can now login with your new password." });

  } catch (err) {
    console.error("Reset Password Error:", err);
    res.status(500).json({ message: "Password reset failed. Please try again." });
  }
};

// =================================================
// 7️⃣ GET USER PROFILE
// =================================================
export const getUserProfile = async (req, res) => {
  try {
    const userId = req.user.id?.toString().trim().toUpperCase();
    let user = await StaffUser.findOne({ id: userId });
    let isStaffOrAdmin = true;

    if (!user) {
      user = await StudentUser.findOne({ id: userId });
      isStaffOrAdmin = false;
    }
    if (!user) {
      user = await User.findOne({ id: userId });
      isStaffOrAdmin = user?.role !== "student";
    }

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    let dept = "";
    let studentSchool = "";
    let studentProgram = "";

    if (!isStaffOrAdmin) {
      const studentRec = await StudentRecord.findOne({ id: userId });
      studentSchool = user.school || studentRec?.school || "";
      studentProgram = user.program || studentRec?.program || "";
      dept = studentSchool || studentProgram || "";
    } else if (user.isMasterAdmin) {
      dept = user.adminDepartment || user.staffDepartment || "Super Admin";
    } else {
      dept = user.adminDepartment || user.staffDepartment || "";
    }

    res.json({
      id: user.id,
      fullName: user.fullName || "",
      email: user.email || "",
      phone: user.phone || "",
      role: isStaffOrAdmin ? (user.role || "staff") : "student",
      school: studentSchool,
      program: studentProgram,
      department: dept,
      adminDepartment: user.adminDepartment || "",
      adminDepartments: Array.isArray(user.adminDepartments) ? user.adminDepartments : [],
      adminDepartmentPermissions: Array.isArray(user.adminDepartmentPermissions) ? user.adminDepartmentPermissions : [],
      staffDepartment: user.staffDepartment || "",
      isDeptAdmin: user.isDeptAdmin || false,
      isMasterAdmin: user.isMasterAdmin || false,
    });
  } catch (err) {
    console.error("Get Profile Error:", err);
    res.status(500).json({ message: "Failed to fetch profile" });
  }
};

// =================================================
// 8️⃣ UPDATE USER PROFILE (Name, Department)
// =================================================
export const updateUserProfile = async (req, res) => {
  try {
    const userId = req.user.id?.toString().trim().toUpperCase();
    const { fullName, department } = req.body;

    let user = await StaffUser.findOne({ id: userId });
    let isStudent = false;

    if (!user) {
      user = await StudentUser.findOne({ id: userId });
      isStudent = true;
    }
    if (!user) {
      user = await User.findOne({ id: userId });
      isStudent = user?.role === "student";
    }

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Update Full Name
    if (fullName && fullName.trim()) {
      user.fullName = fullName.trim();
    }

    // Department handling: department should not be changed once saved at registration
    let newDept = "";
    if (user.isMasterAdmin) {
      // Super admin department: default to "Super Admin" or as selected
      newDept = department?.trim() || user.adminDepartment || user.staffDepartment || "Super Admin";
      user.adminDepartment = newDept;
      user.staffDepartment = newDept;
    } else if (!isStudent && department !== undefined) {
      const existingDept = (user.staffDepartment || user.adminDepartment || "").trim();
      // Department should NOT be changed once saved at registration
      if (!existingDept || existingDept.toLowerCase() === "general") {
        newDept = department.trim();
        user.staffDepartment = newDept;
        if (user.isDeptAdmin) {
          user.adminDepartment = newDept;
        }
      } else {
        // Keep existing registered department intact
        newDept = existingDept;
      }
    }

    await user.save();

    // Sync with User model
    const userUpdate = {};
    if (fullName && fullName.trim()) userUpdate.fullName = fullName.trim();
    if (!isStudent && newDept) {
      userUpdate.staffDepartment = newDept;
      if (user.isMasterAdmin) {
        userUpdate.adminDepartment = newDept;
      }
    }
    await User.findOneAndUpdate({ id: userId }, { $set: userUpdate });

    // Sync with StaffRecord
    if (!isStudent) {
      const staffRecordUpdate = {};
      if (fullName && fullName.trim()) staffRecordUpdate.fullName = fullName.trim();
      if (newDept) staffRecordUpdate.department = newDept;
      await StaffRecord.findOneAndUpdate({ id: userId }, { $set: staffRecordUpdate });
    }

    // Generate updated JWT token so client session stays updated
    const tokenPayload = {
      id: user.id,
      role: user.role || (isStudent ? "student" : "staff"),
      isDeptAdmin: user.isDeptAdmin || false,
      adminDepartment: user.adminDepartment || "",
      isMasterAdmin: user.isMasterAdmin || false,
    };

    const token = jwt.sign(
      tokenPayload,
      process.env.JWT_SECRET || "fallback_secret_key_123",
      { expiresIn: "7d" }
    );

    res.json({
      message: "Profile updated successfully",
      token,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        department: newDept || user.staffDepartment || user.adminDepartment || (user.isMasterAdmin ? "Super Admin" : ""),
        adminDepartment: (user.isDeptAdmin || user.isMasterAdmin) ? (user.adminDepartment || newDept || "") : (user.adminDepartment || ""),
        staffDepartment: user.staffDepartment || newDept || "",
        isDeptAdmin: user.isDeptAdmin || false,
        isMasterAdmin: user.isMasterAdmin || false,
      },
    });
  } catch (err) {
    console.error("Update Profile Error:", err);
    res.status(500).json({ message: "Failed to update profile" });
  }
};

// =================================================
// 8️⃣.1 CHANGE PASSWORD (Logged-in User / Super Admin)
// =================================================
export const changePassword = async (req, res) => {
  try {
    const userId = req.user?.id?.toString().trim().toUpperCase();
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.trim().length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters long." });
    }

    let user = await StaffUser.findOne({ id: userId });
    let isStudent = false;
    if (!user) {
      user = await StudentUser.findOne({ id: userId });
      isStudent = true;
    }
    if (!user) {
      user = await User.findOne({ id: userId });
      isStudent = user?.role === "student";
    }

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Verify current password if user already has one and provided it
    if (user.password && currentPassword) {
      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) {
        return res.status(400).json({ message: "Current password is incorrect." });
      }
    }

    const hashedPassword = await bcrypt.hash(newPassword.trim(), 10);
    user.password = hashedPassword;
    if (user.mustChangePassword !== undefined) {
      user.mustChangePassword = false;
    }
    await user.save();

    await Promise.all([
      StaffUser.updateOne({ id: userId }, { $set: { password: hashedPassword, mustChangePassword: false } }),
      User.updateOne({ id: userId }, { $set: { password: hashedPassword } }),
      StudentUser.updateOne({ id: userId }, { $set: { password: hashedPassword } })
    ]);

    return res.json({ success: true, message: "Password updated successfully." });
  } catch (err) {
    console.error("Change Password Error:", err);
    return res.status(500).json({ message: "Failed to update password" });
  }
};

// =================================================
// 9️⃣ REQUEST EMAIL UPDATE OTP
// =================================================
export const requestEmailOtp = async (req, res) => {
  try {
    const userId = req.user.id?.toString().trim().toUpperCase();
    const { newEmail } = req.body;

    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      return res.status(400).json({ message: "Please provide a valid email address." });
    }

    const cleanEmail = newEmail.toLowerCase().trim();

    // Check if email is already in use by another user
    const existing = await StaffUser.findOne({ email: cleanEmail, id: { $ne: userId } }) ||
                     await StudentUser.findOne({ email: cleanEmail, id: { $ne: userId } }) ||
                     await User.findOne({ email: cleanEmail, id: { $ne: userId } });

    if (existing) {
      return res.status(400).json({ message: "This email address is already registered to another account." });
    }

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = Date.now() + 10 * 60 * 1000;

    let user = await StaffUser.findOne({ id: userId }) ||
               await StudentUser.findOne({ id: userId }) ||
               await User.findOne({ id: userId });

    if (!user) return res.status(404).json({ message: "User not found." });

    // Students cannot modify contact details directly; must contact Student Section
    const isStudentUser = (user.role === "student") || (await StudentUser.findOne({ id: userId }));
    if (isStudentUser) {
      return res.status(403).json({
        message: "Student contact details cannot be updated directly from the portal. Please contact the Student Section to update your email or phone."
      });
    }

    user.pendingEmail = cleanEmail;
    user.pendingEmailOtp = otp;
    user.pendingEmailOtpExpires = expires;
    await user.save();

    await User.findOneAndUpdate({ id: userId }, {
      pendingEmail: cleanEmail,
      pendingEmailOtp: otp,
      pendingEmailOtpExpires: expires,
    });

    await sendEmailOtp(cleanEmail, otp);
    if (global.logOTP) global.logOTP("PROFILE_EMAIL_UPDATE", cleanEmail, otp);

    res.json({ message: `Verification code sent to ${cleanEmail}` });
  } catch (err) {
    console.error("Request Email OTP Error:", err);
    res.status(500).json({ message: "Failed to send email verification OTP." });
  }
};

// =================================================
// 🔟 VERIFY EMAIL UPDATE OTP
// =================================================
export const verifyEmailOtp = async (req, res) => {
  try {
    const userId = req.user.id?.toString().trim().toUpperCase();
    const { newEmail, otp } = req.body;

    const cleanEmail = newEmail?.toLowerCase().trim();

    let user = await StaffUser.findOne({ id: userId }) ||
               await StudentUser.findOne({ id: userId }) ||
               await User.findOne({ id: userId });

    if (!user) return res.status(404).json({ message: "User not found." });

    if (!user.pendingEmail || user.pendingEmail !== cleanEmail) {
      return res.status(400).json({ message: "Pending email mismatch. Please request a new OTP." });
    }

    if (user.pendingEmailOtp !== otp || user.pendingEmailOtpExpires < Date.now()) {
      return res.status(400).json({ message: "Invalid or expired verification code." });
    }

    user.email = cleanEmail;
    user.pendingEmail = undefined;
    user.pendingEmailOtp = undefined;
    user.pendingEmailOtpExpires = undefined;
    await user.save();

    await User.findOneAndUpdate({ id: userId }, {
      email: cleanEmail,
      pendingEmail: undefined,
      pendingEmailOtp: undefined,
      pendingEmailOtpExpires: undefined,
    });

    await StaffRecord.findOneAndUpdate({ id: userId }, { email: cleanEmail });
    await StudentRecord.findOneAndUpdate({ id: userId }, { email: cleanEmail });

    // Refresh JWT
    const tokenPayload = {
      id: user.id,
      role: user.role,
      isDeptAdmin: user.isDeptAdmin || false,
      adminDepartment: user.adminDepartment || "",
      isMasterAdmin: user.isMasterAdmin || false,
    };

    const token = jwt.sign(
      tokenPayload,
      process.env.JWT_SECRET || "fallback_secret_key_123",
      { expiresIn: "7d" }
    );

    res.json({
      message: "Email address verified and updated successfully!",
      email: cleanEmail,
      token,
    });
  } catch (err) {
    console.error("Verify Email OTP Error:", err);
    res.status(500).json({ message: "Failed to verify email OTP." });
  }
};

// =================================================
// 1️⃣1️⃣ REQUEST PHONE UPDATE OTP
// =================================================
export const requestPhoneOtp = async (req, res) => {
  try {
    const userId = req.user.id?.toString().trim().toUpperCase();
    const { newPhone } = req.body;

    const cleanPhone = newPhone?.toString().trim();
    if (!cleanPhone || !/^\d{10}$/.test(cleanPhone)) {
      return res.status(400).json({ message: "Please provide a valid 10-digit mobile number." });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = Date.now() + 10 * 60 * 1000;

    let user = await StaffUser.findOne({ id: userId }) ||
               await StudentUser.findOne({ id: userId }) ||
               await User.findOne({ id: userId });

    if (!user) return res.status(404).json({ message: "User not found." });

    // Students cannot modify contact details directly; must contact Student Section
    const isStudentUser = (user.role === "student") || (await StudentUser.findOne({ id: userId }));
    if (isStudentUser) {
      return res.status(403).json({
        message: "Student contact details cannot be updated directly from the portal. Please contact the Student Section to update your email or phone."
      });
    }

    user.pendingPhone = cleanPhone;
    user.pendingPhoneOtp = otp;
    user.pendingPhoneOtpExpires = expires;
    await user.save();

    await User.findOneAndUpdate({ id: userId }, {
      pendingPhone: cleanPhone,
      pendingPhoneOtp: otp,
      pendingPhoneOtpExpires: expires,
    });

    await sendSms(cleanPhone, otp, `Dear User, Your One-Time Password (OTP) for updating your phone number on the CT University Grievance Portal is: ${otp} - CTU Support Team`);
    if (global.logOTP) global.logOTP("PROFILE_PHONE_UPDATE", user.email, null, otp);

    res.json({ message: `Verification code sent to ${cleanPhone}` });
  } catch (err) {
    console.error("Request Phone OTP Error:", err);
    res.status(500).json({ message: "Failed to send SMS verification OTP." });
  }
};

// =================================================
// 1️⃣2️⃣ VERIFY PHONE UPDATE OTP
// =================================================
export const verifyPhoneOtp = async (req, res) => {
  try {
    const userId = req.user.id?.toString().trim().toUpperCase();
    const { newPhone, otp } = req.body;

    const cleanPhone = newPhone?.toString().trim();

    let user = await StaffUser.findOne({ id: userId }) ||
               await StudentUser.findOne({ id: userId }) ||
               await User.findOne({ id: userId });

    if (!user) return res.status(404).json({ message: "User not found." });

    if (!user.pendingPhone || user.pendingPhone !== cleanPhone) {
      return res.status(400).json({ message: "Pending phone mismatch. Please request a new OTP." });
    }

    if (user.pendingPhoneOtp !== otp || user.pendingPhoneOtpExpires < Date.now()) {
      return res.status(400).json({ message: "Invalid or expired verification code." });
    }

    user.phone = cleanPhone;
    user.pendingPhone = undefined;
    user.pendingPhoneOtp = undefined;
    user.pendingPhoneOtpExpires = undefined;
    await user.save();

    await User.findOneAndUpdate({ id: userId }, {
      phone: cleanPhone,
      pendingPhone: undefined,
      pendingPhoneOtp: undefined,
      pendingPhoneOtpExpires: undefined,
    });

    await StaffRecord.findOneAndUpdate({ id: userId }, { phone: cleanPhone });
    await StudentRecord.findOneAndUpdate({ id: userId }, { phone: cleanPhone });

    res.json({
      message: "Phone number verified and updated successfully!",
      phone: cleanPhone,
    });
  } catch (err) {
    console.error("Verify Phone OTP Error:", err);
    res.status(500).json({ message: "Failed to verify phone OTP." });
  }
};

