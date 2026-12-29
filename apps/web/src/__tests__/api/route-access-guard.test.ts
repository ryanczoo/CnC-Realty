import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { isDemoBlockedRequest } from "@/lib/demo";

// Guards against routes that let ANY logged-in user (including a self-registered
// buyer) in. Found 2026-12-28: /api/agent-onboarding, left over from the old
// self-serve /join/agent page, let a buyer promote themselves to AGENT.
//
// If this test fails because you added a route: decide whether a buyer should be
// able to call it. If not, gate it (requireAuth("AGENT"/"ADMIN"), an ownership
// check, or an agentId check). If yes, add it to REVIEWED_LOGIN_ONLY with why.

const API_DIR = path.resolve(__dirname, "../../app/api");

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return routeFiles(full);
    return e.name === "route.ts" ? [full] : [];
  });
}

const routes = routeFiles(API_DIR).map((file) => ({
  route: path.relative(API_DIR, path.dirname(file)).split(path.sep).join("/"),
  src: fs.readFileSync(file, "utf8"),
}));

const READS_SESSION = /getServerSession\(|requireAuth\(/;

// Any of these means the route checks more than "is someone logged in".
const GATES = [
  /requireAuth\(\s*["'](ADMIN|AGENT)["']\s*\)/, // role-gated helper
  /role\s*(!==|===)\s*["'](ADMIN|AGENT)["']/, // explicit role check
  /getFileAndVerifyAccess\(/, // must own the file (or be admin)
  /checkOwnership\(/, // must own the record (or be admin)
  /if\s*\(\s*!\s*(session\.user\.)?agentId\s*\)/, // must have an agent profile
];

// Routes a buyer may call on purpose. Each only touches the caller's own data
// or serves blank forms. Reviewed 2026-12-29.
const REVIEWED_LOGIN_ONLY: Record<string, string> = {
  "account/agent-profile": "reads/updates the caller's own agent row only (no-op without one)",
  "account/headshot-upload": "updates the caller's own agent headshot only",
  "account/profile": "updates the caller's own name; agent fields only on their own row",
  "account/saved-properties": "caller's own saved homes",
  "account/tour-requests": "caller's own tour requests, matched by their email",
  "documents/w9": "blank IRS W-9 form",
  "saved-properties": "caller's own saved homes",
  "saved-properties/[mlsNumber]": "caller's own saved homes",
  "saved-searches": "caller's own saved searches",
  "saved-searches/[id]": "caller's own saved searches",
  "transfer-forms/[type]": "blank transfer form",
  "wizard-photo": "only the caller's own upload prefix; unused photos removed by cron",
  "wizard-photo/upload-url": "only the caller's own upload prefix, size-capped",
};

describe("API route access guard", () => {
  it("finds the API routes", () => {
    expect(routes.length).toBeGreaterThan(100);
  });

  it("every login-only route has been reviewed", () => {
    const loginOnly = routes
      .filter((r) => READS_SESSION.test(r.src) && !GATES.some((g) => g.test(r.src)))
      .map((r) => r.route)
      .sort();
    expect(loginOnly).toEqual(Object.keys(REVIEWED_LOGIN_ONLY).sort());
  });

  it("every API write is blocked for demo sessions", () => {
    const writeMethod = /export\s+(?:async\s+)?function\s+(POST|PATCH|PUT|DELETE)\b/g;
    const missed: string[] = [];
    for (const r of routes) {
      const path = `/api/${r.route}`;
      if (!r.route.startsWith("auth/")) {
        for (const [, method] of Array.from(r.src.matchAll(writeMethod))) {
          if (!isDemoBlockedRequest(method, path)) missed.push(`${method} ${path}`);
        }
      }
      if (r.src.includes("getPresignedPutUrl(") && !isDemoBlockedRequest("GET", path)) {
        missed.push(`GET ${path} (hands out upload links)`);
      }
    }
    expect(missed).toEqual([]);
  });

  it("only admin-gated routes can make a user an AGENT or ADMIN", () => {
    const writesUser = /\b(prisma|tx)\.user\.(create|update|updateMany|upsert)\(/;
    const grantsRole = /role:\s*["'](AGENT|ADMIN)["']/;
    const adminOnly = /requireAuth\(\s*["']ADMIN["']\s*\)/;
    const offenders = routes
      .filter((r) => writesUser.test(r.src) && grantsRole.test(r.src) && !adminOnly.test(r.src))
      .map((r) => r.route);
    expect(offenders).toEqual([]);
  });
});
