# Demo Account (read-only back-office tour) — Design

Date: 2026-12-29. Status: design approved by Ryan in conversation; awaiting doc approval.
Branch: builds on `fix/agent-onboarding-hole` (commit `4943d24a`); ships in the same deploy as that fix, before any team-lead work.

## Intent

Agents Ryan is recruiting want to look around the CnC back office before they sign up. The first one (Richard Brillantes, 2026-12-28) asked for a login. Today the only back-office account is Ryan's own ADMIN account, which he will not share.

Ryan wants one permanent demo login that he hands out personally (after a call, by text/email). It is **not** public: he does not want competitors studying what CnC built. It must be impossible for a visitor to change anything, send anything, or lock other visitors out.

## Goals

- One shared demo login: email `demo@cncrealtygroup.com`, a password Ryan gives out.
- The visitor sees the **agent** back office (the `/dashboard` section) exactly as a real agent would, filled with realistic sample data.
- Nothing a visitor does is saved or sent. Every save/send/upload/delete is refused with a friendly "This is a demo — changes aren't saved" message.
- Ryan can change the password any time, himself; everyone signed into the demo is removed within 10 minutes.
- Each demo login lasts at most 24 hours.

## Non-goals

- No public "Try the demo" button (Ryan chose personal hand-out for competitor reasons).
- No per-recruit links, no tracking of who logged in (Ryan chose the shared password for simplicity).
- No admin-section preview (team-lead view comes later, separate project).
- No interactive sandbox that accepts writes and resets nightly.

## Anti-goals (failure even if it "works")

- Any real email leaves the system because of a demo visitor (campaigns, file-review submissions, lead emails, deadline/expiration/action-plan crons).
- The demo appears anywhere public: an `/agents/[slug]` profile, the sitemap, Google.
- The demo pollutes Ryan's admin views: agent list, leads, files, review/audit queues, commission review, reports, lead-assignment dropdowns, announcement recipients.
- Real accounts (Ryan's, future agents') change behavior in any way: session length, password-change behavior, permissions.
- A visitor can upload files to R2 storage.
- A visitor can change the demo password or profile from inside.

## Constraints and facts (verified 2026-12-28/29)

- Dev and prod share one Neon database. Creating the demo account or sample data "locally" creates it on the live site. Any migration runs against live data.
- Roles today: `UserRole` enum = BUYER / AGENT / ADMIN. Access checks: `requireAuth(minRole)` and `checkOwnership()` in `apps/web/src/lib/api-auth.ts`, plus many routes using `getServerSession` directly with their own checks.
- 69 API routes outside cron/webhooks/admin/idx accept POST/PATCH/PUT/DELETE. No server actions exist (`"use server"` count 0). Two **GET** routes hand out upload links: `upload-url` and `wizard-photo/upload-url`.
- Agent-callable routes that send email: `campaigns/[id]/send`, `listings/[id]/submit-review`, `transactions/[id]/submit-review`, `transactions/[id]` (PATCH), `leads/[id]`, `home-value/reveal`, `auth/forgot-password`, `announcements/[id]/send` (admin).
- Crons that email agents: `action-plans`, `campaign-deliveries`, `deadline-reminders`, `listing-expiration-warnings`.
- Sessions: NextAuth JWT, default 30-day max age. `jwt` callback already re-queries the DB every 10 min (`AGENT_ID_REFRESH_INTERVAL_MS`) to refresh `agentId`. A password change does not currently invalidate existing sessions.
- `middleware.ts` currently matches only `/dashboard`, `/admin`, `/account` (not `/api`).
- Forgot-password emails a reset link to the account's email. `demo@` will be a Hostinger alias landing in Ryan's inbox, so reset links reach only Ryan.
- New access test `src/__tests__/api/route-access-guard.test.ts` must keep passing.
- Push to `main` = live deploy; ask Ryan before every push; run the full suite first.
- Dashboard speed is a hard priority (memory: Dashboard Perf Priority): no added query cost on dashboard loads for real users.

## Approaches considered

1. **Shared normal AGENT login** — rejected: visitors could edit/delete everything, send real email, change the password, appear publicly.
2. **New `DEMO` value in the `UserRole` enum** — rejected as the mechanism: every `role === "AGENT"` / `requireAuth("AGENT")` / dashboard role check would have to learn about DEMO to let it *read*; large change surface, easy to miss one (the same failure mode as the agent-onboarding hole).
3. **AGENT account + `isDemo` flag, writes blocked at one chokepoint (chosen).** The demo is a normal AGENT for reading, so every page and GET works unchanged. A flag marks it; one central check refuses all writes for flagged sessions; a guard test proves the chokepoint covers everything. Hiding is done by filtering the flag out of admin/public/cron queries.
   - Access hand-out: Ryan picked **one shared password** over per-recruit expiring links (simplicity).

## The design

### Account
- One `User` (`demo@cncrealtygroup.com`, role AGENT) with an `Agent` row, plus a new boolean marking it as the demo (e.g. `User.isDemo` or `Agent.isDemo` — builder's call; needs an additive migration with default `false`, safe for live data).
- Created by a one-off, idempotent script (re-runnable), not by the application-approval flow (which countersigns an ICA and sends welcome emails).
- Display name "CnC Demo Agent" (builder may adjust).

### Read-only enforcement (the core)
- **One chokepoint refuses every write for demo sessions**: any POST/PATCH/PUT/DELETE under `/api`, plus the two upload-link GETs, returns 403 with `{ error: "This is a demo — changes aren't saved." }`.
- **Must allow** NextAuth's own endpoints (`/api/auth/*` — sign-out, session, CSRF) so a visitor can log out.
- Preferred location: `middleware.ts` (extend matcher to `/api`), reading the demo flag from the JWT. Cost control: limit the matcher so anonymous traffic does not invoke middleware (e.g. only when a session cookie is present) — builder to confirm Vercel matcher support and that it adds no real cost.
- Guard test: extend the access-guard test (or add one) proving the chokepoint covers every non-GET API route and the upload-link GETs, and that `/api/auth/*` is allowed.
- UI: when a save fails with the demo message, the visitor sees that message rather than a generic error. Builder decides how (a shared fetch-error handler or a dashboard-wide banner such as "You're viewing a demo — changes aren't saved"). A permanent small demo banner in the dashboard is acceptable and recommended.
- Settings: password/profile/headshot changes are blocked by the same chokepoint; the UI should not invite them (builder's call how).

### Sessions (demo only)
- Demo JWT expires 24 hours after sign-in.
- Changing the demo password invalidates existing demo sessions within 10 minutes: during the existing 10-minute refresh in the `jwt` callback, demo tokens also check whether the password changed since sign-in (mechanism is the builder's call; must not add a DB query for real users — ride on the existing lookup).
- Real accounts: unchanged (30-day sessions, no password-change sign-out). Tests must prove both sides.

### Changing the password
- Ryan uses the existing "Forgot password" flow with `demo@cncrealtygroup.com`; the link lands in his inbox. No new UI.

### Sample data
- Owned by the demo agent: enough to make every agent screen look real — roughly a dozen leads across pipeline stages with notes/activities and tasks; a few listing files and transaction files in different statuses with checklist items and (optionally) placeholder documents; one or two campaigns (draft/sent, no real recipients); deals in the pipeline.
- All names, emails, phones fictional; emails use a non-deliverable or Ryan-owned domain so nothing can ever be sent to a real person (builder's call; must not be real third-party addresses).
- Created by the same idempotent script; re-running restores it.
- Dates: avoid a stale-looking demo over time (builder's call, e.g. dates relative to "now" when the script runs, re-run occasionally). Must never trigger crons because crons exclude the demo (below).

### Academy content (decided by Ryan 2026-12-29)
- **Videos** (`/dashboard/academy/videos`, 7 real zipForm/Lone Wolf/Authentisign how-tos) and **Documents** (`/dashboard/academy/guides`: ICA, two transfer forms, W-9): the demo sees the **real** ones. Nothing CnC-proprietary; the ICA is already public at `/join/ica`.
- **Announcements** (`/dashboard/academy/announcements`): the demo must **never** see real announcements (0 exist today; future ones are internal messages to real agents). Instead it sees these 3 fixed sample announcements, worded so they promise no dates or events:
  1. "Welcome to CnC! Your Documents tab has everything you need to get started: your ICA, transfer forms, and W-9."
  2. "Reminder: Upload signed disclosures to your file checklist within 3 days of acceptance."
  3. "New video added to the Academy: Completing Seller Disclosures with Authentisign."
- Builder's call how (e.g. demo sessions get the 3 samples from code instead of the DB query). Real agents see only real announcements; the samples must never reach real agents or be emailed.

### Hiding the demo
Exclude the demo agent/user from:
- Public: `/agents/[slug]` (404), sitemap (`app/sitemaps/[name]/route.ts`).
- Admin: agents list, leads page and lead-assignment dropdowns, `admin/agents-list`, all files / audit queue / commission review / document review queues, reports, overview stat cards, announcement recipients (`announcements/[id]/send` uses `role: "AGENT"`).
- Crons: the four agent-emailing crons above, plus anything else that iterates agents or files.
- Builder must sweep every `prisma.agent.findMany`, `prisma.user.findMany`, and cross-agent file/lead query used by admin, public, or cron code; a test or checklist should make the sweep verifiable.

### Out of scope here, noted for later
- The stale-role issue: the JWT `role` is set at sign-in and never refreshed (a promoted/demoted user keeps the old role until sign-in). Not changed by this project.

## Ryan's to-dos
- Create the alias `demo@cncrealtygroup.com` in Hostinger (same way as `info@`), pointing to his mailbox. Needed before the demo account is created (the DB is live) and before the first password set/reset.
- Choose the first demo password (or let Claude generate one and tell him).

## Left to the builder
- Flag location/name, migration details, middleware matcher specifics, session-invalidation mechanism, UI treatment of the demo message/banner, exact sample data, sample data dates strategy, display name.

## Verification
- Full test suite + production build + typecheck before asking to push.
- New tests: chokepoint coverage; demo write → 403 with message; `/api/auth/*` allowed for demo; demo session expires at 24h; demo session invalidated after password change; real AGENT/ADMIN sessions unaffected; demo excluded from each hidden surface that can be unit-tested.
- After deploy (with Ryan's OK): log in as demo, click through every sidebar section, try a save (see the demo message), confirm `/agents/<demo-slug>` is 404 and the demo is absent from Ryan's admin lists.
