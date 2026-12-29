import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

// Every admin, public and cron query that lists agents or other agents' data
// must leave the shared demo login out. Each file below must use the demo
// filters from @/lib/demo. A new cross-agent query belongs on this list.
const SRC = path.resolve(__dirname, "../..");

const MUST_HIDE_DEMO = [
  // public
  "app/(agents)/agents/[slug]/page.tsx",
  "app/api/agents/[slug]/contact/route.ts",
  "app/sitemaps/[name]/route.ts",
  // admin
  "app/(dashboard)/admin/page.tsx",
  "app/(dashboard)/admin/agents/page.tsx",
  "app/(dashboard)/admin/leads/page.tsx",
  "app/api/admin/agents-list/route.ts",
  "app/api/admin/audit-queue/route.ts",
  "app/api/admin/files/route.ts",
  "app/api/admin/reports/route.ts",
  "app/api/announcements/[id]/send/route.ts",
  "app/api/leads/route.ts",
  // crons / automation
  "app/api/cron/deadline-reminders/route.ts",
  "app/api/cron/listing-expiration-warnings/route.ts",
  "app/api/cron/action-plans/route.ts",
  "lib/auto-status.ts",
];

const DEMO_FILTER = /\bNOT_DEMO_(AGENT|OWNED|ACTIVITY)\b/g;

describe("demo is hidden from public, admin and cron queries", () => {
  it.each(MUST_HIDE_DEMO)("%s uses the demo filters", (file) => {
    const src = fs.readFileSync(path.join(SRC, file), "utf8");
    expect(src).toMatch(/from "@\/lib\/demo"/);
    const queries = (src.match(/prisma\.\w+\.(findMany|findUnique|count|groupBy)\(/g) ?? []).length;
    const filters = (src.match(DEMO_FILTER) ?? []).length - 1; // minus the import line
    expect(queries).toBeGreaterThan(0);
    expect(filters).toBeGreaterThan(0);
  });
});
