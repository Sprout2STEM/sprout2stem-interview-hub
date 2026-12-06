// Removes the invented demonstration people and their data, keeping the organization's setup and real
// accounts (see scripts/lib/remove-demo.ts). A dry run unless --yes is given.
//
//   npm run demo:remove                                       (local database, DATABASE_URL_ADMIN)
//   npm run demo:remove -- --owner-env <file> --yes           (hosted; file from `vercel env pull`)
//   ... --support-contact recruitment@your-org.example        (contact address shown to applicants)
//
// Refuses in real-data mode. To bring the demonstration back, run the seed again on an empty database.
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { loadEnv, requireEnv } from "./lib/env";
import { removeDemoData } from "./lib/remove-demo";

loadEnv();
const arg = (name: string) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const ownerEnv = arg("--owner-env");
const url = ownerEnv
  ? readFileSync(ownerEnv, "utf8").match(/^DATABASE_URL_UNPOOLED="?([^"\r\n]+)"?/m)?.[1]
  : requireEnv("DATABASE_URL_ADMIN");
if (!url) throw new Error("No database URL found.");
const supportContact = arg("--support-contact")?.trim().toLowerCase();
if (supportContact && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(supportContact)) throw new Error("--support-contact is not an email address.");
const apply = process.argv.includes("--yes");

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const r = await removeDemoData(sql, { apply, supportContact });
  console.log(apply ? "Removed:" : "Dry run (nothing changed). Would remove:");
  console.log(`  ${r.people} invented people (${r.staff} staff, ${r.applicants} applicants)`);
  console.log(`  ${r.applications} applications, ${r.interviews} interviews, ${r.scorecards} scorecards`);
  console.log(`  ${r.notifications} notifications, ${r.emails} emails from the demonstration`);
  console.log(`  Rounds reset to draft: ${r.cyclesReset.length ? r.cyclesReset.join(", ") : "none"}`);
  console.log(`Kept ${r.kept} real account(s).${apply ? "" : " Run again with --yes to apply."}`);
} finally {
  await sql.end();
}
