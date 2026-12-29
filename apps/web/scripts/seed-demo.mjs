// Creates or refreshes the shared read-only demo login and its sample data.
//
//   cd apps/web && node --env-file=.env.local scripts/seed-demo.mjs [--password <pw>]
//
// Safe to re-run: it wipes and recreates ONLY rows owned by the demo agent
// (Agent.isDemo = true), with every date relative to today. The password is
// kept on re-runs; a new one is set only on the first run (generated and
// printed once) or when --password is passed. Ryan changes it later himself
// with Forgot password, which ends every open demo session within 10 minutes.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

const { PrismaClient } = createRequire(new URL("../../../packages/database/package.json", import.meta.url))(
  "@prisma/client",
);

const DEMO_EMAIL = "demo@cncrealtygroup.com";
const DEMO_NAME = "CnC Demo Agent";
const DEMO_SLUG = "cnc-demo-agent";

const DAY = 24 * 60 * 60 * 1000;
const daysFrom = (n) => new Date(Date.now() + n * DAY);

function argPassword() {
  const i = process.argv.indexOf("--password");
  if (i === -1) return null;
  const pw = process.argv[i + 1];
  if (!pw || pw.startsWith("--") || pw.length < 8) {
    console.error("--password needs a value of at least 8 characters.");
    process.exit(1);
  }
  return pw;
}

// No look-alike characters (0/O, 1/l/I), so it reads cleanly over text or phone.
function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(randomBytes(16), (b) => chars[b % chars.length]).join("");
}

const LEADS = [
  ["Olivia", "Martinez", "NEW", "WEBSITE"],
  ["Ethan", "Nguyen", "CONTACTED", "REFERRAL"],
  ["Sophia", "Patel", "QUALIFIED", "OPEN_HOUSE"],
  ["Mason", "Kim", "HOT_PROSPECT", "WEBSITE"],
  ["Ava", "Thompson", "NURTURE", "SOCIAL"],
  ["Lucas", "Garcia", "SHOWING", "HOME_VALUATION"],
  ["Mia", "Robinson", "OFFER", "REFERRAL"],
  ["Noah", "Chen", "UNDER_CONTRACT", "WEBSITE"],
  ["Isabella", "Lopez", "CLOSED", "REFERRAL"],
  ["James", "Walker", "LOST", "COLD_CALL"],
  ["Emma", "Hernandez", "SPHERE", "OTHER"],
  ["Benjamin", "Park", "NEW", "OPEN_HOUSE"],
];

const ACTIVITY_NOTES = [
  ["CALL", "Intro call. Looking in Irvine / Tustin, 3 bed minimum, wants to move by summer."],
  ["EMAIL", "Sent a list of 6 matching homes and the pre-approval checklist."],
  ["SHOWING", "Toured 3 homes Saturday. Liked the layout of the second one, worried about the HOA."],
  ["NOTE", "Prefers texts after 5pm. Spouse works from home, needs an office."],
];

const LISTING_CHECKLIST = [
  "Residential Listing Agreement (RLA)",
  "Seller Property Questionnaire (SPQ)",
  "Transfer Disclosure Statement (TDS)",
  "Natural Hazard Disclosure (NHD)",
];

const TRANSACTION_CHECKLIST = [
  "Residential Purchase Agreement (RPA)",
  "Disclosure Regarding Real Estate Agency Relationship (AD)",
  "Buyer's Inspection Advisory (BIA)",
  "Verification of Property Condition (VP)",
];

const DEAL_STAGES = [
  ["PRE_APPROVAL", "BUYERS"],
  ["TOURING", "BUYERS"],
  ["OFFER_SUBMITTED", "BUYERS"],
  ["OFFER_ACCEPTED", "BUYERS"],
  ["FALLEN_OUT", "BUYERS"],
  ["LISTING_APPOINTMENT", "SELLERS"],
  ["ACTIVE_LISTING", "SELLERS"],
  ["SEARCHING", "LEASE_TENANT"],
  ["APPLICATION_SUBMITTED", "LEASE_TENANT"],
  ["LEASE_SIGNED", "LEASE_TENANT"],
  ["APPLICATION_RECEIVED", "LEASE_LANDLORD"],
];

const checklist = (fileType, names, owner) =>
  names.map((name, order) => ({ fileType, name, order, isRequired: true, ...owner }));

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set — run with --env-file=.env.local from apps/web.");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findUnique({
      where: { email: DEMO_EMAIL },
      select: { id: true, role: true, password: true, agent: { select: { id: true, isDemo: true } } },
    });
    // Never take over a real account by accident.
    if (existing && (existing.role === "ADMIN" || (existing.agent && !existing.agent.isDemo))) {
      throw new Error(`${DEMO_EMAIL} belongs to a real account — refusing to touch it.`);
    }
    const slugTaken = await prisma.agent.findUnique({ where: { slug: DEMO_SLUG }, select: { isDemo: true } });
    if (slugTaken && !slugTaken.isDemo) throw new Error(`Slug ${DEMO_SLUG} belongs to a real agent.`);

    let newPassword = argPassword();
    if (!newPassword && !existing?.password) newPassword = generatePassword();
    const passwordData = newPassword ? { password: await bcrypt.hash(newPassword, 12) } : {};

    const user = await prisma.user.upsert({
      where: { email: DEMO_EMAIL },
      update: { name: DEMO_NAME, role: "AGENT", ...passwordData },
      create: { email: DEMO_EMAIL, name: DEMO_NAME, role: "AGENT", ...passwordData },
    });
    const agentProfile = {
      slug: DEMO_SLUG,
      displayName: DEMO_NAME,
      isDemo: true,
      title: "Real Estate Agent",
      location: "Orange County, CA",
      bio: "Sample agent for the CnC back-office demo.",
    };
    const agent = await prisma.agent.upsert({
      where: { userId: user.id },
      update: agentProfile,
      create: { userId: user.id, ...agentProfile },
    });
    if (!agent.isDemo) throw new Error("Demo agent is not flagged isDemo — stopping before any delete.");
    const agentId = agent.id;

    await prisma.$transaction(
      async (tx) => {
        // 1) Clear everything the demo agent owns (children cascade).
        await tx.deal.deleteMany({ where: { agentId } });
        await tx.transactionFile.deleteMany({ where: { agentId } });
        await tx.listingFile.deleteMany({ where: { agentId } });
        await tx.leadPlanEnrollment.deleteMany({ where: { agentId } });
        await tx.leadTask.deleteMany({ where: { assigneeId: agentId } });
        await tx.lead.deleteMany({ where: { agentId } });
        await tx.campaign.deleteMany({ where: { agentId } });

        // 2) Leads, each with 1–3 activities and a follow-up task.
        const leads = [];
        for (const [i, [firstName, lastName, status, source]] of LEADS.entries()) {
          const createdAt = daysFrom(-(3 + i * 4));
          const lead = await tx.lead.create({
            data: {
              agentId,
              firstName,
              lastName,
              email: `${firstName}.${lastName}`.toLowerCase() + "@example.com",
              phone: `(714) 555-01${String(10 + i).padStart(2, "0")}`,
              status,
              source,
              score: 20 + ((i * 17) % 80),
              priceMin: 650000 + i * 50000,
              priceMax: 900000 + i * 75000,
              timeframeToMove: ["0-3 months", "3-6 months", "6-12 months"][i % 3],
              lastContactedAt: status === "NEW" ? null : daysFrom(-(1 + (i % 5))),
              createdAt,
            },
          });
          leads.push(lead);
          const count = 1 + (i % 3);
          for (let a = 0; a < count; a++) {
            const [type, content] = ACTIVITY_NOTES[(i + a) % ACTIVITY_NOTES.length];
            await tx.activity.create({
              data: { leadId: lead.id, type, content, createdAt: new Date(createdAt.getTime() + (a + 1) * DAY) },
            });
          }
          await tx.leadTask.create({
            data: {
              leadId: lead.id,
              assigneeId: agentId,
              title: i % 2 ? `Send ${firstName} new listings` : `Follow-up call with ${firstName}`,
              dueDate: daysFrom((i % 7) - 2),
              done: status === "CLOSED" || status === "LOST",
              completedAt: status === "CLOSED" || status === "LOST" ? daysFrom(-1) : null,
            },
          });
        }

        // 3) Listing files.
        const listings = [
          { propertyAddress: "1420 Sample Ridge Dr", city: "Irvine", zip: "92618", listPrice: 1295000, status: "INCOMPLETE" },
          { propertyAddress: "88 Example Harbor Way", city: "Newport Beach", zip: "92660", listPrice: 2450000, status: "ACTIVE", listDate: daysFrom(-12), expirationDate: daysFrom(168) },
          { propertyAddress: "305 Demo Grove Ln", city: "Tustin", zip: "92780", listPrice: 985000, status: "ACTIVE_UNDER_CONTRACT", listDate: daysFrom(-40), expirationDate: daysFrom(140) },
        ];
        for (const l of listings) {
          const file = await tx.listingFile.create({
            data: { agentId, listingType: "RESIDENTIAL_SALE", propertyType: "Single Family", yearBuilt: 1998, commissionPercent: 2.5, ...l },
          });
          await tx.fileChecklistItem.createMany({ data: checklist("LISTING", LISTING_CHECKLIST, { listingFileId: file.id }) });
        }

        // 4) Transaction files: one under contract (deadlines 5–20 days out), one closed, one incomplete.
        const transactions = [
          {
            propertyAddress: "742 Sample Oak St", city: "Orange", zip: "92866", status: "PENDING",
            salePrice: 1120000, listPrice: 1150000, escrowNumber: "DEMO-2041",
            offerDate: daysFrom(-12), acceptanceDate: daysFrom(-10),
            inspectionDeadline: daysFrom(5), appraisalDeadline: daysFrom(10),
            loanApprovalDeadline: daysFrom(15), closeOfEscrow: daysFrom(20),
            saleCommissionPct: 2.5, buyer: "Noah Chen", seller: "Grace Whitfield",
          },
          {
            propertyAddress: "19 Example Canyon Rd", city: "Anaheim", zip: "92807", status: "CLOSED",
            salePrice: 875000, listPrice: 869000, escrowNumber: "DEMO-1988",
            offerDate: daysFrom(-75), acceptanceDate: daysFrom(-72), closeOfEscrow: daysFrom(-30),
            saleCommissionPct: 2.5, buyer: "Isabella Lopez", seller: "Daniel Foster",
          },
          {
            propertyAddress: "6 Demo Vista Ct", city: "Costa Mesa", zip: "92626", status: "INCOMPLETE",
            listPrice: 1340000, buyer: "Mia Robinson", seller: "Henry Caldwell",
          },
        ];
        const txFiles = [];
        for (const { buyer, seller, ...t } of transactions) {
          const file = await tx.transactionFile.create({
            data: { agentId, transactionSide: "PURCHASE", propertyType: "Single Family", yearBuilt: 2004, ...t },
          });
          txFiles.push(file);
          const email = (name) => name.toLowerCase().replace(" ", ".") + "@example.com";
          await tx.fileParty.createMany({
            data: [
              { role: "BUYER", name: buyer, email: email(buyer) },
              { role: "SELLER", name: seller, email: email(seller) },
              { role: "LISTING_AGENT", name: "Taylor Brooks", email: "taylor.brooks@example.com", company: "Sample Realty" },
              { role: "TITLE_ESCROW", name: "Example Escrow Co.", email: "escrow@example.com" },
            ].map((p) => ({ fileType: "TRANSACTION", transactionFileId: file.id, ...p })),
          });
          await tx.fileChecklistItem.createMany({ data: checklist("TRANSACTION", TRANSACTION_CHECKLIST, { transactionFileId: file.id }) });
        }

        // 5) Deals across every stage; the accepted offer links to the open escrow.
        for (const [i, [stage, pipeline]] of DEAL_STAGES.entries()) {
          await tx.deal.create({
            data: {
              agentId,
              leadId: leads[i % leads.length].id,
              pipeline,
              stage,
              price: 700000 + i * 60000,
              expectedCloseDate: daysFrom(10 + i * 6),
              stageUpdatedAt: daysFrom(-(i % 9)),
              ...(stage === "OFFER_ACCEPTED"
                ? { transactionFileId: txFiles[0].id, propertyAddress: txFiles[0].propertyAddress }
                : {}),
            },
          });
        }

        // 6) Campaigns — no contacts or deliveries, so nothing is ever emailed.
        await tx.campaign.createMany({
          data: [
            { agentId, name: "Spring market update", type: "EMAIL", status: "DRAFT", subject: "What's happening in your neighborhood" },
            { agentId, name: "Just sold in Anaheim", type: "EMAIL", status: "COMPLETED", subject: "Another home sold!", sentAt: daysFrom(-7) },
          ],
        });
      },
      { timeout: 120_000, maxWait: 20_000 },
    );

    const [leads, activities, tasks, listings, transactions, deals, campaigns] = await Promise.all([
      prisma.lead.count({ where: { agentId } }),
      prisma.activity.count({ where: { lead: { agentId } } }),
      prisma.leadTask.count({ where: { lead: { agentId } } }),
      prisma.listingFile.count({ where: { agentId } }),
      prisma.transactionFile.count({ where: { agentId } }),
      prisma.deal.count({ where: { agentId } }),
      prisma.campaign.count({ where: { agentId } }),
    ]);
    console.log(
      `Demo ready: ${DEMO_EMAIL} — leads ${leads}, activities ${activities}, tasks ${tasks}, ` +
        `listings ${listings}, transactions ${transactions}, deals ${deals}, campaigns ${campaigns}.`,
    );
    if (newPassword) console.log(`Password (shown once): ${newPassword}`);
    else console.log("Password unchanged.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
