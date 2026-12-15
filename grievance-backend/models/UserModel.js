import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
  // Basic Identity
  id: { type: String, required: true, unique: true }, // RegID / StaffID / AdminID
  role: { type: String, enum: ["student", "staff", "admin"], required: true, index: true },

  // Personal Info
  fullName: { type: String },
  email: { type: String, required: true, unique: true }, // "unique: true" added back
  phone: { type: String },

  // Auth
  password: { type: String, required: true },

  // OTP & Verification
  isVerified: { type: Boolean, default: false },
  otp: { type: String }, // Email OTP
  otpExpires: { type: Number },
  phoneOtp: { type: String }, // 🔥 Phone OTP
  phoneOtpExpires: { type: Number },
  resetOtp: { type: String },
  resetOtpExpires: { type: Date },

  // Profile Update OTPs
  pendingEmail: { type: String },
  pendingEmailOtp: { type: String },
  pendingEmailOtpExpires: { type: Number },
  pendingPhone: { type: String },
  pendingPhoneOtp: { type: String },
  pendingPhoneOtpExpires: { type: Number },

  // Student Info
  school: { type: String, default: "" },
  department: { type: String, default: "" },
  program: String,
  studentType: String,

  // Admin / Staff Info
  staffDepartment: { type: String, default: "" },
  staffType: { type: String, enum: ["Teaching", "Non-Teaching"], default: "Non-Teaching" },
  isDeptAdmin: { type: Boolean, default: false },
  adminDepartment: { type: String, default: "" },
  adminDepartments: { type: [String], default: [] },
  adminDepartmentPermissions: {
    type: [
      {
        department: { type: String, required: true },
        accessMode: { type: String, enum: ["resolve", "view_only"], default: "resolve" }
      }
    ],
    default: []
  },
  isMasterAdmin: { type: Boolean, default: false }, // 🔥 Added for Transferable Ownership

  // Delegated feature permissions assigned by Dept Admin or Super Admin
  delegatedPermissions: {
    allowStudentRecords: { type: Boolean, default: false },
    allowStaffRecords: { type: Boolean, default: false },
    allowRegisteredStudents: { type: Boolean, default: false },
    allowRegisteredStaff: { type: Boolean, default: false },
  },

}, { timestamps: true });

const User = mongoose.models.User || mongoose.model("User", userSchema);
export default User;
