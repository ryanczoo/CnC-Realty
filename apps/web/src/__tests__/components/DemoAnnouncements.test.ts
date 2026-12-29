import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { announcement: { findMany: vi.fn() } } }));
vi.mock("@/app/(dashboard)/dashboard/academy/announcements/AnnouncementComposer", () => ({
  AnnouncementComposer: () => null,
}));

import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import AnnouncementsPage from "@/app/(dashboard)/dashboard/academy/announcements/page";
import { DemoBanner } from "@/components/dashboard/DemoBanner";
import { DEMO_ANNOUNCEMENTS, DEMO_BANNER } from "@/lib/demo";

const renderPage = async () => renderToStaticMarkup(await AnnouncementsPage());

describe("Announcements — demo vs real", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the demo the 3 sample announcements and never queries real ones", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { role: "AGENT", isDemo: true } } as any);
    const html = await renderPage();
    for (const a of DEMO_ANNOUNCEMENTS) expect(html).toContain(a.title);
    expect(prisma.announcement.findMany).not.toHaveBeenCalled();
  });

  it("shows real agents only real announcements", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { role: "AGENT", isDemo: false } } as any);
    vi.mocked(prisma.announcement.findMany).mockResolvedValue([
      { id: "r1", title: "Office closed Friday", body: "Real news", sentAt: new Date("2026-12-01") },
    ] as any);
    const html = await renderPage();
    expect(prisma.announcement.findMany).toHaveBeenCalledWith({
      where: { sentAt: { not: null } },
      orderBy: { sentAt: "desc" },
      take: 100,
    });
    expect(html).toContain("Office closed Friday");
    for (const a of DEMO_ANNOUNCEMENTS) expect(html).not.toContain(a.title);
  });
});

describe("DemoBanner", () => {
  it("says changes aren't saved", () => {
    expect(renderToStaticMarkup(createElement(DemoBanner))).toContain(
      DEMO_BANNER.replaceAll("'", "&#x27;")
    );
  });
});
