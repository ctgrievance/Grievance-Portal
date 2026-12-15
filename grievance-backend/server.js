// server.js — Final Optimized: MongoDB + Twilio + GridFS + Excel Validation + Dynamic Roles
import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import twilio from "twilio";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import os from "os";
import nodemailer from "nodemailer";
import { Readable } from "stream";
import xlsx from "xlsx";


// ✅ IMPORTS FOR FILE UPLOAD
import Grid from "gridfs-stream";
import multer from "multer";

// Modular DB and routes
import grievanceExportRoutes from "./routes/grievanceExport.js";
import connectDB from "./config/db.js";
import grievanceRoutes from "./routes/grievanceRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import staffRecordRoutes from "./routes/staffRecordRoutes.js"; // NEW: Staff Records Routes
import studentRecordRoutes from "./routes/studentRecordRoutes.js";
import auditRoutes from "./routes/auditRoutes.js"; // NEW: Student Records Routes
import issueRoutes from "./routes/issueRoutes.js"; // NEW: Issue Type Routes
import routingRuleRoutes from "./routes/routingRuleRoutes.js"; // NEW: Routing Rule Routes
import staffPoolRoutes from "./routes/staffPoolRoutes.js"; // NEW: Staff Pool Routes
import departmentRoutes from "./routes/departmentRoutes.js"; // NEW: Dynamic Departments
import registeredUserRoutes from "./routes/registeredUserRoutes.js"; // NEW: Live Registered Users
import systemRoutes from "./routes/systemRoutes.js"; // NEW: System & Maintenance Routes
import Department from "./models/Department.js"; // NEW: Department Model
import StudentRecord from "./models/StudentRecord.js"; // NEW: Student Records
import StaffRecord from "./models/StaffRecord.js"; // NEW: Staff/Admin Records
import StudentUser from "./models/StudentUser.js"; // NEW: Student Users
import StaffUser from "./models/StaffUser.js"; // NEW: Staff/Admin Users
import AdminStaffModel from "./models/AdminStaffModel.js"; // NEW: Admin Staff Model
import Grievance from "./models/GrievanceModel.js"; // Import Grievance Model
import RoutingRule from "./models/RoutingRule.js"; // Import RoutingRule Model
import { hideGrievance } from "./controllers/grievanceController.js";
import { invalidateComparisonCache } from "./controllers/registeredUserController.js";
import { startVerificationAutoCloseJob } from "./utils/verificationAutoClose.js";
import {
  normalizeAccessMode,
  normalizeDeptKey,
  getDeptAdminAccessMode,
  upsertAdminDepartmentPermission,
  pruneAdminDepartmentPermissions,
  mergeAdminDepartmentPermissions,
} from "./utils/departmentAdminAccess.js";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, ".env") });
dotenv.config();

const app = express();
const server = http.createServer(app);

// ✅ Socket.io initialization with CORS
const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true
  }
});
app.set("io", io);

// 🔌 Socket connection and room routing
io.on("connection", (socket) => {
  // Join user's personal notification room
  socket.on("join_user", (userId) => {
    if (userId) {
      socket.join(`user:${userId.toUpperCase()}`);
    }
  });

  // Join specific grievance chat room
  socket.on("join_chat", (grievanceId) => {
    if (grievanceId) {
      socket.join(`grievance:${grievanceId}`);
    }
  });

  // Leave specific grievance chat room
  socket.on("leave_chat", (grievanceId) => {
    if (grievanceId) {
      socket.leave(`grievance:${grievanceId}`);
    }
  });
});

// ------------------ 1️⃣ Middleware ------------------
app.use(cors({
  origin: true, // Allow localhost, LAN IPs (e.g. 192.168.x.x), Capacitor, and deployed domains
  credentials: true,
}));
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// ------------------ REGISTER ROUTES ------------------
app.use("/api/staff-records", staffRecordRoutes);
app.use("/api/student-records", studentRecordRoutes); // NEW: Student Records
app.use("/api/issue-types", issueRoutes); // NEW: Issue Type Routes
app.use("/api/issues", issueRoutes); // Alias for Issue Type Routes
app.use("/api/routing-rules", routingRuleRoutes); // NEW: Routing Rule Routes
app.use("/api/staff-pool", staffPoolRoutes); // NEW: Staff Pool Routes
app.use("/api/departments", departmentRoutes); // NEW: Dynamic Departments Routes
app.use("/api/registered-users", registeredUserRoutes); // NEW: Live Registered Students and Staff Routes
app.use("/api/system", systemRoutes);
app.use("/api/audit-logs", auditRoutes); // NEW: System & Maintenance Routes

// ------------------ 2️⃣ Database & GridFS Init ------------------
connectDB();

const conn = mongoose.connection;
let gfs, gridfsBucket;

conn.once("open", async () => {
  // Init Stream
  gridfsBucket = new mongoose.mongo.GridFSBucket(conn.db, {
    bucketName: "uploads"
  });
  gfs = Grid(conn.db, mongoose.mongo);
  gfs.collection("uploads");
  console.log("✅ GridFS Initialized (Native Streaming Mode)");

  // ⚠️ AUTO-FIX: Drop 'email_1' index to allow testing with same email
  try {
    const collection = conn.db.collection("users");
    const indexes = await collection.indexes();
    const emailIndex = indexes.find(idx => idx.name === "email_1");

    if (emailIndex) {
      await collection.dropIndex("email_1");
      console.log("🔥 FIX APPLIED: Dropped unique email index (Testing Mode ON)");
    }
  } catch (err) {
    console.log("ℹ️ Index check skipped:", err.message);
  }

  // 🛡️ AUTO-FIX: Ensure students never have staffDepartment set
  try {
    const cleaned = await User.updateMany(
      { role: "student", staffDepartment: { $ne: "" } },
      { $set: { staffDepartment: "" } }
    );
    if (cleaned.modifiedCount > 0) {
      console.log(`🧹 Sanitized ${cleaned.modifiedCount} student records with staffDepartment.`);
    }
  } catch (err) {
    console.warn("Student staffDepartment sanitization error:", err.message);
  }

  // ⚠️ AUTO-FIX: Drop stale 'staffId_1_department_1' index on adminstaffs
  try {
    const adminStaffColl = conn.db.collection("adminstaffs");
    const adminIndexes = await adminStaffColl.indexes();
    const staleIndex = adminIndexes.find(idx => idx.name === "staffId_1_department_1");

    if (staleIndex) {
      await adminStaffColl.dropIndex("staffId_1_department_1");
      console.log("🔥 FIX APPLIED: Dropped stale staffId_1_department_1 index on adminstaffs");
    }
  } catch (err) {
    console.log("ℹ️ adminstaffs index check skipped:", err.message);
  }

  // ⚠️ AUTO-FIX: Drop any legacy collegeId indexes from multi-tenant attempts
  try {
    const collectionsToCheck = ["staffusers", "users", "departments", "adminstaffs"];
    for (const collName of collectionsToCheck) {
      const coll = conn.db.collection(collName);
      const indexes = await coll.indexes();
      for (const idx of indexes) {
        if (idx.name !== "_id_" && Object.keys(idx.key).some(k => k.includes("college"))) {
          await coll.dropIndex(idx.name);
          console.log(`🔥 FIX APPLIED: Dropped legacy multi-college index '${idx.name}' on ${collName}`);
        }
      }
    }
  } catch (err) {
    console.log("ℹ️ Legacy multi-college index check skipped:", err.message);
  }

  // ✅ SEEDING: Ensure Master Admin Exists
  try {
    const User = mongoose.model("User");
    const masterExists = await User.findOne({ isMasterAdmin: true });
    if (!masterExists) {
      // Fallback: If no master admin, set ID '10001' as Master
      const defaultMasterParams = { id: "10001" };
      const updated = await User.findOneAndUpdate(
        defaultMasterParams,
        { $set: { isMasterAdmin: true, role: "admin", isVerified: true } },
        { new: true }
      );
      if (updated) {
        console.log(`👑 MASTER ADMIN SEEDED: User ${updated.id} is now Master Admin.`);
      } else {
        console.log("⚠️ No Master Admin found and default ID '10001' not in DB yet.");
      }
    } else {
      console.log(`✅ Master Admin Policy check passed.`);
    }

    // Sync Master Admin to StaffUser as well
    await StaffUser.findOneAndUpdate(
      { id: "10001" },
      {
        $set: {
          id: "10001",
          role: "admin",
          fullName: "CT University Super Admin",
          isMasterAdmin: true,
          isVerified: true
        }
      },
      { upsert: true }
    );
  } catch (err) {
    console.error("❌ Seeding Error:", err);
  }

  // ✅ SEEDING: Default Departments if empty
  try {
    const deptCount = await Department.countDocuments({});
    if (deptCount === 0) {
      const DEFAULT_DEPARTMENTS = [
        { name: "Accounts", code: "ACC", description: "Fee payments, receipts, refunds, and financial queries", targetAudience: "both", isAcademic: false },
        { name: "Student Welfare", code: "DSW", description: "Hostel, cafeteria, extracurricular, and student well-being", targetAudience: "student", isAcademic: false },
        { name: "Student Section", code: "SEC", description: "ID cards, bona-fide certificates, and student records", targetAudience: "student", isAcademic: false },
        { name: "Admission", code: "ADM", description: "Admissions, verification, branch change, and enrollment", targetAudience: "student", isAcademic: false },
        { name: "Examination", code: "EXAM", description: "Grades, re-evaluation, admit cards, and transcripts", targetAudience: "student", isAcademic: false },
        { name: "HR", code: "HR", description: "Faculty, staff payroll, leaves, and employment grievances", targetAudience: "staff", isAcademic: false },
        { name: "CRC (Placement)", code: "CRC", description: "Campus placements, internships, and corporate relations", targetAudience: "student", isAcademic: false },
        { name: "Transport", code: "TRN", description: "Bus routes, bus passes, and university transport services", targetAudience: "both", isAcademic: false },
        { name: "School of Engineering and Technology", code: "SOET", description: "B.Tech, BCA, MCA academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Management Studies", code: "SMS", description: "BBA, MBA, B.Com academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Law", code: "SOL", description: "BA LL.B, LL.B, LL.M academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Pharmaceutical Sciences", code: "SPS", description: "B.Pharm, D.Pharm academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Hotel Management", code: "SHM", description: "Hotel management & hospitality academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Design and innovation", code: "SDI", description: "Design, animation, multimedia academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Allied Health Sciences", code: "SAHS", description: "BPT, MLT, radiology, health sciences academic grievances", targetAudience: "both", isAcademic: true },
        { name: "School of Social Sciences and Liberal Arts", code: "SSSLA", description: "Humanities, social sciences academic grievances", targetAudience: "both", isAcademic: true }
      ];
      await Department.insertMany(DEFAULT_DEPARTMENTS);
      console.log(`🏛️ Initialized ${DEFAULT_DEPARTMENTS.length} default departments in database.`);
    } else {
      console.log(`🏛️ Departments verified (${deptCount} existing).`);
    }

    // Ensure default programs are present for academic departments if currently empty
    const DEFAULT_ACADEMIC_PROGRAMS = {
      "School of Engineering and Technology": ["B.Tech - CSE", "B.Tech - AI", "B.Tech - Civil", "B.Tech - Mech", "BCA", "MCA"],
      "School of Management Studies": ["BBA", "MBA", "B.Com"],
      "School of Law": ["BA LL.B", "LL.B", "LL.M"],
      "School of Pharmaceutical Sciences": ["B.Pharm", "D.Pharm"],
      "School of Hotel Management": ["BHMCT", "B.Sc Hotel Management"],
      "School of Design and innovation": ["B.Des", "B.Sc Animation"],
      "School of Allied Health Sciences": ["BPT", "B.Sc MLT"],
      "School of Social Sciences and Liberal Arts": ["BA (Hons)", "MA"],
      "School of Agriculture and Natural Sciences": ["B.Sc Agriculture (Hons)"]
    };

    for (const [deptName, progList] of Object.entries(DEFAULT_ACADEMIC_PROGRAMS)) {
      await Department.updateOne(
        { name: deptName, $or: [{ programs: { $exists: false } }, { programs: { $size: 0 } }] },
        { $set: { programs: progList } }
      );
    }
  } catch (seedErr) {
    console.warn("⚠️ Department seeding note:", seedErr.message);
  }

  // Start 36-hour student verification auto-resolve background job
  startVerificationAutoCloseJob(io);
});

// ------------------ MIDDLWARE: VERIFY TOKEN ------------------
const verifyToken = (req, res, next) => {
  const token = req.header("Authorization");
  if (!token) return res.status(401).json({ message: "Access Denied: No Token Provided" });

  try {
    const tokenBody = token.replace("Bearer ", "");
    const verified = jwt.verify(tokenBody, process.env.JWT_SECRET || "fallback_secret_key_123");
    req.user = verified;
    next();
  } catch (err) {
    res.status(400).json({ message: "Invalid Token" });
  }
};

// ==================== 🔐 OTP LOGGER ====================
global.logOTP = (type, email, otp, phone = null) => {
  console.log("\n" + "=".repeat(60));
  console.log("🔐 OTP GENERATED");
  console.log("=".repeat(60));
  console.log(`📧 Type     : ${type}`);
  console.log(`✉️  Email    : ${email}`);
  console.log(`🔑 OTP      : ${otp}`);
  if (phone) console.log(`📱 Phone OTP: ${phone}`);
  console.log(`⏰ Time     : ${new Date().toLocaleString()}`);
  console.log("=".repeat(60) + "\n");
};

// ✅ STORAGE ENGINE (Disk Storage for file management)
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadsDir = process.env.VERCEL ? os.tmpdir() : path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const originalName = file.originalname;
    cb(null, `${timestamp}_${originalName}`);
  }
});
const upload = multer({ storage });

// ------------------ 3️⃣ Email & Twilio Config ------------------
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const twilioClient = process.env.TWILIO_SID && process.env.TWILIO_TOKEN
  ? twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN)
  : null;

// ------------------ 4️⃣ User & OTP Models (Inline Definition) ------------------
const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  role: { type: String, enum: ["student", "staff", "admin"], required: true },
  fullName: String,
  email: { type: String, required: true },
  phone: String,
  password: { type: String, required: true },
  program: String,
  studentType: String,
  staffDepartment: { type: String, default: "" },

  // ✅ DYNAMIC ADMIN FIELDS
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
  isMasterAdmin: { type: Boolean, default: false } // 🔥 Added for Transferable Ownership
});

const otpSchema = new mongoose.Schema({
  userId: String,
  email: String,
  phone: String,
  otp: String,
  expiresAt: Number,
});

const User = mongoose.models.User || mongoose.model("User", userSchema);
const OTP = mongoose.models.OTP || mongoose.model("OTP", otpSchema);

// ------------------ 5️⃣ ADMIN FEATURES (🔥 FIXED ROUTES & LOGIC) ------------------

// A. Upload Excel Records (Separated: Student vs Staff)
// Excel Headers: ID, Name, Email, Role, Department, Program, StudentType
app.post("/api/admin/upload-records", verifyToken, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "No file uploaded" });

    console.log(`\n📂 Processing file: ${req.file.originalname}`);

    // Read from disk instead of buffer
    const workbook = xlsx.readFile(req.file.path);
    const sheetNames = workbook.SheetNames || [];
    let data = [];

    for (const sheetName of sheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;

      // Expand merged cells
      if (sheet["!merges"] && Array.isArray(sheet["!merges"])) {
        for (const merge of sheet["!merges"]) {
          const startCellAddress = xlsx.utils.encode_cell(merge.s);
          const cellValue = sheet[startCellAddress];
          if (!cellValue) continue;
          for (let r = merge.s.r; r <= merge.e.r; r++) {
            for (let c = merge.s.c; c <= merge.e.c; c++) {
              if (r === merge.s.r && c === merge.s.c) continue;
              sheet[xlsx.utils.encode_cell({ r, c })] = { ...cellValue };
            }
          }
        }
      }

      const sName = sheetName.toLowerCase().trim();
      let defaultStaffType = "";
      if (sName.includes("faculty") || sName.includes("teach") || sName.includes("academic") || sName.includes("prof")) {
        defaultStaffType = "Teaching";
      } else if (sName.includes("admin") || sName.includes("non-teach") || sName.includes("non teach") || sName.includes("staff")) {
        defaultStaffType = "Non-Teaching";
      }

      const sheetRows = xlsx.utils.sheet_to_json(sheet, { defval: "" });
      if (sheetRows && sheetRows.length > 0) {
        data.push(...sheetRows.map(r => ({ ...r, _sheetStaffType: defaultStaffType })));
      }
    }

    console.log(`📊 Total rows in Excel: ${data.length}`);

    let studentCount = 0;
    let staffCount = 0;
    let skippedRecords = [];

    // 🔥 BATCH PROCESSING for large files
    const BATCH_SIZE = 500;
    const studentBatch = [];
    const staffBatch = [];

    for (let i = 0; i < data.length; i++) {
      const row = data[i];

      // 🔥 Case-insensitive column mapping
      const rowId = row["ID / Reg No"] || row["ID/Reg No"] || row.ID || row.id || row.Id || row["Reg No"] || row["Registration No"];  // Main ID column
      const rowCtuId = row["CTU ID"] || row["ctu id"] || row["CTU id"] || row["Ctu Id"] || row.CTUID || null;  // CTU ID is separate
      const rowEmail = row.StudentEmail || row["Student Email"] || row.Email || row.email || row.EMAIL;
      const rowName = row.StudentName || row["Student Name"] || row.Name || row.name || row.NAME || row.FullName || row["Full Name"];
      const rowPhone = row.StudentMobileNo || row["Student Mobile No"] || row.Phone || row.phone || row.PHONE || row["Phone no."] || row["Phone no"] || row["PHONE NO."] || row["phone no."] || row.Mobile || row.MobileNo;
      const rowRole = row.Role || row.role || row.ROLE;
      const rowDepartment = row.Department || row.department || row.DEPARTMENT;
      const rowProgram = row.Program || row.program || row.PROGRAM;
      const rowStudentType = row.StudentType || row.studentType || row.studenttype;
      const rowSchool = row.School_Name || row["School Name"] || row.School || row.school || row.SCHOOL;
      const rowBatch = row.BatchName || row["Batch Name"] || row.batch || row.Batch || row.BATCH;

      // 🔥 Only ID is required for verification - email, phone etc are optional
      if (rowId) {
        const safeId = rowId.toString().trim().toUpperCase();
        const safeCtuId = rowCtuId ? rowCtuId.toString().trim() : null;
        const safeEmail = rowEmail ? rowEmail.toString().toLowerCase().trim() : "";  // Email optional
        const idLength = safeId.length;
        const excelRole = rowRole ? rowRole.toLowerCase().trim() : "";
        let detectedRole = null;

        // 🔥 FIX: Staff/Admin detection - Role based, NO ID length restriction
        if (excelRole === "staff" || excelRole === "admin") {
          detectedRole = "staff";
        }
        // Check Student: ID length exactly 8 OR role is explicitly "student"
        else if (idLength === 8 || excelRole === "student") {
          detectedRole = "student";
        }
        // Invalid case: Missing role and not 8-digit student ID
        else {
          skippedRecords.push({
            id: safeId,
            email: safeEmail || "N/A",
            reason: `Role="${excelRole || 'missing'}" and ID is not 8 digits (Student). For staff/admin, add Role column.`
          });
          continue;
        }

        // Prepare batch operations
        if (detectedRole === "student") {
          studentBatch.push({
            updateOne: {
              filter: { id: safeId },
              update: {
                $set: {
                  id: safeId,
                  ctuId: safeCtuId,
                  fullName: rowName ? rowName.toString().trim() : "",
                  email: safeEmail,
                  phone: rowPhone ? rowPhone.toString().trim() : "",
                  program: rowProgram ? rowProgram.toString().trim() : "",
                  studentType: rowStudentType ? rowStudentType.toString().trim() : "",
                  school: rowSchool ? rowSchool.toString().trim() : "",
                  batch: rowBatch ? rowBatch.toString().trim() : ""
                }
              },
              upsert: true
            }
          });
          studentCount++;
        } else if (detectedRole === "staff") {
          const finalRole = (excelRole === "admin") ? "admin" : "staff";
          let finalStaffType = row._sheetStaffType || "";
          if (!finalStaffType) {
            const desig = (rowRole || "").toLowerCase();
            finalStaffType = /faculty|prof|teach/i.test(desig) ? "Teaching" : "Non-Teaching";
          }
          staffBatch.push({
            updateOne: {
              filter: { id: safeId },
              update: {
                $set: {
                  id: safeId,
                  fullName: rowName ? rowName.toString().trim() : "",
                  email: safeEmail,
                  phone: rowPhone ? rowPhone.toString().trim() : "",
                  role: finalRole,
                  department: rowDepartment ? rowDepartment.toString().trim() : "",
                  staffType: finalStaffType
                }
              },
              upsert: true
            }
          });
          staffCount++;
        }


        // 🔥 Process batch when size reached
        if (studentBatch.length >= BATCH_SIZE) {
          await StudentRecord.bulkWrite(studentBatch);
          console.log(`✅ Processed ${studentBatch.length} students (batch)`);
          studentBatch.length = 0;
        }
        if (staffBatch.length >= BATCH_SIZE) {
          await StaffRecord.bulkWrite(staffBatch);
          console.log(`✅ Processed ${staffBatch.length} staff (batch)`);
          staffBatch.length = 0;
        }
      }

      // Log progress every 1000 records
      if ((i + 1) % 1000 === 0) {
        console.log(`⏳ Progress: ${i + 1}/${data.length} rows processed...`);
      }
    }

    // 🔥 Process remaining records in final batch
    if (studentBatch.length > 0) {
      await StudentRecord.bulkWrite(studentBatch);
      console.log(`✅ Processed ${studentBatch.length} students (final batch)`);
    }
    if (staffBatch.length > 0) {
      await StaffRecord.bulkWrite(staffBatch);
      console.log(`✅ Processed ${staffBatch.length} staff (final batch)`);
    }

    console.log(`\n📊 UPLOAD COMPLETE: ${studentCount} Students, ${staffCount} Staff, ${skippedRecords.length} Skipped`);

    res.json({
      message: `✅ Processed: ${studentCount} Students, ${staffCount} Staff/Admin records.${skippedRecords.length > 0 ? ` ⚠️ ${skippedRecords.length} records skipped.` : ""}`,
      students: studentCount,
      staff: staffCount,
      skipped: skippedRecords.length,
      skippedDetails: skippedRecords.slice(0, 50) // Limit to first 50 for response size
    });
  } catch (err) {
    console.error("Excel Upload Error:", err);
    res.status(500).json({ message: "Error processing Excel file" });
  }
});

// A1. Get list of uploaded files (placeholder - needs file tracking implementation)
app.get("/api/admin/uploaded-files", verifyToken, async (req, res) => {
  try {
    const uploadsDir = process.env.VERCEL ? path.join(os.tmpdir(), 'uploads') : path.join(__dirname, 'uploads');

    // Create uploads directory if it doesn't exist
    if (!fs.existsSync(uploadsDir)) {
      try {
        fs.mkdirSync(uploadsDir, { recursive: true });
      } catch (_) { }
    }

    const files = fs.readdirSync(uploadsDir).map(filename => {
      const stats = fs.statSync(path.join(uploadsDir, filename));
      return {
        filename,
        uploadDate: stats.mtime,
        size: stats.size
      };
    });

    res.json({ files });
  } catch (err) {
    console.error("Error fetching files:", err);
    res.status(500).json({ message: "Error fetching files" });
  }
});

// A2. Download uploaded file
app.get("/api/admin/download-file/:filename", verifyToken, (req, res) => {
  try {
    const { filename } = req.params;
    const filePath = path.join(__dirname, 'uploads', filename);

    if (fs.existsSync(filePath)) {
      res.download(filePath);
    } else {
      res.status(404).json({ message: "File not found" });
    }
  } catch (err) {
    console.error("Download error:", err);
    res.status(500).json({ message: "Error downloading file" });
  }
});

// A3. Preview file
app.get("/api/admin/preview-file/:filename", verifyToken, (req, res) => {
  try {
    const { filename } = req.params;
    const filePath = path.join(__dirname, 'uploads', filename);

    if (fs.existsSync(filePath)) {
      res.sendFile(filePath);
    } else {
      res.status(404).json({ message: "File not found" });
    }
  } catch (err) {
    console.error("Preview error:", err);
    res.status(500).json({ message: "Error previewing file" });
  }
});

// A4. Export all users to Excel
app.get("/api/admin/export-users", verifyToken, async (req, res) => {
  try {
    const users = await User.find({}).select('id fullName email phone role department program isDeptAdmin adminDepartment');

    const data = users.map(user => ({
      ID: user.id,
      Name: user.fullName,
      Email: user.email,
      Phone: user.phone || 'N/A', // Add Phone Number
      Role: user.role,
      Department: user.department || user.adminDepartment || '',
      Program: user.program || '',
      'Is Dept Admin': user.isDeptAdmin ? 'Yes' : 'No'
    }));

    const worksheet = xlsx.utils.json_to_sheet(data);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, 'Users');

    const buffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Disposition', 'attachment; filename=users_export.xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (err) {
    console.error("Export error:", err);
    res.status(500).json({ message: "Error exporting users" });
  }
});

// A5. Get all users as JSON
app.get("/api/admin/all-users", verifyToken, async (req, res) => {
  try {
    const requesterId = String(req.user.id || "").trim().toUpperCase();
    const query = {};
    if (requesterId !== "10001") {
      query.id = { $ne: "10001" };
    }
    const users = await User.find(query).select('id fullName email phone role department program isDeptAdmin adminDepartment adminDepartments isMasterAdmin');
    res.json(users);
  } catch (err) {
    console.error("Fetch all users error:", err);
    res.status(500).json({ message: "Error fetching all users" });
  }
});

// ✅ B. Promote/Demote Staff (HIERARCHY FIXED)
// New Route Name: /api/admin-staff/role (Matches Frontend)
app.post("/api/admin-staff/role", verifyToken, async (req, res) => {
  try {
    const { targetStaffId, action, department, accessMode } = req.body;

    // 1. Requester Validation (From Token + Authoritative DB lookup across User & StaffUser)
    const requesterId = String(req.user.id || "").trim().toUpperCase();
    const [reqUserDoc, reqStaffDoc] = await Promise.all([
      User.findOne({ id: requesterId }),
      StaffUser.findOne({ id: requesterId }),
    ]);

    if (!reqUserDoc && !reqStaffDoc) {
      return res.status(403).json({ message: "❌ Access Denied" });
    }

    const requester = reqStaffDoc || reqUserDoc;
    const isMaster = Boolean(
      requesterId === "10001" ||
      reqUserDoc?.isMasterAdmin ||
      reqStaffDoc?.isMasterAdmin
    );
    const isDeptAdmin = Boolean(reqUserDoc?.isDeptAdmin || reqStaffDoc?.isDeptAdmin);

    // DEBUG LOG ADDED
    console.log(`🔍 ROLE CHECK: Requester: ${requester.id} (${requester.fullName})`);
    console.log(`   ➤ isMasterAdmin (DB): ${isMaster}`);
    console.log(`   ➤ isDeptAdmin (DB): ${isDeptAdmin}`);
    console.log(`   ➤ Token Payload Master: ${req.user.isMasterAdmin}`);

    // Permissions Check
    if (!isMaster && !isDeptAdmin) {
      return res.status(403).json({ message: "❌ Access Denied: Insufficient Permissions" });
    }

    // Collect all departments requester has admin rights for
    const requesterDepts = [
      ...(Array.isArray(reqStaffDoc?.adminDepartments) ? reqStaffDoc.adminDepartments : []),
      ...(Array.isArray(reqUserDoc?.adminDepartments) ? reqUserDoc.adminDepartments : []),
      reqStaffDoc?.adminDepartment,
      reqUserDoc?.adminDepartment,
    ].filter(Boolean);

    // Dept Admin Restriction: Can only add to own department
    if (!isMaster && isDeptAdmin) {
      const hasDept = requesterDepts.some(d => d.toLowerCase() === (department || "").toLowerCase());
      if (action === "promote" && !hasDept) {
        return res.status(403).json({ message: `❌ You can only manage staff for ${requesterDepts.join(", ")}.` });
      }
    }

    // 2. Find Target Staff
    const safeTargetId = targetStaffId.toString().trim().toUpperCase();

    // Permanent Root Protection: Account 10001 can never be modified or demoted
    if (safeTargetId === "10001") {
      return res.status(403).json({ message: "❌ Account 10001 is protected and cannot be modified." });
    }

    const [targetUserDoc, targetStaffDoc] = await Promise.all([
      User.findOne({ id: safeTargetId }),
      StaffUser.findOne({ id: safeTargetId }),
    ]);

    const targetMember = targetUserDoc || targetStaffDoc;
    if (!targetMember) return res.status(404).json({ message: "Target staff member not found." });

    const targetIsDeptAdmin = Boolean(targetUserDoc?.isDeptAdmin || targetStaffDoc?.isDeptAdmin);
    const targetAdminDepts = Array.from(
      new Set(
        [
          ...(Array.isArray(targetStaffDoc?.adminDepartments) ? targetStaffDoc.adminDepartments : []),
          ...(Array.isArray(targetUserDoc?.adminDepartments) ? targetUserDoc.adminDepartments : []),
          targetStaffDoc?.adminDepartment,
          targetUserDoc?.adminDepartment,
        ].filter(Boolean)
      )
    );
    const mergedTargetDeptPerms = mergeAdminDepartmentPermissions(
      targetStaffDoc?.adminDepartmentPermissions,
      targetUserDoc?.adminDepartmentPermissions
    );

    // Dept Admin Restriction: Cannot manage staff of other departments
    if (!isMaster && isDeptAdmin && action === "demote") {
      const targetDepts = [
        ...targetAdminDepts,
        targetStaffDoc?.staffDepartment,
        targetUserDoc?.staffDepartment,
        targetUserDoc?.department,
      ].filter(Boolean);
      const isTargetInMyDept = targetDepts.some(td => requesterDepts.some(rd => rd.toLowerCase() === td.toLowerCase()));
      if (!isTargetInMyDept) {
        return res.status(403).json({ message: "❌ You cannot manage staff of other departments." });
      }
    }

    // 3. Perform Action
    if (action === "promote" || action === "assign_team") {
      const isAssigningTeam = action === "assign_team" || (!isMaster && action === "promote");
      const cleanDept = String(department || "").trim();
      if (!cleanDept) {
        return res.status(400).json({ message: "Department is required." });
      }

      // MULTI-HEAD SUPPORT: Multiple admins can head the same department simultaneously without displacing existing heads.
      let resolvedAccessMode = "resolve";
      if (isMaster && !isAssigningTeam) {
        targetMember.isDeptAdmin = true;
        targetMember.role = "admin";

        let currentDepts = [];
        if (targetIsDeptAdmin) {
          currentDepts = [...targetAdminDepts];
        }
        if (!currentDepts.some(d => normalizeDeptKey(d) === normalizeDeptKey(cleanDept))) {
          currentDepts.push(cleanDept);
        }
        targetMember.adminDepartments = currentDepts;
        targetMember.adminDepartment = cleanDept; // Active / newly assigned department

        const existingMode = getDeptAdminAccessMode(
          { adminDepartmentPermissions: mergedTargetDeptPerms },
          cleanDept
        );
        resolvedAccessMode = accessMode !== undefined ? normalizeAccessMode(accessMode) : existingMode;
        targetMember.adminDepartmentPermissions = pruneAdminDepartmentPermissions(
          upsertAdminDepartmentPermission(mergedTargetDeptPerms, cleanDept, resolvedAccessMode),
          currentDepts
        );
      } else {
        targetMember.isDeptAdmin = false;
        targetMember.role = "staff"; // Keep as staff (team member)
        targetMember.adminDepartment = cleanDept;
        targetMember.adminDepartments = [];
        targetMember.adminDepartmentPermissions = [];
      }

      await targetMember.save();

      // Sync to User and StaffUser consistently
      const roleSyncPayload = {
        adminDepartment: targetMember.adminDepartment,
        adminDepartments: targetMember.adminDepartments,
        adminDepartmentPermissions: targetMember.adminDepartmentPermissions,
        isDeptAdmin: targetMember.isDeptAdmin,
        role: targetMember.role
      };
      await Promise.all([
        targetUserDoc ? User.findOneAndUpdate({ id: safeTargetId }, { $set: roleSyncPayload }) : Promise.resolve(),
        targetStaffDoc ? StaffUser.findOneAndUpdate({ id: safeTargetId }, { $set: roleSyncPayload }) : Promise.resolve(),
      ]);

      // Sync to AdminStaffModel
      if (targetMember.isDeptAdmin) {
        await AdminStaffModel.findOneAndUpdate(
          { id: safeTargetId },
          {
            id: safeTargetId,
            fullName: targetMember.fullName,
            adminDepartment: targetMember.adminDepartment,
            adminDepartments: targetMember.adminDepartments,
            adminDepartmentPermissions: targetMember.adminDepartmentPermissions,
            isDeptAdmin: true
          },
          { upsert: true, new: true }
        );
      } else {
        await AdminStaffModel.deleteOne({ id: safeTargetId });
      }

      // 🔥 ROUTING RULES PURGE & GRIEVANCE RESET ON PROMOTE:
      if (targetMember.isDeptAdmin) {
        // Promoted to Department Admin: Purge from ALL routing rules across entire system
        await RoutingRule.updateMany(
          {},
          { $pull: { assignedStaff: { staffId: safeTargetId } } }
        );
        // Reset active grievances belonging to other departments assigned to this user back to Pending
        const deptsToKeep = targetMember.adminDepartments && targetMember.adminDepartments.length > 0
          ? targetMember.adminDepartments
          : [targetMember.adminDepartment];
        await Grievance.updateMany(
          {
            assignedTo: safeTargetId,
            category: { $nin: deptsToKeep },
            status: { $in: ["Pending", "Assigned", "In Progress"] }
          },
          {
            $set: { status: "Pending", assignedTo: null, assignedRole: null, assignedBy: null, deadlineDate: null }
          }
        );
      } else {
        // Assigned as Staff Team Member: Purge from other departments' routing rules
        await RoutingRule.updateMany(
          { department: { $ne: cleanDept } },
          { $pull: { assignedStaff: { staffId: safeTargetId } } }
        );
        // Reset active grievances from other departments assigned to this user back to Pending
        await Grievance.updateMany(
          {
            assignedTo: safeTargetId,
            category: { $ne: cleanDept },
            status: { $in: ["Pending", "Assigned", "In Progress"] }
          },
          {
            $set: { status: "Pending", assignedTo: null, assignedRole: null, assignedBy: null, deadlineDate: null }
          }
        );
      }

      // SEND PROMOTION EMAIL
      const promotionDate = new Date().toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata"
      });

      const newRole = targetMember.isDeptAdmin
        ? (resolvedAccessMode === "view_only" ? "Department Admin (View-Only Grievances)" : "Department Admin")
        : "Admin Staff";

      const loginInstruction = targetMember.isDeptAdmin
        ? "<br><br><strong>👉 Please select 'Admin' option while logging in.</strong>"
        : "";

      const emailBody = `
        <h2 style="color: #2563eb;">Congratulations!</h2>
        <p>Dear ${targetMember.fullName},</p>
        <p>You have been appointed to <strong>${newRole}</strong> for <strong>${cleanDept}</strong>.</p>
        <p><strong>Date & Time:</strong> ${promotionDate}</p>
        <p><strong>Staff ID:</strong> ${targetMember.id}</p>
        <div style="background: #fef3c7; padding: 15px; border-radius: 8px; border: 1px solid #f59e0b; color: #92400e; margin-top: 10px;">
          <strong>⚠️ Important:</strong> Please logout and login again to see your updated dashboard.${loginInstruction}
        </div>
      `;

      transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: targetMember.email,
        subject: `🎉 Role Notification - ${newRole}`,
        html: emailBody
      }).then(() => console.log(`✅ Promotion email sent to ${targetMember.email}`))
        .catch(emailErr => console.error("⚠️ Promotion email failed:", emailErr));
      const title = targetMember.isDeptAdmin
        ? (resolvedAccessMode === "view_only" ? "Head (View Only)" : "Admin")
        : "Team Member";
      io.emit("departments:updated", { action: "role_assigned", staffId: targetMember.id, department: cleanDept, accessMode: resolvedAccessMode });
      io.emit("staff:updated");
      res.json({ message: `✅ ${targetMember.fullName} is now ${title} of ${cleanDept}` });

    } else if (action === "demote") {
      const deptToRemove = department ? department.trim() : "";
      let currentDepts = [...targetAdminDepts];

      const removedDept = deptToRemove || targetMember.adminDepartment || (currentDepts.length > 0 ? currentDepts.join(", ") : "Department");
      let isStillAdmin = false;

      if (deptToRemove && currentDepts.length > 1) {
        // Multi-dept admin: Remove only this specific department
        currentDepts = currentDepts.filter(d => normalizeDeptKey(d) !== normalizeDeptKey(deptToRemove));
        targetMember.adminDepartments = currentDepts;
        targetMember.adminDepartment = currentDepts[0] || "";
        targetMember.isDeptAdmin = true;
        targetMember.role = "admin";
        targetMember.adminDepartmentPermissions = pruneAdminDepartmentPermissions(
          mergedTargetDeptPerms,
          currentDepts
        );
        isStillAdmin = true;
      } else {
        // Single dept or remove admin completely: cleanly revert to general staff
        targetMember.isDeptAdmin = false;
        targetMember.adminDepartment = "";
        targetMember.adminDepartments = [];
        targetMember.adminDepartmentPermissions = [];
        targetMember.role = "staff"; // Revert to staff
        isStillAdmin = false;
      }

      await targetMember.save();

      // Sync to User and StaffUser
      const demoteSyncPayload = {
        adminDepartment: targetMember.adminDepartment,
        adminDepartments: targetMember.adminDepartments,
        adminDepartmentPermissions: targetMember.adminDepartmentPermissions,
        isDeptAdmin: targetMember.isDeptAdmin,
        role: targetMember.role
      };
      await Promise.all([
        targetUserDoc ? User.findOneAndUpdate({ id: safeTargetId }, { $set: demoteSyncPayload }) : Promise.resolve(),
        targetStaffDoc ? StaffUser.findOneAndUpdate({ id: safeTargetId }, { $set: demoteSyncPayload }) : Promise.resolve(),
      ]);

      // Sync to AdminStaffModel
      if (targetMember.isDeptAdmin) {
        await AdminStaffModel.findOneAndUpdate(
          { id: safeTargetId },
          {
            id: safeTargetId,
            fullName: targetMember.fullName,
            adminDepartment: targetMember.adminDepartment,
            adminDepartments: targetMember.adminDepartments,
            adminDepartmentPermissions: targetMember.adminDepartmentPermissions,
            isDeptAdmin: true
          },
          { upsert: true, new: true }
        );
      } else {
        await AdminStaffModel.deleteOne({ id: safeTargetId });
      }

      // 🔥 PURGE FROM ROUTING RULES
      const ruleQuery = (isStillAdmin && deptToRemove) ? { department: deptToRemove } : {};
      await RoutingRule.updateMany(
        ruleQuery,
        { $pull: { assignedStaff: { staffId: safeTargetId } } }
      );

      // 🔥 RESET ASSIGNED GRIEVANCES TO PENDING
      const grievanceQuery = {
        assignedTo: safeTargetId,
        ...(isStillAdmin && deptToRemove ? { $or: [{ category: deptToRemove }, { department: deptToRemove }] } : {}),
        status: { $nin: ["Resolved", "Rejected"] }
      };

      const updateResult = await Grievance.updateMany(
        grievanceQuery,
        {
          $set: { status: "Pending", assignedTo: null, assignedRole: null, assignedBy: null, deadlineDate: null }
        }
      );

      console.log(`🔄 Reset ${updateResult.modifiedCount} grievances for staff ${safeTargetId}`);

      // ✅ SEND NOTIFICATION EMAIL
      const demotionDate = new Date().toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata"
      });

      const demotionEmailBody = isStillAdmin ? `
        <h2 style="color: #64748b;">Department Assignment Update</h2>
        <p>Dear ${targetMember.fullName},</p>
        <p>This is to inform you that your administrative responsibilities for <strong>${removedDept}</strong> have concluded.</p>
        <p>You continue to serve as Administrator for: <strong>${targetMember.adminDepartments.join(", ")}</strong>.</p>
        <p><strong>Date & Time:</strong> ${demotionDate}</p>
        <div style="background: #f0fdf4; padding: 15px; border-radius: 8px; border: 1px solid #22c55e; color: #15803d; margin-top: 10px;">
          <strong>ℹ️ Note:</strong> You can continue using your <strong>'Admin'</strong> login and switch between your active departments using the department switcher.
        </div>
      ` : `
        <h2 style="color: #64748b;">Role Update Notification</h2>
        <p>Dear ${targetMember.fullName},</p>
        <p>This is to respectfully inform you that your administrative responsibilities for <strong>${removedDept}</strong> have concluded.</p>
        <p>You have been reassigned as a <strong>General Staff</strong> member.</p>
        <p><strong>Date & Time:</strong> ${demotionDate}</p>
        <p>We sincerely appreciate your contributions and leadership during your tenure.</p>
        <div style="background: #fef3c7; padding: 15px; border-radius: 8px; border: 1px solid #f59e0b; color: #92400e; margin-top: 10px;">
          <strong>ℹ️ Note:</strong> Please use the <strong>'Staff'</strong> option to login from now on.
        </div>
      `;

      // 🔥 ASYNC EMAIL (Fire and Forget)
      transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: targetMember.email,
        subject: `Role Update - ${removedDept} (Ref: ${Date.now().toString().slice(-4)})`,
        html: demotionEmailBody
      }).then(() => console.log(`✅ Demotion/update email sent to ${targetMember.email}`))
        .catch(emailErr => console.error("⚠️ Email sending failed:", emailErr));

      const resultMsg = isStillAdmin
        ? `✅ Removed ${removedDept} from ${targetMember.fullName}. Remaining department(s): ${targetMember.adminDepartments.join(", ")}.`
        : `✅ ${targetMember.fullName} removed from department role. ${updateResult.modifiedCount} grievances reset to Pending.`;

      io.emit("departments:updated", { action: "role_demoted", staffId: targetMember.id, department: removedDept });
      io.emit("staff:updated");
      res.json({ message: resultMsg });
    } else if (action === "update_permissions") {
      const permissions = req.body.delegatedPermissions || req.body.permissions;
      if (!permissions || typeof permissions !== "object") {
        return res.status(400).json({ message: "Permissions object is required" });
      }

      // 1. Target staff's department
      const targetDept = department || targetMember.adminDepartment || targetMember.staffDepartment || "";

      const normCompare = (a, b) => {
        if (!a || !b) return false;
        const cleanA = a.trim().toLowerCase().replace(/&/g, "and");
        const cleanB = b.trim().toLowerCase().replace(/&/g, "and");
        return cleanA === cleanB || cleanA.includes(cleanB) || cleanB.includes(cleanA);
      };

      // If requester is not master admin, verify requester is admin of targetMember's department
      if (!isMaster) {
        const isAuthorized = requesterDepts.some(d => normCompare(d, targetDept));
        if (!isAuthorized) {
          return res.status(403).json({ message: "❌ You can only update permissions for staff in your department." });
        }
      }

      // 2. Fetch Department's active permissions from Department model to enforce Ceiling Rule
      let deptDoc = await Department.findOne({
        name: { $regex: new RegExp(`^${(targetDept || "").trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, "i") }
      });
      if (!deptDoc) {
        const allDepts = await Department.find({});
        deptDoc = allDepts.find(d => normCompare(d.name, targetDept));
      }

      const isStudentSection = (targetDept || "").toLowerCase() === "student section";
      const isHR = (targetDept || "").toLowerCase() === "hr";

      const deptAllowsStudentRecords = deptDoc?.allowStudentRecords !== undefined ? !!deptDoc.allowStudentRecords : isStudentSection;
      const deptAllowsStaffRecords = deptDoc?.allowStaffRecords !== undefined ? !!deptDoc.allowStaffRecords : isHR;
      const deptAllowsRegStudents = !!deptDoc?.allowRegisteredStudents;
      const deptAllowsRegStaff = !!deptDoc?.allowRegisteredStaff;

      // 3. Enforce ceiling limit (cannot grant what department does not possess)
      const sanitizedPermissions = {
        allowStudentRecords: deptAllowsStudentRecords ? !!permissions.allowStudentRecords : false,
        allowStaffRecords: deptAllowsStaffRecords ? !!permissions.allowStaffRecords : false,
        allowRegisteredStudents: deptAllowsRegStudents ? !!permissions.allowRegisteredStudents : false,
        allowRegisteredStaff: deptAllowsRegStaff ? !!permissions.allowRegisteredStaff : false,
      };

      // 4. Update both User and StaffUser models
      targetMember.delegatedPermissions = sanitizedPermissions;
      await targetMember.save();

      await StaffUser.findOneAndUpdate(
        { id: safeTargetId },
        { $set: { delegatedPermissions: sanitizedPermissions } },
        { new: true }
      );

      console.log(`✅ Updated delegated permissions for ${targetMember.fullName} (${safeTargetId}):`, sanitizedPermissions);

      io.emit("departments:updated", { action: "permissions_updated" });
      io.emit("staff:updated");

      return res.json({
        message: `✅ Permissions successfully updated for ${targetMember.fullName}.`,
        delegatedPermissions: sanitizedPermissions
      });
    } else if (action === "set_dept_access") {
      if (!isMaster) {
        return res.status(403).json({ message: "❌ Only Super Admins can configure grievance access levels for department heads." });
      }
      const cleanDept = String(department || "").trim();
      if (!cleanDept) {
        return res.status(400).json({ message: "Department name is required." });
      }
      if (!targetIsDeptAdmin) {
        return res.status(400).json({ message: `${targetMember.fullName} is not currently a Department Head.` });
      }

      const matchedDept = targetAdminDepts.find(d => normalizeDeptKey(d) === normalizeDeptKey(cleanDept));
      if (!matchedDept) {
        return res.status(400).json({ message: `${targetMember.fullName} is not assigned as Head of ${cleanDept}.` });
      }

      const nextMode = normalizeAccessMode(accessMode);
      const nextPerms = pruneAdminDepartmentPermissions(
        upsertAdminDepartmentPermission(mergedTargetDeptPerms, matchedDept, nextMode),
        targetAdminDepts
      );

      await Promise.all([
        targetUserDoc ? User.findOneAndUpdate({ id: safeTargetId }, { $set: { adminDepartmentPermissions: nextPerms } }) : Promise.resolve(),
        targetStaffDoc ? StaffUser.findOneAndUpdate({ id: safeTargetId }, { $set: { adminDepartmentPermissions: nextPerms } }) : Promise.resolve(),
        AdminStaffModel.findOneAndUpdate({ id: safeTargetId }, { $set: { adminDepartmentPermissions: nextPerms } }),
      ]);

      io.emit("departments:updated", {
        action: "dept_access_updated",
        staffId: safeTargetId,
        department: matchedDept,
        accessMode: nextMode
      });
      io.emit("staff:updated");

      const modeLabel = nextMode === "view_only" ? "View Only" : "Can Resolve";
      return res.json({
        message: `✅ Updated ${targetMember.fullName}'s access in ${matchedDept} to "${modeLabel}".`,
        adminDepartmentPermissions: nextPerms
      });
    } else {
      res.status(400).json({ message: "Invalid action" });
    }

  } catch (err) {
    console.error("Role Management Error:", err);
    res.status(500).json({ message: "Server Error" });
  }
});

// ✅ C. Get All Staff List (ROUTE NAME FIXED) with Staff Average Ratings
// New Route Name: /api/admin-staff/all (Matches Frontend)
// MERGED: Queries both User and StaffUser collections so dept admins see ALL
// staff who registered with their department, not just team members.
app.get("/api/admin-staff/all", async (req, res) => {
  try {
    let requesterId = "";
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      try {
        const token = req.headers.authorization.split(" ")[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET || "default_fallback_secret_key_12345");
        requesterId = String(decoded.id || "").trim().toUpperCase();
      } catch (e) {
        // invalid / expired token, continue without requesterId
      }
    }

    // 1. Visibility rules:
    // User 10001 can see all staff AND all other super admins.
    // Anyone other than 10001 CANNOT see 10001 anywhere!
    const userQuery = { role: { $in: ["staff", "admin"] } };
    const staffQuery = { role: { $in: ["staff", "admin"] } };

    if (requesterId === "10001") {
      // 10001 sees all staff and other super admins, hides self from the management list
      userQuery.id = { $ne: "10001" };
      staffQuery.id = { $ne: "10001" };
    } else {
      // Any other admin/user CANNOT see 10001 and cannot see master admins
      userQuery.id = { $ne: "10001" };
      staffQuery.id = { $ne: "10001" };
      userQuery.isMasterAdmin = { $ne: true };
      staffQuery.isMasterAdmin = { $ne: true };
    }

    // Fetch from BOTH collections
    const [userList, staffUserList, staffRecords] = await Promise.all([
      User.find(userQuery).select("id fullName email isDeptAdmin adminDepartment adminDepartments adminDepartmentPermissions role staffDepartment department school delegatedPermissions isMasterAdmin").lean(),
      StaffUser.find(staffQuery).select("id fullName email isDeptAdmin adminDepartment adminDepartments adminDepartmentPermissions role staffDepartment delegatedPermissions isMasterAdmin").lean(),
      StaffRecord.find({}).select("id department").lean()
    ]);

    // 2. Build lookup maps for fallback department resolution
    const staffRecordDeptMap = {};
    staffRecords.forEach(r => {
      if (r.id) staffRecordDeptMap[String(r.id).trim().toUpperCase()] = r.department;
    });

    // 3. Merge User + StaffUser into a single map keyed by uppercase ID
    //    StaffUser has the most accurate staffDepartment (set during registration),
    //    User has legacy fields like school/department. We combine both.
    const mergedMap = {};

    // First, add all User records
    userList.forEach(u => {
      const key = String(u.id || "").trim().toUpperCase();
      if (!key) return;
      mergedMap[key] = {
        ...u,
        adminDepartmentPermissions: Array.isArray(u.adminDepartmentPermissions) ? u.adminDepartmentPermissions : []
      };
    });

    // Then, merge StaffUser records (overwrite department fields if they have values)
    staffUserList.forEach(su => {
      const key = String(su.id || "").trim().toUpperCase();
      if (!key) return;

      if (mergedMap[key]) {
        // StaffUser is primary authority for staff accounts
        const existing = mergedMap[key];
        if (su.staffDepartment) {
          existing.staffDepartment = su.staffDepartment;
        }
        existing.adminDepartment = su.adminDepartment || "";
        if (su.isDeptAdmin !== undefined) {
          existing.isDeptAdmin = su.isDeptAdmin;
        }
        if (Array.isArray(su.adminDepartments)) {
          existing.adminDepartments = su.adminDepartments;
        }
        existing.adminDepartmentPermissions = mergeAdminDepartmentPermissions(
          su.adminDepartmentPermissions,
          existing.adminDepartmentPermissions
        );
        if (su.role) existing.role = su.role;
        if (su.fullName) existing.fullName = su.fullName;
        if (su.email) existing.email = su.email;
        if (su.isMasterAdmin !== undefined) existing.isMasterAdmin = su.isMasterAdmin;
        existing.delegatedPermissions = su.delegatedPermissions || existing.delegatedPermissions || {
          allowStudentRecords: false,
          allowStaffRecords: false,
          allowRegisteredStudents: false,
          allowRegisteredStaff: false
        };
      } else {
        // Staff exists in StaffUser but NOT in User (legacy) — add them!
        mergedMap[key] = {
          id: su.id,
          fullName: su.fullName || "",
          email: su.email || "",
          isDeptAdmin: su.isDeptAdmin || false,
          isMasterAdmin: su.isMasterAdmin || false,
          adminDepartment: su.adminDepartment || "",
          adminDepartments: su.adminDepartments || [],
          adminDepartmentPermissions: Array.isArray(su.adminDepartmentPermissions) ? su.adminDepartmentPermissions : [],
          role: su.role || "staff",
          staffDepartment: su.staffDepartment || "",
          department: su.staffDepartment || "",
          school: "",
          delegatedPermissions: su.delegatedPermissions || {
            allowStudentRecords: false,
            allowStaffRecords: false,
            allowRegisteredStudents: false,
            allowRegisteredStaff: false
          }
        };
      }
    });

    // Final security check: If requester is NOT 10001, strictly remove 10001
    if (requesterId !== "10001") {
      delete mergedMap["10001"];
    }

    const mergedStaffList = Object.values(mergedMap);

    // 4. Fetch all grievances with ratings
    const ratedGrievances = await Grievance.find({
      $or: [
        { isRated: true },
        { "rating.stars": { $exists: true, $ne: null } }
      ]
    }).select("_id category message assignedTo resolvedBy rating isRated");

    // 5. Enrich each staff with resolved department and ratings
    const staffWithRatings = mergedStaffList.map(staff => {
      const sId = String(staff.id || "").trim().toLowerCase();
      const sCleanId = String(staff.id || "").trim().toUpperCase();
      const sName = String(staff.fullName || "").trim().toLowerCase();

      // Resolved registered / profile department
      const registeredDept = staff.staffDepartment || staff.department || staff.school || staffRecordDeptMap[sCleanId] || "";
      const adminDept = staff.isDeptAdmin ? (staff.adminDepartment || registeredDept) : (staff.adminDepartment || "");

      // Find all rated grievances matching this staff member by ID or by Name
      const matched = ratedGrievances.filter(g => {
        const aTo = g.assignedTo ? String(g.assignedTo).trim().toLowerCase() : "";
        const rBy = g.resolvedBy ? String(g.resolvedBy).trim().toLowerCase() : "";

        if (aTo && (aTo === sId || (sName && aTo === sName) || (sId && aTo.includes(sId)) || (sName && aTo.includes(sName)))) {
          return true;
        }
        if (rBy && (rBy === sId || (sName && rBy === sName) || (sId && rBy.includes(sId)) || (sName && rBy.includes(sName)))) {
          return true;
        }
        return false;
      });

      const totalRatings = matched.length;
      const totalStars = matched.reduce((sum, g) => sum + (Number(g.rating?.stars) || 0), 0);
      const averageRating = totalRatings > 0 ? Number((totalStars / totalRatings).toFixed(1)) : null;

      const ratingsList = matched.map(g => ({
        grievanceId: g._id,
        category: g.category,
        stars: g.rating?.stars,
        feedback: g.rating?.feedback || "",
        ratedAt: g.rating?.ratedAt || null
      }));

      return {
        ...staff,
        staffDepartment: registeredDept,
        department: registeredDept,
        adminDepartment: adminDept,
        averageRating,
        totalRatings,
        ratingsList
      };
    });

    res.json(staffWithRatings);
  } catch (err) {
    console.error("Staff fetch error:", err);
    res.status(500).json({ message: "Error fetching staff list" });
  }
});

app.get("/api/admin/staff/:department", verifyToken, async (req, res) => {
  try {
    const { department } = req.params;
    const cleanDept = decodeURIComponent(department).trim();
    const escaped = cleanDept.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = escaped
      .replace(/\s*(?:&|and)\s*/gi, "\\s*(?:&|and)\\s*")
      .replace(/\s+/g, "\\s+");
    const deptRegex = new RegExp(`^${pattern}$`, "i");

    // Fetch faculty & staff belonging to that department (exclude Master Admin)
    const staff = await User.find({
      role: "staff",
      $or: [
        { adminDepartment: { $regex: deptRegex } },
        { staffDepartment: { $regex: deptRegex } },
        { department: { $regex: deptRegex } }
      ],
      isMasterAdmin: { $ne: true }
    }).select("id fullName email staffDepartment adminDepartment isDeptAdmin");

    res.json(staff);
  } catch (err) {
    res.status(500).json({ message: "Error fetching department staff" });
  }
});

// 🔥 Transfer Ownership / Promote to Super Admin Route
app.post("/api/admin/transfer-ownership", verifyToken, async (req, res) => {
  try {
    const { newMasterId } = req.body;
    const requesterId = String(req.user.id || "").trim().toUpperCase();

    // 1. Verify Request is from Current Master Admin or 10001
    const [currentMasterUser, currentMasterStaff] = await Promise.all([
      User.findOne({ id: requesterId }),
      StaffUser.findOne({ id: requesterId })
    ]);

    const isCurrentMaster = requesterId === "10001" ||
      Boolean(currentMasterUser?.isMasterAdmin) ||
      Boolean(currentMasterStaff?.isMasterAdmin);

    if (!isCurrentMaster) {
      return res.status(403).json({ message: "❌ Only a Super/Master Admin can perform this action." });
    }

    // 2. Validate New Master ID
    const safeTargetId = String(newMasterId || "").trim().toUpperCase();
    if (safeTargetId === requesterId) {
      return res.status(400).json({ message: "You already have Super Admin privileges." });
    }

    const [targetUser, targetStaff] = await Promise.all([
      User.findOne({ id: safeTargetId }),
      StaffUser.findOne({ id: safeTargetId })
    ]);

    if (!targetUser && !targetStaff) {
      return res.status(404).json({ message: "Target user not found." });
    }

    // 3. TRANSFER / PROMOTION LOGIC:
    if (requesterId === "10001") {
      // 👑 SPECIAL HARDCODED FEATURE FOR 10001:
      // When 10001 makes someone a Super Admin:
      // - The target becomes Super Admin.
      // - 10001 ALSO remains Super Admin (permanent root super admin).
      if (targetUser) {
        targetUser.isMasterAdmin = true;
        targetUser.role = "admin";
        targetUser.isDeptAdmin = false;
        targetUser.adminDepartment = "";
        await targetUser.save();
      }
      if (targetStaff) {
        targetStaff.isMasterAdmin = true;
        targetStaff.role = "admin";
        targetStaff.isDeptAdmin = false;
        targetStaff.adminDepartment = "";
        await targetStaff.save();
      }

      // Hardcode safeguard: Ensure 10001 is permanently Master Admin in both collections
      await User.updateOne({ id: "10001" }, { $set: { isMasterAdmin: true, role: "admin" } });
      await StaffUser.updateOne({ id: "10001" }, { $set: { isMasterAdmin: true, role: "admin" } });

      const targetName = targetUser?.fullName || targetStaff?.fullName || safeTargetId;
      console.log(`👑 User 10001 appointed ${targetName} (${safeTargetId}) as Super Admin. 10001 remains Super Admin.`);

      return res.json({
        success: true,
        is10001: true,
        message: `✅ Successfully appointed ${targetName} (${safeTargetId}) as Super Administrator. You also remain Super Admin.`
      });
    } else {
      // 👤 NON-10001 SUPER ADMIN TRANSFERRING RIGHTS:
      // When any other Super Admin promotes someone else:
      // - The promoting Super Admin is demoted to staff (ownership forfeited).
      // - The 3rd person becomes Super Admin.
      // - User 10001 STILL remains Super Admin (never demoted or modified).
      if (currentMasterUser) {
        currentMasterUser.isMasterAdmin = false;
        currentMasterUser.role = "staff";
        await currentMasterUser.save();
      }
      if (currentMasterStaff) {
        currentMasterStaff.isMasterAdmin = false;
        currentMasterStaff.role = "staff";
        await currentMasterStaff.save();
      }

      if (targetUser) {
        targetUser.isMasterAdmin = true;
        targetUser.role = "admin";
        targetUser.isDeptAdmin = false;
        targetUser.adminDepartment = "";
        await targetUser.save();
      }
      if (targetStaff) {
        targetStaff.isMasterAdmin = true;
        targetStaff.role = "admin";
        targetStaff.isDeptAdmin = false;
        targetStaff.adminDepartment = "";
        await targetStaff.save();
      }

      // Safeguard: Ensure 10001 always remains Super Admin
      await User.updateOne({ id: "10001" }, { $set: { isMasterAdmin: true, role: "admin" } });
      await StaffUser.updateOne({ id: "10001" }, { $set: { isMasterAdmin: true, role: "admin" } });

      const targetName = targetUser?.fullName || targetStaff?.fullName || safeTargetId;
      console.log(`👑 Ownership Transferred: ${requesterId} -> ${targetName} (${safeTargetId}). 10001 remains Super Admin.`);

      return res.json({
        success: true,
        is10001: false,
        message: `✅ Super Administrator rights successfully transferred to ${targetName} (${safeTargetId}).`
      });
    }
  } catch (err) {
    console.error("Transfer Error:", err);
    res.status(500).json({ message: "Transfer failed", error: err.message });
  }
});

// 👑 CREATE DEDICATED SUPER ADMIN (Only Root 10001)
app.post("/api/admin/create-super-admin", verifyToken, async (req, res) => {
  try {
    const requesterId = String(req.user?.id || "").trim().toUpperCase();

    // Strict Root Authorization: Only Root Super Admin (10001) can directly provision
    if (requesterId !== "10001" && !req.user?.isMasterAdmin) {
      return res.status(403).json({ message: "❌ Only Root Super Admin (10001) can create dedicated Super Admin credentials." });
    }

    const { id, password, fullName, email } = req.body;

    if (!id || !password) {
      return res.status(400).json({ message: "Admin ID and Password are required." });
    }

    const safeId = String(id).trim().toUpperCase();
    const cleanPassword = String(password).trim();

    if (safeId === "10001") {
      return res.status(400).json({ message: "ID 10001 is reserved for the Root Super Administrator." });
    }

    if (cleanPassword.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters long." });
    }

    // Prevent conflict with 8-digit Student ID format
    if (/^\d{8}$/.test(safeId)) {
      return res.status(400).json({ message: "Invalid ID format: 8-digit numeric IDs are reserved for Students." });
    }

    // Check if ID is already registered as student
    const existingStudent = await StudentUser.findOne({ $or: [{ id: safeId }, { ctuId: safeId }] });
    if (existingStudent) {
      return res.status(400).json({ message: `ID ${safeId} is already registered as a student account.` });
    }

    const hashedPassword = await bcrypt.hash(cleanPassword, 10);
    const adminFullName = (fullName && fullName.trim()) ? fullName.trim() : `Super Admin (${safeId})`;
    const adminEmail = (email && email.trim()) ? email.trim().toLowerCase() : "";

    // 1. Upsert StaffUser collection
    await StaffUser.findOneAndUpdate(
      { id: safeId },
      {
        $set: {
          id: safeId,
          fullName: adminFullName,
          email: adminEmail,
          password: hashedPassword,
          role: "admin",
          isMasterAdmin: true,
          isDeptAdmin: false,
          adminDepartment: "",
          adminDepartments: [],
          staffDepartment: "Central Administration",
          isVerified: true,
          isOtpVerified: true,
          otpPending: false,
          isDirectProvisioned: true,
          mustChangePassword: true
        }
      },
      { upsert: true, new: true }
    );

    // 2. Sync to User collection
    await User.findOneAndUpdate(
      { id: safeId },
      {
        $set: {
          id: safeId,
          fullName: adminFullName,
          email: adminEmail,
          password: hashedPassword,
          role: "admin",
          isMasterAdmin: true,
          isDeptAdmin: false,
          adminDepartment: "",
          adminDepartments: [],
          staffDepartment: "Central Administration",
          isVerified: true
        }
      },
      { upsert: true }
    );

    // 3. Sync to StaffRecord to keep university directory and comparison tables aligned
    await StaffRecord.findOneAndUpdate(
      { id: safeId },
      {
        $set: {
          id: safeId,
          fullName: adminFullName,
          email: adminEmail,
          role: "admin",
          department: "Central Administration",
          staffType: "Non-Teaching",
          designation: "Super Administrator",
          isRegistered: true,
          registeredUserId: safeId,
          registeredAt: new Date(),
          registeredEmail: adminEmail,
          registeredRole: "admin"
        }
      },
      { upsert: true }
    );

    try {
      invalidateComparisonCache();
    } catch (_) {}

    console.log(`👑 Super Admin account created by ${requesterId} for ID: ${safeId} (${adminFullName})`);

    return res.status(201).json({
      success: true,
      message: `✅ Dedicated Super Admin created successfully for ID: ${safeId}.`,
      admin: {
        id: safeId,
        fullName: adminFullName,
        email: adminEmail,
        role: "admin",
        isMasterAdmin: true
      }
    });
  } catch (err) {
    console.error("Create Super Admin Error:", err);
    res.status(500).json({ message: "Failed to create Super Admin account", error: err.message });
  }
});

// 👑 REVOKE SUPER ADMIN (Only Root 10001, target cannot be 10001)
app.post("/api/admin/revoke-super-admin", verifyToken, async (req, res) => {
  try {
    const requesterId = String(req.user?.id || "").trim().toUpperCase();
    if (requesterId !== "10001") {
      return res.status(403).json({ message: "❌ Only Root Super Admin (10001) can revoke Super Admin privileges." });
    }

    const { targetStaffId } = req.body;
    const safeTargetId = String(targetStaffId || "").trim().toUpperCase();

    if (safeTargetId === "10001") {
      return res.status(403).json({ message: "❌ Account 10001 is the permanent Root Super Admin and cannot be demoted." });
    }

    const [targetUser, targetStaff] = await Promise.all([
      User.findOne({ id: safeTargetId }),
      StaffUser.findOne({ id: safeTargetId })
    ]);

    if (!targetUser && !targetStaff) {
      return res.status(404).json({ message: `Target account ${safeTargetId} not found.` });
    }

    if (targetUser) {
      targetUser.isMasterAdmin = false;
      targetUser.role = "staff";
      await targetUser.save();
    }
    if (targetStaff) {
      targetStaff.isMasterAdmin = false;
      targetStaff.role = "staff";
      await targetStaff.save();
    }

    console.log(`👑 User 10001 revoked Super Admin privileges from: ${safeTargetId}`);

    return res.json({
      success: true,
      message: `✅ Super Admin privileges revoked from ${targetStaff?.fullName || targetUser?.fullName || safeTargetId}. Account is now regular staff.`
    });
  } catch (err) {
    console.error("Revoke Super Admin Error:", err);
    res.status(500).json({ message: "Failed to revoke Super Admin", error: err.message });
  }
});

// ------------------ 8️⃣ FILE UPLOAD (Disk → GridFS Stream) ------------------

app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    console.error("❌ [UPLOAD] No file found in request body");
    return res.status(400).json({ message: "No file uploaded" });
  }

  const filename = `${Date.now()}-${req.file.originalname}`;

  // ✅ FIX: Read from disk path (diskStorage saves to disk, NOT buffer)
  const readableStream = fs.createReadStream(req.file.path);

  const uploadStream = gridfsBucket.openUploadStream(filename, { contentType: req.file.mimetype });
  readableStream.pipe(uploadStream);

  uploadStream.on("error", (err) => {
    console.error("❌ [UPLOAD] Stream Error:", err);
    // Clean up temp file on error
    fs.unlink(req.file.path, () => { });
    res.status(500).json({ message: "Error uploading file" });
  });

  uploadStream.on("finish", () => {
    // ✅ Clean up temp file after successful GridFS upload
    fs.unlink(req.file.path, (unlinkErr) => {
      if (unlinkErr) console.warn("⚠️ Could not delete temp file:", unlinkErr.message);
    });

    console.log(`✅ [UPLOAD] File saved to GridFS: ${filename}`);
    res.json({
      filename: filename,
      fileId: uploadStream.id,
      contentType: req.file.mimetype,
      originalName: req.file.originalname
    });
  });
});

app.get("/api/file/:filename", async (req, res) => {
  try {
    //  FIX: Use gridfsBucket (Native) instead of gfs (gridfs-stream) for reliability
    const files = await gridfsBucket.find({ filename: req.params.filename }).toArray();
    if (!files || files.length === 0) return res.status(404).json({ err: "No file found" });

    const file = files[0];
    res.set("Content-Type", file.contentType);
    const readstream = gridfsBucket.openDownloadStreamByName(file.filename);
    readstream.pipe(res);
  } catch (err) {
    console.error("File download error:", err);
    res.status(500).json({ err: "Server Error" });
  }
});

// ------------------ 9️⃣ Mount Routes ------------------

app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use("/api/auth", authRoutes);
app.put("/api/grievances/hide/:id", verifyToken, hideGrievance);
app.use("/api/grievances", grievanceExportRoutes); // ✅ Grievance & Custom Excel Export Routes
app.use("/api/export", grievanceExportRoutes);
app.use("/api/grievances", grievanceRoutes);
app.use("/api/chat", chatRoutes);
app.get("/", (req, res) => res.send("✅ Backend Running"));

// ------------------ 🔟 API 404 & JSON ERROR HANDLING ------------------
// Catch-all for unmatched API routes: ALWAYS return JSON (never HTML)
app.use("/api", (req, res) => {
  res.status(404).json({ message: `API route ${req.method} ${req.originalUrl} not found` });
});

// Global API error handler ensuring all uncaught API errors return structured JSON
app.use((err, req, res, next) => {
  console.error("❌ [API Middleware Error]:", err.message || err);
  if (res.headersSent) {
    return next(err);
  }
  const status = typeof err.status === "number" ? err.status : 500;
  res.status(status).json({
    message: err.message || "Internal server error"
  });
});


const PORT = process.env.PORT || 5000;

// 🛡️ Nginx Keep-Alive alignment (prevent 502 Bad Gateway race conditions)
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

// 🛡️ Global Exception Handlers to avoid silent deadlocks
process.on("unhandledRejection", (reason, promise) => {
  console.error("⚠️ [Server] Unhandled Rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("❌ [Server] Uncaught Exception:", err);
});

server.listen(PORT, "0.0.0.0", () => console.log(`🚀 Server running: http://0.0.0.0:${PORT}`));