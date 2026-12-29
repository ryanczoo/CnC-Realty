/* eslint-disable @typescript-eslint/no-explicit-any */
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { prisma } from "./prisma";
import { DEMO_SESSION_MS } from "./demo";
import { passwordStamp } from "./demo-stamp";

const AGENT_ID_REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma) as any,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;

        const user = await prisma.user.findUnique({
          where: { email: credentials.email },
        });

        if (!user || !user.password) return null;

        const valid = await bcrypt.compare(credentials.password, user.password);
        if (!valid) return null;

        // pwStamp lets a demo session notice a later password change.
        return { id: user.id, email: user.email, name: user.name, role: user.role, pwStamp: passwordStamp(user.password) };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id;
        token.role = (user as any).role;
        const agent = await prisma.agent.findUnique({
          where: { userId: user.id },
          select: { id: true, isDemo: true },
        });
        token.agentId = agent?.id ?? null;
        token.agentIdCheckedAt = Date.now();
        token.isDemo = agent?.isDemo === true;
        if (token.isDemo) {
          token.demoExpiresAt = Date.now() + DEMO_SESSION_MS;
          token.pwStamp = (user as any).pwStamp ?? null;
        }
      } else {
        // Demo logins end after 24h. Throwing makes next-auth clear the cookie,
        // so getServerSession returns null (no half-session with a missing role).
        if (token.isDemo && !(Number(token.demoExpiresAt) > Date.now())) {
          throw new Error("DEMO_SESSION_ENDED");
        }
        const checkedAt = (token as any).agentIdCheckedAt as number | undefined;
        const isStale = !checkedAt || Date.now() - checkedAt > AGENT_ID_REFRESH_INTERVAL_MS;
        if (isStale && token.isDemo) {
          // The usual 10-minute lookup plus the password, for the demo login only:
          // a changed password ends every demo session.
          const agent = await prisma.agent.findUnique({
            where: { userId: token.id as string },
            select: { id: true, isDemo: true, user: { select: { password: true } } },
          });
          if (!agent?.isDemo || passwordStamp(agent.user.password) !== token.pwStamp) {
            throw new Error("DEMO_SESSION_ENDED");
          }
          token.agentId = agent.id;
          token.agentIdCheckedAt = Date.now();
        } else if (isStale) {
          const agent = await prisma.agent.findUnique({
            where: { userId: token.id as string },
            select: { id: true },
          });
          token.agentId = agent?.id ?? null;
          token.agentIdCheckedAt = Date.now();
        }
      }
      if (trigger === "update" && session?.name) {
        token.name = session.name;
      }
      return token;
    },
    async session({ session, token }) {
      if (token && session.user) {
        (session.user as any).id = token.id;
        (session.user as any).role = token.role;
        (session.user as any).agentId = token.agentId ?? null;
        (session.user as any).isDemo = token.isDemo === true;
      }
      return session;
    },
  },
};
