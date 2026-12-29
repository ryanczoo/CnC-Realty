import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { NOT_DEMO_OWNED } from "@/lib/demo";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const [listings, transactions] = await Promise.all([
    prisma.listingFile.findMany({
      where: { ...NOT_DEMO_OWNED, awaitingReview: true },
      include: {
        agent: { include: { user: { select: { name: true, email: true } } } },
        documents: { where: { reviewStatus: "PENDING_REVIEW" } },
      },
      orderBy: { updatedAt: "asc" },
    }),
    prisma.transactionFile.findMany({
      // Submitted-for-review files plus agents' cancellation requests.
      where: { ...NOT_DEMO_OWNED, OR: [{ awaitingReview: true }, { status: "CANCELED_PENDING" }] },
      include: {
        agent: { include: { user: { select: { name: true, email: true } } } },
        documents: { where: { reviewStatus: "PENDING_REVIEW" } },
      },
      orderBy: { updatedAt: "asc" },
    }),
  ]);

  return NextResponse.json({ listings, transactions });
}
