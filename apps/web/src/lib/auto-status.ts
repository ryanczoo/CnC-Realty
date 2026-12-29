import * as Sentry from "@sentry/nextjs";
import { prisma } from "@/lib/prisma";
import { isLeaseSide } from "@/types/transaction";
import { NOT_DEMO_OWNED } from "@/lib/demo";

// Date-driven statuses (SkySlope-style), run once each morning by the
// listing-expiration-warnings cron. Incomplete listings are never touched: the
// agent decides when a new listing is ready. Each change is logged as automatic,
// attributed to the file's agent (every activity needs a user).

// Today's Pacific calendar date as UTC midnight — the way date-only fields
// (listDate, expirationDate, closeOfEscrow) are stored.
export function pacificToday(now: Date): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${ymd}T00:00:00.000Z`);
}

type DateInput = Date | string | null | undefined;
const asTime = (d: DateInput) => (d ? new Date(d).getTime() : null);

// The one date-driven status rule, used by the morning job and by every detail
// save. Returns the status a file should move to because of its dates, or null.
// Listings: Coming Soon -> Active on the list date; Active/Coming Soon -> Expired
// after the expiration date; Expired -> Active when the expiration moves out.
// Transactions key on close of escrow (sales) or lease start date (leases):
// Pending -> Expired once it passes, Expired -> Pending when it moves out.
// Incomplete files are never touched — the agent decides when they're ready.
export function dateDrivenStatus(
  f: {
    kind: "listing" | "transaction";
    status: string;
    transactionSide?: string | null;
    listDate?: DateInput;
    expirationDate?: DateInput;
    closeOfEscrow?: DateInput;
    leaseStartDate?: DateInput;
  },
  today: Date,
): string | null {
  const now = today.getTime();
  if (f.kind === "listing") {
    const exp = asTime(f.expirationDate);
    const list = asTime(f.listDate);
    if ((f.status === "ACTIVE" || f.status === "COMING_SOON") && exp !== null && exp < now) return "EXPIRED";
    if (f.status === "COMING_SOON" && list !== null && list <= now) return "ACTIVE";
    if (f.status === "EXPIRED" && exp !== null && exp >= now) return "ACTIVE";
    return null;
  }
  const key = asTime(isLeaseSide(f.transactionSide) ? f.leaseStartDate : f.closeOfEscrow);
  if (key === null) return null;
  if (f.status === "PENDING" && key < now) return "EXPIRED";
  if (f.status === "EXPIRED" && key >= now) return "PENDING";
  return null;
}

type Candidate = {
  id: string;
  status: string;
  agent?: { userId: string } | null;
  transactionSide?: string | null;
  listDate?: DateInput;
  expirationDate?: DateInput;
  closeOfEscrow?: DateInput;
  leaseStartDate?: DateInput;
};

// Writes one automatic status change and its activity row together. The morning
// job credits the file's agent; a detail save credits whoever saved.
async function writeAutoStatus(
  kind: "listing" | "transaction",
  id: string,
  from: string,
  to: string,
  actor: { userId: string; role: "ADMIN" | "AGENT" },
): Promise<void> {
  const update = kind === "listing"
    ? prisma.listingFile.update({ where: { id }, data: { status: to as never } })
    : prisma.transactionFile.update({ where: { id }, data: { status: to as never } });
  await prisma.$transaction([
    update,
    prisma.fileActivity.create({
      data: {
        fileType: kind === "listing" ? "LISTING" : "TRANSACTION",
        listingFileId: kind === "listing" ? id : null,
        transactionFileId: kind === "transaction" ? id : null,
        actorId: actor.userId,
        actorRole: actor.role,
        type: "STATUS_CHANGED",
        payload: { from, to, automatic: true },
      },
    }),
  ]);
}

async function applyAll(kind: "listing" | "transaction", files: Candidate[], to: string): Promise<number> {
  let changed = 0;
  for (const f of files) {
    if (!f.agent) continue;
    try {
      await writeAutoStatus(kind, f.id, f.status, to, { userId: f.agent.userId, role: "AGENT" });
      changed++;
    } catch (err) {
      Sentry.captureException(err, { extra: { kind, fileId: f.id, to } });
    }
  }
  return changed;
}

// After a detail save: if the saved dates call for a new status (an extended
// Expired listing -> Active, an Expired transaction whose key date moved out ->
// Pending, …), apply it now instead of waiting for the morning job.
export async function followDates(
  kind: "listing" | "transaction",
  id: string,
  actor: { userId: string; role: "ADMIN" | "AGENT" },
): Promise<void> {
  const file: Candidate | null = kind === "listing"
    ? await prisma.listingFile.findUnique({ where: { id }, select: { id: true, status: true, listDate: true, expirationDate: true } })
    : await prisma.transactionFile.findUnique({ where: { id }, select: { id: true, status: true, transactionSide: true, closeOfEscrow: true, leaseStartDate: true } });
  if (!file) return;
  const to = dateDrivenStatus({ ...file, kind }, pacificToday(new Date()));
  if (to) await writeAutoStatus(kind, id, file.status, to, actor);
}

export async function runAutoStatus(now: Date) {
  const today = pacificToday(now);

  // Candidates by status only (indexed); dateDrivenStatus — the same rule every
  // detail save uses — decides each one.
  const [listings, transactions] = await Promise.all([
    prisma.listingFile.findMany({
      where: { status: { in: ["COMING_SOON", "ACTIVE", "EXPIRED"] }, ...NOT_DEMO_OWNED },
      select: { id: true, status: true, listDate: true, expirationDate: true, agent: { select: { userId: true } } },
    }),
    prisma.transactionFile.findMany({
      where: { status: { in: ["PENDING", "EXPIRED"] }, ...NOT_DEMO_OWNED },
      select: { id: true, status: true, transactionSide: true, closeOfEscrow: true, leaseStartDate: true, agent: { select: { userId: true } } },
    }),
  ]);

  const byTarget = (files: Candidate[], kind: "listing" | "transaction", to: string) =>
    files.filter((f) => dateDrivenStatus({ ...f, kind }, today) === to);

  const l: Candidate[] = listings;
  const t: Candidate[] = transactions;
  return {
    listingsExpired: await applyAll("listing", byTarget(l, "listing", "EXPIRED"), "EXPIRED"),
    listingsActivated: await applyAll("listing", byTarget(l, "listing", "ACTIVE"), "ACTIVE"),
    transactionsExpired: await applyAll("transaction", byTarget(t, "transaction", "EXPIRED"), "EXPIRED"),
    transactionsReopened: await applyAll("transaction", byTarget(t, "transaction", "PENDING"), "PENDING"),
  };
}
