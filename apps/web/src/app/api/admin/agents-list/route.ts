import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/api-auth";
import { NOT_DEMO_AGENT } from "@/lib/demo";

export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireAuth("ADMIN");
  if (error) return error;

  const agents = await prisma.agent.findMany({
    where: NOT_DEMO_AGENT,
    orderBy: { displayName: "asc" },
    select: {
      id: true,
      displayName: true,
      user: { select: { email: true } },
    },
  });

  return NextResponse.json(agents);
}
