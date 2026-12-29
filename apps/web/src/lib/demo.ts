// Type-only import: erased at build, so this file stays Edge-safe for middleware.
import type { Prisma } from "@cnc/database";
// The shared read-only demo login (demo@cncrealtygroup.com) that Ryan gives to
// recruits. Edge-safe: middleware imports this file, so no Node-only imports.

export const DEMO_MESSAGE = "This is a demo — changes aren't saved.";
export const DEMO_BANNER = "You're viewing a demo — changes aren't saved.";

// A demo login lasts at most this long after sign-in.
export const DEMO_SESSION_MS = 24 * 60 * 60 * 1000;

// Shown to demo sessions instead of real announcements. Worded to promise no
// dates or events.
export const DEMO_ANNOUNCEMENTS = [
  {
    id: "demo-announcement-1",
    title: "Welcome to CnC!",
    body: "Your Documents tab has everything you need to get started: your ICA, transfer forms, and W-9.",
    daysAgo: 2,
  },
  {
    id: "demo-announcement-2",
    title: "Disclosure reminder",
    body: "Reminder: Upload signed disclosures to your file checklist within 3 days of acceptance.",
    daysAgo: 9,
  },
  {
    id: "demo-announcement-3",
    title: "New Academy video",
    body: "New video added to the Academy: Completing Seller Disclosures with Authentisign.",
    daysAgo: 16,
  },
];

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// GET routes that hand out upload links: a read by method, a write in effect.
const DEMO_BLOCKED_GETS = new Set(["/api/upload-url", "/api/wizard-photo/upload-url"]);

// True when a demo session must be refused this API request. next-auth's own
// endpoints stay open so a demo visitor can always sign out.
export function isDemoBlockedRequest(method: string, pathname: string): boolean {
  if (!pathname.startsWith("/api/") || pathname.startsWith("/api/auth/")) return false;
  const m = method.toUpperCase();
  if (READ_METHODS.has(m)) return m === "GET" && DEMO_BLOCKED_GETS.has(pathname);
  return true;
}

// Where-clause pieces that keep the demo out of admin, public and cron queries.
export const NOT_DEMO_AGENT = { isDemo: false } as const;
// For rows with an `agent` relation. NOT keeps rows whose agent is null.
export const NOT_DEMO_OWNED = { NOT: { agent: { isDemo: true } } } as const;
// Activities hang off a lead or a transaction; drop both kinds for the demo.
export const NOT_DEMO_ACTIVITY: Prisma.ActivityWhereInput = {
  AND: [
    { NOT: { lead: { agent: { isDemo: true } } } },
    { NOT: { transactionFile: { agent: { isDemo: true } } } },
  ],
};
