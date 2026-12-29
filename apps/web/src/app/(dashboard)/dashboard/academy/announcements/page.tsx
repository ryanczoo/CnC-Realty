import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDate } from "@/lib/utils";
import { AnnouncementComposer } from "./AnnouncementComposer";
import { PHONE_HEADER_STACK } from "@/lib/dashboard-phone";
import { DEMO_ANNOUNCEMENTS } from "@/lib/demo";

export const metadata = { title: { absolute: "Announcements | CnC Realty" } };

export default async function AnnouncementsPage() {
  const session = await getServerSession(authOptions);
  const isAdmin = (session?.user as any)?.role === "ADMIN";
  const isDemo = (session?.user as any)?.isDemo === true;

  let announcements: { id: string; title: string; body: string; sentAt: Date | null }[] = [];

  if (isDemo) {
    // The demo login never sees real announcements, only fixed samples.
    const DAY = 24 * 60 * 60 * 1000;
    announcements = DEMO_ANNOUNCEMENTS.map(({ id, title, body, daysAgo }) => ({
      id, title, body, sentAt: new Date(Date.now() - daysAgo * DAY),
    }));
  } else {
    try {
      announcements = await prisma.announcement.findMany({
        where: { sentAt: { not: null } },
        orderBy: { sentAt: "desc" },
        take: 100,
      });
    } catch {
      // DB unreachable — show empty state
    }
  }

  return (
    <div>
      <div className={`mb-6 flex items-center justify-between ${PHONE_HEADER_STACK} max-lg:gap-3`}>
        <h1 className="font-sans text-2xl font-medium text-[#1B1B1B]">Announcements</h1>
        {isAdmin && <AnnouncementComposer />}
      </div>

      {announcements.length === 0 ? (
        <p className="font-sans text-sm text-[#1B1B1B]/50">No announcements yet.</p>
      ) : (
        <div className="max-w-2xl space-y-4">
          {announcements.map((a) => (
            <div key={a.id} className="rounded-xl border border-[#1B1B1B]/10 bg-white p-6">
              <div className="mb-2 flex items-center justify-between max-lg:flex-col max-lg:items-start max-lg:gap-1">
                <h2 className="font-sans text-base font-medium text-[#1B1B1B] max-lg:[overflow-wrap:anywhere]">{a.title}</h2>
                <span className="font-sans text-xs text-[#1B1B1B]/40 max-lg:whitespace-nowrap">
                  {a.sentAt ? formatDate(a.sentAt) : ""}
                </span>
              </div>
              <p className="whitespace-pre-wrap font-sans text-sm text-[#1B1B1B]/70 max-lg:[overflow-wrap:anywhere]">{a.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
