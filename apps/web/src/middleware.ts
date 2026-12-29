/* eslint-disable @typescript-eslint/no-explicit-any */
import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { DEMO_MESSAGE, isDemoBlockedRequest } from "@/lib/demo";

export async function middleware(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  const { pathname } = req.nextUrl;

  // The shared demo login is read-only: one gate refuses every API write.
  if (pathname.startsWith("/api/")) {
    if ((token as any)?.isDemo && isDemoBlockedRequest(req.method, pathname)) {
      return NextResponse.json({ error: DEMO_MESSAGE }, { status: 403 });
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/dashboard") || pathname.startsWith("/admin") || pathname.startsWith("/account")) {
    if (!token) {
      return NextResponse.redirect(new URL("/login", req.url));
    }

    if (pathname.startsWith("/admin") && (token as any).role !== "ADMIN") {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
  }

  return NextResponse.next();
}

// API routes only run middleware when a session cookie is present, so public
// and bot API traffic never invokes it. The ".0" names cover a chunked cookie.
// Next.js reads this config statically: keep it a literal.
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/account/:path*",
    { source: "/api/:path*", has: [{ type: "cookie", key: "next-auth.session-token" }] },
    { source: "/api/:path*", has: [{ type: "cookie", key: "__Secure-next-auth.session-token" }] },
    { source: "/api/:path*", has: [{ type: "cookie", key: "next-auth.session-token.0" }] },
    { source: "/api/:path*", has: [{ type: "cookie", key: "__Secure-next-auth.session-token.0" }] },
  ],
};
