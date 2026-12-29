import { describe, it, expect } from "vitest";
import {
  DEMO_ANNOUNCEMENTS,
  DEMO_BANNER,
  DEMO_MESSAGE,
  DEMO_SESSION_MS,
  NOT_DEMO_AGENT,
  NOT_DEMO_OWNED,
  NOT_DEMO_ACTIVITY,
  isDemoBlockedRequest,
} from "@/lib/demo";
import { passwordStamp } from "@/lib/demo-stamp";

describe("demo copy and constants", () => {
  it("uses the exact demo copy", () => {
    expect(DEMO_MESSAGE).toBe("This is a demo — changes aren't saved.");
    expect(DEMO_BANNER).toBe("You're viewing a demo — changes aren't saved.");
    expect(DEMO_SESSION_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("has the 3 approved sample announcements", () => {
    expect(DEMO_ANNOUNCEMENTS.map(({ title, body }) => ({ title, body }))).toEqual([
      {
        title: "Welcome to CnC!",
        body: "Your Documents tab has everything you need to get started: your ICA, transfer forms, and W-9.",
      },
      {
        title: "Disclosure reminder",
        body: "Reminder: Upload signed disclosures to your file checklist within 3 days of acceptance.",
      },
      {
        title: "New Academy video",
        body: "New video added to the Academy: Completing Seller Disclosures with Authentisign.",
      },
    ]);
    expect(DEMO_ANNOUNCEMENTS.map((a) => a.daysAgo)).toEqual([2, 9, 16]);
  });
});

describe("isDemoBlockedRequest", () => {
  it("blocks every API write", () => {
    expect(isDemoBlockedRequest("POST", "/api/leads")).toBe(true);
    expect(isDemoBlockedRequest("PATCH", "/api/listings/x")).toBe(true);
    expect(isDemoBlockedRequest("PUT", "/api/listings/x")).toBe(true);
    expect(isDemoBlockedRequest("DELETE", "/api/listings/x")).toBe(true);
    expect(isDemoBlockedRequest("post", "/api/leads")).toBe(true);
  });

  it("allows reads", () => {
    expect(isDemoBlockedRequest("GET", "/api/leads")).toBe(false);
    expect(isDemoBlockedRequest("HEAD", "/api/leads")).toBe(false);
    expect(isDemoBlockedRequest("OPTIONS", "/api/leads")).toBe(false);
  });

  it("blocks the GET routes that hand out upload links", () => {
    expect(isDemoBlockedRequest("GET", "/api/upload-url")).toBe(true);
    expect(isDemoBlockedRequest("GET", "/api/wizard-photo/upload-url")).toBe(true);
  });

  it("always allows next-auth's own endpoints (sign-out etc.)", () => {
    expect(isDemoBlockedRequest("POST", "/api/auth/signout")).toBe(false);
    expect(isDemoBlockedRequest("POST", "/api/auth/callback/credentials")).toBe(false);
  });

  it("leaves non-API paths alone", () => {
    expect(isDemoBlockedRequest("POST", "/dashboard")).toBe(false);
  });
});

describe("passwordStamp", () => {
  it("is a stable 16-hex-char stamp that changes with the hash", () => {
    const a = passwordStamp("abc");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(passwordStamp("abc")).toBe(a);
    expect(passwordStamp("abd")).not.toBe(a);
  });

  it("is null without a hash", () => {
    expect(passwordStamp(null)).toBe(null);
    expect(passwordStamp(undefined)).toBe(null);
  });
});

describe("query filters", () => {
  it("filters demo agents", () => {
    expect(NOT_DEMO_AGENT).toEqual({ isDemo: false });
  });

  it("filters demo-owned rows while keeping rows with no agent", () => {
    expect(NOT_DEMO_OWNED).toEqual({ NOT: { agent: { isDemo: true } } });
  });

  it("filters activities on demo leads AND demo transactions", () => {
    expect(NOT_DEMO_ACTIVITY).toEqual({
      AND: [
        { NOT: { lead: { agent: { isDemo: true } } } },
        { NOT: { transactionFile: { agent: { isDemo: true } } } },
      ],
    });
  });
});
