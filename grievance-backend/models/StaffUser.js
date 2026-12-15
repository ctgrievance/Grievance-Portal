import mongoose from "mongoose";

// StaffUser: Authenticated STAFF and ADMIN users (after registration)
const staffUserSchema = new mongoose.Schema({
    // Basic Identity
    id: { type: String, required: true, unique: true }, // StaffID / AdminID
    role: { type: String, enum: ["staff", "admin"], required: true },

    // Personal Info
    fullName: { type: String },
    email: { type: String, required: true, unique: true },
    phone: { type: String },

    // Auth
    password: { type: String, required: true },

    // OTP & Verification
    isVerified: { type: Boolean, default: false },
    otp: { type: String },
    otpExpires: { type: Number },
    phoneOtp: { type: String },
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

    // Staff/Admin Specific Info
    staffDepartment: { type: String, default: "" },
    staffType: { type: String, enum: ["Teaching", "Non-Teaching"], default: "Non-Teaching" },

    // Admin Role Management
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
    isMasterAdmin: { type: Boolean, default: false },

    // Delegated feature permissions assigned by Dept Admin or Super Admin
    delegatedPermissions: {
        allowStudentRecords: { type: Boolean, default: false },
        allowStaffRecords: { type: Boolean, default: false },
        allowRegisteredStudents: { type: Boolean, default: false },
        allowRegisteredStaff: { type: Boolean, default: false },
    },

}, { timestamps: true });

staffUserSchema.index({ createdAt: -1 });

const StaffUser = mongoose.model("StaffUser", staffUserSchema);
export default StaffUser;
