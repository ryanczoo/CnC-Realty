import type { UserRole } from "@cnc/database";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name?: string | null;
      image?: string | null;
      role: UserRole;
      agentId: string | null;
      isDemo?: boolean;
    };
  }

  interface User {
    id: string;
    role: UserRole;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: UserRole;
    agentId: string | null;
    isDemo?: boolean;
    demoExpiresAt?: number;
    pwStamp?: string | null;
  }
}
