import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import Grievance from "../models/GrievanceModel.js";
import {
  autoCloseExpiredVerifications,
  buildExpiredVerificationQuery,
  getVerificationCutoffDate,
  getVerificationWindowHours,
} from "../utils/verificationAutoClose.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, "..", ".env") });

async function main() {
  const args = new Set(process.argv.slice(2));
  const shouldApply = args.has("--apply");
  const skipEmail = args.has("--no-email");
  const windowHours = getVerificationWindowHours();

  if (!process.env.MONGO_URI) {
    console.error("❌ MONGO_URI is not set in .env");
    process.exit(1);
  }

  const conn = await mongoose.connect(process.env.MONGO_URI);
  console.log(`✅ MongoDB Connected: ${conn.connection.host} (${conn.connection.name})`);

  const now = new Date();
  const cutoffDate = getVerificationCutoffDate(now, windowHours);

  const [statusCounts, allVerification, expiredDocs] = await Promise.all([
    Grievance.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Grievance.find({ status: "Verification" })
      .select("_id userId name email category resolutionProposedAt updatedAt createdAt")
      .lean(),
    Grievance.find(buildExpiredVerificationQuery(cutoffDate))
      .select("_id userId name email category resolutionProposedAt updatedAt createdAt")
      .lean(),
  ]);

  console.log(`🕒 Now: ${now.toISOString()} | Cutoff (${windowHours}h): ${cutoffDate.toISOString()}`);
  console.log("📊 Status breakdown:", JSON.stringify(statusCounts));
  console.log(`🔎 Total in Verification: ${allVerification.length} | Expired (>${windowHours}h): ${expiredDocs.length}`);

  for (const g of allVerification) {
    const ref = g.resolutionProposedAt || g.updatedAt;
    const ageHours = ref ? ((now.getTime() - new Date(ref).getTime()) / 3600000).toFixed(2) : "N/A";
    const isExpired = expiredDocs.some((d) => String(d._id) === String(g._id));
    console.log(
      `  - ${g._id} | userId=${g.userId} | dept=${g.category} | proposed=${g.resolutionProposedAt || "null"} | updated=${g.updatedAt} | age=${ageHours}h | expired=${isExpired}`
    );
  }

  if (shouldApply) {
    const summary = await autoCloseExpiredVerifications({
      now,
      windowHours,
      notifyEmail: skipEmail ? null : undefined,
    });
    console.log("✅ Auto-close applied:", JSON.stringify(summary));
  } else {
    console.log("ℹ️ Dry run only. Re-run with --apply to resolve expired Verification grievances.");
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("❌ Script failed:", err);
  try {
    await mongoose.disconnect();
  } catch (_) {}
  process.exit(1);
});
