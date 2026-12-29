# Demo Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shared, read-only `demo@cncrealtygroup.com` agent login, with sample data, that Ryan gives to recruits so they can tour the agent back office.

**Architecture:** The demo is a normal AGENT whose `Agent.isDemo = true`. A single middleware chokepoint refuses every API write from demo sessions; the JWT callback limits demo sessions to 24h and ends them within 10 min of a password change; admin/public/cron queries filter demo rows out. Sample data comes from one idempotent script.

**Tech Stack:** Next.js 14.2 App Router, next-auth 4.24 (JWT), Prisma 5.22 / Neon Postgres (dev and prod share ONE database), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-demo-account-design.md`

## Global Constraints

- Demo message, exact: `This is a demo — changes aren't saved.`
- Banner copy, exact: `You're viewing a demo — changes aren't saved.`
- Demo email, exact: `demo@cncrealtygroup.com`. Display name: `CnC Demo Agent`.
- Demo session max: 24 hours from sign-in (`DEMO_SESSION_MS = 24 * 60 * 60 * 1000`).
- Password-change sign-out rides the existing 10-minute refresh (`AGENT_ID_REFRESH_INTERVAL_MS`); no new DB query for non-demo users, ever.
- Real (non-demo) sessions: unchanged — 30-day sessions, no password-change sign-out.
- Sample announcements, exact (title / body):
  1. `Welcome to CnC!` / `Your Documents tab has everything you need to get started: your ICA, transfer forms, and W-9.`
  2. `Disclosure reminder` / `Reminder: Upload signed disclosures to your file checklist within 3 days of acceptance.`
  3. `New Academy video` / `New video added to the Academy: Completing Seller Disclosures with Authentisign.`
- Dev and prod share one Neon DB: the migration is hand-written SQL applied with `prisma migrate deploy` (never `migrate dev`). The demo account/sample data is created ONLY after the new code is live (old live code has no demo protections).
- Reuse before creating: `requireAuth`/`checkOwnership` (`lib/api-auth.ts`), `formatDate` (`lib/utils.ts`), banner styling from `components/dashboard/DeadlineAlerts.tsx`, card styling from the announcements page.
- `src/__tests__/api/route-access-guard.test.ts` must keep passing.
- Push = live deploy: ask Ryan first; full suite + build + typecheck before asking.

## Review Focus

1. Sign-out must still work for a demo visitor (`POST /api/auth/signout` is a write) — expect: allowed.
2. A demo token whose cookie is chunked (`…session-token.0`) must not slip past the middleware — expect: matcher covers the `.0` cookie names too.
3. An expired/revoked demo session must yield NO session (not a half-session with a missing role that passes `requireAuth()`) — expect: `getServerSession` returns null.
4. A real lead or public contact must never route to the demo agent — expect: `/agents/<demo-slug>` and its contact POST return 404; demo absent from the admin assign dropdown.
5. Leads with no agent (`agentId: null`) must stay visible in admin after adding the demo filter — expect: the lead filter keeps null-agent leads.

Each line's test lives in the task noted: 1 → Task 3, 2 → Task 3, 3 → Task 2, 4 → Task 5, 5 → Task 1 + Task 5.

---

### Task 1: Schema flag + demo rules module

**Files:**
- Modify: `packages/database/prisma/schema.prisma` (model `Agent`: add `isDemo Boolean @default(false)`)
- Create: `packages/database/prisma/migrations/20261229120000_agent_is_demo/migration.sql`
- Create: `apps/web/src/lib/demo.ts`
- Test: `apps/web/src/__tests__/lib/demo.test.ts`

**Interfaces:**
- Produces (all from `@/lib/demo`):
  - `DEMO_MESSAGE: string`, `DEMO_BANNER: string`, `DEMO_SESSION_MS: number`
  - `DEMO_ANNOUNCEMENTS: { id: string; title: string; body: string; daysAgo: number }[]` (daysAgo 2, 9, 16)
  - `isDemoBlockedRequest(method: string, pathname: string): boolean`
  - `NOT_DEMO_AGENT = { isDemo: false }` — for `prisma.agent.*` where clauses
  - `NOT_DEMO_OWNED = { NOT: { agent: { isDemo: true } } }` — for models with an `agent` relation (files, leads, deals); keeps `agentId: null` rows
  - `passwordStamp(hash: string | null | undefined): string | null` — short sha256 of the stored bcrypt hash (first 16 hex chars), null when no hash

- [ ] **Step 1: Write failing tests** in `demo.test.ts`:
  - `isDemoBlockedRequest("POST", "/api/leads")` → true; `("PATCH"|"PUT"|"DELETE", "/api/listings/x")` → true
  - `("GET", "/api/leads")` → false; `("HEAD", …)`/`("OPTIONS", …)` → false
  - `("GET", "/api/upload-url")` → true; `("GET", "/api/wizard-photo/upload-url")` → true
  - `("POST", "/api/auth/signout")` → false; `("POST", "/api/auth/callback/credentials")` → false
  - `("POST", "/dashboard")` → false (non-API untouched)
  - `passwordStamp("abc")` is 16 hex chars and stable; differs for `"abd"`; `passwordStamp(null)` → null
  - `NOT_DEMO_OWNED` equals `{ NOT: { agent: { isDemo: true } } }` (null-agent leads stay included — Review Focus 5)
  - `DEMO_ANNOUNCEMENTS` titles/bodies equal the Global Constraints copy exactly
- [ ] **Step 2: Run** `cd apps/web && npx vitest run src/__tests__/lib/demo.test.ts` → FAIL (module missing)
- [ ] **Step 3: Implement** `lib/demo.ts` (method check case-insensitive; `/api/auth/` prefix always allowed; upload-link GET paths listed in a `DEMO_BLOCKED_GETS` constant). Add the schema field; migration SQL: `ALTER TABLE "Agent" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;`. Run `pnpm --filter @cnc/database exec prisma generate`.
- [ ] **Step 4: Run** the test → PASS
- [ ] **Step 5: Commit** `feat(demo): Agent.isDemo flag + demo rules module`

### Task 2: Demo sessions (24h, password-change sign-out)

**Files:**
- Modify: `apps/web/src/lib/auth.ts` (`authorize`, `callbacks.jwt`, `callbacks.session`)
- Modify: `apps/web/src/types/next-auth.d.ts` (`Session.user.isDemo?: boolean`, `JWT.isDemo?`, `JWT.demoExpiresAt?`, `JWT.pwStamp?`)
- Test: `apps/web/src/__tests__/lib/auth.test.ts` (extend)

**Interfaces:**
- Consumes: `passwordStamp`, `DEMO_SESSION_MS` from Task 1
- Produces: `session.user.isDemo: boolean` (false for everyone else); JWT fields `isDemo`, `demoExpiresAt` (ms epoch), `pwStamp`

- [ ] **Step 1: Write failing tests** (extend existing file; update the existing sign-in `select` expectation to `{ id: true, isDemo: true }`):
  - sign-in, agent `isDemo: true`, user carries `pwStamp: "s1"` → token `isDemo: true`, `pwStamp: "s1"`, `demoExpiresAt ≈ now + 24h`
  - sign-in, normal agent → token `isDemo: false`, no `demoExpiresAt`, no `pwStamp`
  - demo token with `demoExpiresAt` in the past → `jwt` throws (no DB call needed)
  - demo token, stale check (>10 min), refresh lookup returns `{ id, isDemo: true, user: { password: <hash> } }` whose stamp ≠ token stamp → throws
  - same, stamp matches → returns token, refreshed `agentIdCheckedAt`
  - demo refresh lookup uses `select: { id: true, isDemo: true, user: { select: { password: true } } }`; NON-demo refresh lookup still exactly `select: { id: true }` (no added cost)
  - normal AGENT token 29 days old with stale check → not thrown, unchanged behavior
  - `session` callback exposes `isDemo` (true for demo token, false when absent)
- [ ] **Step 2: Run** `npx vitest run src/__tests__/lib/auth.test.ts` → new tests FAIL
- [ ] **Step 3: Implement.** `authorize` also returns `pwStamp: passwordStamp(user.password)`. In `jwt`: sign-in branch selects `isDemo`, stores demo fields only for demo agents; on every call, a demo token past `demoExpiresAt` throws `new Error("DEMO_SESSION_ENDED")`; stale refresh for demo tokens uses the extended select and throws on stamp mismatch. Throwing is deliberate: next-auth 4.24 then clears the cookie and `getServerSession` returns null (verified in `next-auth/core/routes/session.js` + `next/index.js`) — Review Focus 3.
- [ ] **Step 4: Run** the auth tests → PASS
- [ ] **Step 5: Commit** `feat(demo): 24h demo sessions, ended on password change`

### Task 3: Write chokepoint in middleware

**Files:**
- Modify: `apps/web/src/middleware.ts`
- Test: `apps/web/src/__tests__/lib/middleware.test.ts` (create)
- Modify: `apps/web/src/__tests__/api/route-access-guard.test.ts` (add coverage test)

**Interfaces:**
- Consumes: `isDemoBlockedRequest`, `DEMO_MESSAGE` from Task 1; JWT `isDemo` from Task 2

- [ ] **Step 1: Write failing tests.**
  - `middleware.test.ts` (mock `next-auth/jwt` `getToken`): demo token + `POST /api/leads` → status 403, JSON `{ error: DEMO_MESSAGE }`; demo + `GET /api/leads` → passes; demo + `POST /api/auth/signout` → passes (Review Focus 1); non-demo AGENT + `POST /api/leads` → passes; existing page rules unchanged (`/admin` as AGENT → redirect `/dashboard`; `/dashboard` with no token → redirect `/login`).
  - `middleware.test.ts`: `config.matcher` includes `/api/:path*` entries gated on each of the cookies `next-auth.session-token`, `__Secure-next-auth.session-token`, `next-auth.session-token.0`, `__Secure-next-auth.session-token.0` (Review Focus 2), and still includes the three page matchers.
  - guard test `"every API write is blocked for demo sessions"`: for each `route.ts`, every exported `POST|PATCH|PUT|DELETE` → `isDemoBlockedRequest(method, "/api/" + route)` is true unless route starts with `auth/`; every route whose source contains `getPresignedPutUrl(` → `isDemoBlockedRequest("GET", …)` true.
- [ ] **Step 2: Run** both files → FAIL
- [ ] **Step 3: Implement.** In `middleware`, for `/api/` paths: `if (token?.isDemo && isDemoBlockedRequest(req.method, pathname)) return NextResponse.json({ error: DEMO_MESSAGE }, { status: 403 })`, else `next()`. Matcher: keep the 3 page entries; add one `{ source: "/api/:path*", has: [{ type: "cookie", key }] }` per cookie name above (anonymous API traffic never invokes middleware → no added cost).
- [ ] **Step 4: Run** → PASS
- [ ] **Step 5: Commit** `feat(demo): block every API write from demo sessions`

### Task 4: Demo banner + sample announcements

**Files:**
- Create: `apps/web/src/components/dashboard/DemoBanner.tsx` (server-safe, no state; styled like the amber banner in `DeadlineAlerts.tsx`)
- Modify: `apps/web/src/app/(dashboard)/layout.tsx` (render `<DemoBanner />` at top of `<main>` when `session.user.isDemo`)
- Modify: `apps/web/src/app/(dashboard)/dashboard/academy/announcements/page.tsx` (demo → `DEMO_ANNOUNCEMENTS` mapped to `{ id, title, body, sentAt: now - daysAgo }`, no DB query)
- Test: `apps/web/src/__tests__/components/DemoAnnouncements.test.ts` (create)

**Interfaces:**
- Consumes: `DEMO_BANNER`, `DEMO_ANNOUNCEMENTS` (Task 1); `session.user.isDemo` (Task 2)

- [ ] **Step 1: Write failing test** (mock `next-auth` `getServerSession`, `@/lib/prisma`; render the page with `renderToStaticMarkup`): demo session → markup contains all 3 sample titles and `prisma.announcement.findMany` not called; ADMIN/AGENT session → `findMany` called with the existing args and no sample titles shown. `renderToStaticMarkup(<DemoBanner />)` contains `DEMO_BANNER`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** as listed; reuse the page's existing card markup for samples.
- [ ] **Step 4: Run** → PASS
- [ ] **Step 5: Commit** `feat(demo): demo banner and sample announcements`

### Task 5: Hide the demo everywhere else

**Files (each query gets `NOT_DEMO_AGENT` or `NOT_DEMO_OWNED` merged into its `where`):**
- Public: `app/(agents)/agents/[slug]/page.tsx` (demo agent → `notFound()`), `app/api/agents/[slug]/contact/route.ts` (demo → 404), `app/sitemaps/[name]/route.ts`
- Admin: `app/(dashboard)/admin/page.tsx`, `admin/agents/page.tsx`, `admin/leads/page.tsx`, `app/api/admin/agents-list/route.ts`, `app/api/admin/audit-queue/route.ts`, `app/api/admin/files/route.ts`, `app/api/admin/reports/route.ts` (+ `lib/reports.ts` if it queries), `app/api/leads/route.ts` (admin branch only), `app/api/announcements/[id]/send/route.ts` (recipients: `role: "AGENT"` users whose agent is not demo)
- Crons/automation: `app/api/cron/deadline-reminders/route.ts`, `app/api/cron/listing-expiration-warnings/route.ts`, `app/api/cron/action-plans/route.ts`, `lib/auto-status.ts`
- Test: `apps/web/src/__tests__/api/demo-hidden.test.ts` (create) + assertions in existing tests where a mocked query exists (`agents-contact.test.ts`, `announcements-send.test.ts`, `admin-audit-queue.test.ts`, `admin-files-list.test.ts`, `reports.test.ts`)

**Interfaces:**
- Consumes: `NOT_DEMO_AGENT`, `NOT_DEMO_OWNED` (Task 1)

- [ ] **Step 1: Write failing tests.** `demo-hidden.test.ts`: a static guard that every file in the list above imports from `@/lib/demo`; slug page/contact route return 404 for an agent with `isDemo: true` (Review Focus 4). In each existing test, assert the relevant mocked `findMany`/`count`/`groupBy` was called with a `where` containing the demo filter; for leads, a mocked null-agent lead is still returned (Review Focus 5).
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** the filters. Do not touch agent-scoped (`/dashboard`) queries — the demo must see its own data.
- [ ] **Step 4: Run** the new + touched tests → PASS
- [ ] **Step 5: Commit** `feat(demo): keep the demo out of public, admin, and cron queries`

### Task 6: Idempotent demo seed script

**Files:**
- Create: `apps/web/scripts/seed-demo.mjs`

**Interfaces:**
- Consumes: `Agent.isDemo` (Task 1)
- Run: `cd apps/web && node --env-file=.env.local scripts/seed-demo.mjs [--password <pw>]` — generates a 16-char password when none given and prints it once; re-running keeps the password unless `--password` is passed.

- [ ] **Step 1: Implement.** Upsert User (`demo@cncrealtygroup.com`, role AGENT, name `CnC Demo Agent`, bcrypt hash cost 12) and Agent (`slug: "cnc-demo-agent"`, `displayName: "CnC Demo Agent"`, `isDemo: true`). Delete everything owned by the demo agent, then create: 12 leads across every `LeadStatus` with 1–3 activities and a task each; 3 listing files (statuses INCOMPLETE / ACTIVE / PENDING-equivalent from `ListingStatus`) with checklist items; 3 transaction files (one under contract with deadlines 5–20 days ahead, one closed, one incomplete) with parties and checklist items; 2 campaigns (one DRAFT, one SENT) with NO contacts/deliveries; deals across `DealStage`. All dates relative to now. Fictional names; lead/party emails `@example.com`. No `LeadPlanEnrollment`, `CampaignDelivery`, or documents.
- [ ] **Step 2: Verify** by reading counts back in the script's final log line (no run against the DB until Task 7).
- [ ] **Step 3: Commit** `feat(demo): idempotent demo account + sample data script`

### Task 7: Verify, release, create the account

- [ ] **Step 1:** `cd apps/web && npx vitest run` → all pass; `npx next build` → exit 0; `npx tsc --noEmit -p .` → exit 0.
- [ ] **Step 2:** Ask Ryan to approve the push (branch `fix/agent-onboarding-hole` → `main`), naming: the security fix, the demo account, one additive migration.
- [ ] **Step 3 (after OK):** apply the migration: `pnpm --filter @cnc/database exec prisma migrate deploy` (DATABASE_URL from `apps/web/.env.local`, never printed); merge to `main`, push, watch the Vercel deployment to READY.
- [ ] **Step 4:** Live checks: unauthenticated `POST /api/agent-onboarding` → 404.
- [ ] **Step 5:** Run `seed-demo.mjs`; give Ryan the password.
- [ ] **Step 6:** Live demo checks: sign in as demo; `/dashboard` shows the banner and sample data; a save returns the demo message; `/agents/cnc-demo-agent` → 404; sitemap has no demo slug; demo absent from Ryan's admin agent list.
- [ ] **Step 7:** Update memory + end-of-session CLAUDE.md notes.
