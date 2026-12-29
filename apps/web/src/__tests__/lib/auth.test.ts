import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    agent: { findUnique: vi.fn() },
  },
}));

vi.mock("@auth/prisma-adapter", () => ({ PrismaAdapter: vi.fn(() => ({})) }));
vi.mock("bcryptjs", () => ({ default: { compare: vi.fn() } }));
vi.mock("next-auth/providers/credentials", () => ({ default: vi.fn(() => ({})) }));
vi.mock("next-auth/providers/google", () => ({ default: vi.fn(() => ({})) }));

import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";

describe("auth jwt/session callbacks — agentId", () => {
  beforeEach(() => vi.clearAllMocks());

  it("looks up and stores agentId on the token at sign-in", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "agent-1" } as any);

    const before = Date.now();
    const token = await authOptions.callbacks!.jwt!({
      token: {},
      user: { id: "user-1", email: "a@b.com", name: "A", role: "AGENT" } as any,
      account: null,
      profile: undefined,
      trigger: "signIn",
    } as any);

    expect(prisma.agent.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: { id: true, isDemo: true },
    });
    expect((token as any).agentId).toBe("agent-1");
    expect((token as any).agentIdCheckedAt).toBeGreaterThanOrEqual(before);
  });

  it("stores agentId: null for a user with no agent record", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue(null);

    const token = await authOptions.callbacks!.jwt!({
      token: {},
      user: { id: "user-2", email: "b@c.com", name: "B", role: "BUYER" } as any,
      account: null,
      profile: undefined,
      trigger: "signIn",
    } as any);

    expect((token as any).agentId).toBe(null);
  });

  it("does not re-query the DB on token refresh when recently checked", async () => {
    const token = await authOptions.callbacks!.jwt!({
      token: { id: "user-1", role: "AGENT", agentId: "agent-1", agentIdCheckedAt: Date.now() - 60_000 },
      user: undefined,
      account: null,
      profile: undefined,
      trigger: undefined,
    } as any);

    expect(prisma.agent.findUnique).not.toHaveBeenCalled();
    expect((token as any).agentId).toBe("agent-1");
  });

  it("re-queries the DB and updates agentId when the check is older than the refresh interval", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "agent-2" } as any);
    const staleCheckedAt = Date.now() - 11 * 60 * 1000; // 11 minutes ago

    const token = await authOptions.callbacks!.jwt!({
      token: { id: "user-1", role: "ADMIN", agentId: null, agentIdCheckedAt: staleCheckedAt },
      user: undefined,
      account: null,
      profile: undefined,
      trigger: undefined,
    } as any);

    expect(prisma.agent.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: { id: true },
    });
    expect((token as any).agentId).toBe("agent-2");
  });

  it("refreshes agentIdCheckedAt after a stale re-check", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "agent-2" } as any);
    const staleCheckedAt = Date.now() - 11 * 60 * 1000;
    const before = Date.now();

    const token = await authOptions.callbacks!.jwt!({
      token: { id: "user-1", role: "ADMIN", agentId: null, agentIdCheckedAt: staleCheckedAt },
      user: undefined,
      account: null,
      profile: undefined,
      trigger: undefined,
    } as any);

    expect((token as any).agentIdCheckedAt).toBeGreaterThanOrEqual(before);
  });

  it("treats a token with no agentIdCheckedAt at all as stale and re-queries", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "agent-3" } as any);

    const token = await authOptions.callbacks!.jwt!({
      token: { id: "user-1", role: "AGENT", agentId: "agent-old" },
      user: undefined,
      account: null,
      profile: undefined,
      trigger: undefined,
    } as any);

    expect(prisma.agent.findUnique).toHaveBeenCalled();
    expect((token as any).agentId).toBe("agent-3");
  });

  it("exposes agentId on the session from the token", async () => {
    const session = await authOptions.callbacks!.session!({
      session: { user: {}, expires: "" } as any,
      token: { id: "user-1", role: "AGENT", agentId: "agent-1" } as any,
      user: undefined as any,
    } as any);

    expect((session.user as any).agentId).toBe("agent-1");
  });
});

describe("auth jwt/session callbacks — demo sessions", () => {
  beforeEach(() => vi.clearAllMocks());

  const DAY = 24 * 60 * 60 * 1000;
  const STALE = 11 * 60 * 1000;
  const jwt = (args: Record<string, unknown>) =>
    authOptions.callbacks!.jwt!({ account: null, profile: undefined, ...args } as any);

  it("marks a demo agent's token at sign-in with a 24h expiry and the password stamp", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "demo-agent", isDemo: true } as any);
    const before = Date.now();

    const token = await jwt({
      token: {},
      user: { id: "demo-user", email: "demo@cncrealtygroup.com", role: "AGENT", pwStamp: "s1" },
      trigger: "signIn",
    });

    expect((token as any).isDemo).toBe(true);
    expect((token as any).pwStamp).toBe("s1");
    expect((token as any).demoExpiresAt).toBeGreaterThanOrEqual(before + DAY);
    expect((token as any).demoExpiresAt).toBeLessThanOrEqual(Date.now() + DAY);
  });

  it("does not mark a normal agent's token", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "agent-1", isDemo: false } as any);

    const token = await jwt({
      token: {},
      user: { id: "user-1", email: "a@b.com", role: "AGENT", pwStamp: "s1" },
      trigger: "signIn",
    });

    expect((token as any).isDemo).toBe(false);
    expect((token as any).demoExpiresAt).toBeUndefined();
    expect((token as any).pwStamp).toBeUndefined();
  });

  it("ends a demo session past its 24h expiry without a DB call", async () => {
    await expect(
      jwt({
        token: { id: "demo-user", role: "AGENT", agentId: "demo-agent", isDemo: true, pwStamp: "s1",
          demoExpiresAt: Date.now() - 1, agentIdCheckedAt: Date.now() },
      })
    ).rejects.toThrow();
    expect(prisma.agent.findUnique).not.toHaveBeenCalled();
  });

  it("ends a demo session on the stale check when the password changed", async () => {
    const { passwordStamp } = await import("@/lib/demo-stamp");
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({
      id: "demo-agent", isDemo: true, user: { password: "new-hash" },
    } as any);

    await expect(
      jwt({
        token: { id: "demo-user", role: "AGENT", agentId: "demo-agent", isDemo: true,
          pwStamp: passwordStamp("old-hash"), demoExpiresAt: Date.now() + DAY, agentIdCheckedAt: Date.now() - STALE },
      })
    ).rejects.toThrow();
    expect(prisma.agent.findUnique).toHaveBeenCalledWith({
      where: { userId: "demo-user" },
      select: { id: true, isDemo: true, user: { select: { password: true } } },
    });
  });

  it("keeps a demo session whose password is unchanged and refreshes its check time", async () => {
    const { passwordStamp } = await import("@/lib/demo-stamp");
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({
      id: "demo-agent", isDemo: true, user: { password: "same-hash" },
    } as any);
    const before = Date.now();

    const token = await jwt({
      token: { id: "demo-user", role: "AGENT", agentId: "demo-agent", isDemo: true,
        pwStamp: passwordStamp("same-hash"), demoExpiresAt: Date.now() + DAY, agentIdCheckedAt: Date.now() - STALE },
    });

    expect((token as any).agentId).toBe("demo-agent");
    expect((token as any).agentIdCheckedAt).toBeGreaterThanOrEqual(before);
  });

  it("leaves a 29-day-old normal session alone, with the unchanged lookup", async () => {
    vi.mocked(prisma.agent.findUnique).mockResolvedValue({ id: "agent-1" } as any);

    const token = await jwt({
      token: { id: "user-1", role: "AGENT", agentId: "agent-1", iat: Math.floor((Date.now() - 29 * DAY) / 1000),
        agentIdCheckedAt: Date.now() - STALE },
    });

    expect((token as any).agentId).toBe("agent-1");
    expect(prisma.agent.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: { id: true },
    });
  });

  it("exposes isDemo on the session", async () => {
    const session = async (token: Record<string, unknown>) =>
      authOptions.callbacks!.session!({ session: { user: {}, expires: "" }, token, user: undefined } as any);

    expect(((await session({ id: "d", role: "AGENT", agentId: "a", isDemo: true })).user as any).isDemo).toBe(true);
    expect(((await session({ id: "u", role: "AGENT", agentId: "a" })).user as any).isDemo).toBe(false);
  });
});
