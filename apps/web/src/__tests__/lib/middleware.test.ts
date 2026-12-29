import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));

import { getToken } from "next-auth/jwt";
import { middleware, config } from "@/middleware";
import { DEMO_MESSAGE } from "@/lib/demo";

const DEMO = { id: "demo-user", role: "AGENT", agentId: "demo-agent", isDemo: true };
const AGENT = { id: "u1", role: "AGENT", agentId: "a1" };

const req = (method: string, path: string) =>
  new NextRequest(new URL(path, "https://cncrealtygroup.com"), { method });

describe("middleware — demo write gate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses an API write from a demo session with the demo message", async () => {
    vi.mocked(getToken).mockResolvedValue(DEMO as any);
    const res = await middleware(req("POST", "/api/leads"));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: DEMO_MESSAGE });
  });

  it("lets a demo session read", async () => {
    vi.mocked(getToken).mockResolvedValue(DEMO as any);
    const res = await middleware(req("GET", "/api/leads"));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("lets a demo session sign out", async () => {
    vi.mocked(getToken).mockResolvedValue(DEMO as any);
    const res = await middleware(req("POST", "/api/auth/signout"));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("does not touch a real agent's writes", async () => {
    vi.mocked(getToken).mockResolvedValue(AGENT as any);
    const res = await middleware(req("POST", "/api/leads"));
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("keeps the page rules", async () => {
    vi.mocked(getToken).mockResolvedValue(AGENT as any);
    const toAdmin = await middleware(req("GET", "/admin"));
    expect(toAdmin.headers.get("location")).toBe("https://cncrealtygroup.com/dashboard");

    vi.mocked(getToken).mockResolvedValue(null);
    const noLogin = await middleware(req("GET", "/dashboard"));
    expect(noLogin.headers.get("location")).toBe("https://cncrealtygroup.com/login");
  });
});

describe("middleware — matcher", () => {
  const COOKIES = [
    "next-auth.session-token",
    "__Secure-next-auth.session-token",
    "next-auth.session-token.0",
    "__Secure-next-auth.session-token.0",
  ];

  it("runs on API routes only when a session cookie is present (all cookie names)", () => {
    const apiEntries = (config.matcher as unknown[]).filter(
      (m): m is { source: string; has: { type: string; key: string }[] } =>
        typeof m === "object" && (m as { source: string }).source === "/api/:path*"
    );
    expect(apiEntries.map((m) => m.has)).toEqual(COOKIES.map((key) => [{ type: "cookie", key }]));
  });

  it("still covers the protected pages", () => {
    expect(config.matcher).toEqual(
      expect.arrayContaining(["/dashboard/:path*", "/admin/:path*", "/account/:path*"])
    );
  });
});
