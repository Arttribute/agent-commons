import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    authSessionVersion?: string;
    accessToken?: string;
    accessTokenError?: string;
    /** The session differs from the cookie that was sent, so it has to be saved. */
    changed?: boolean;
    user: {
      id: string;
      workspaceId?: string;
    } & DefaultSession["user"];
  }

  interface User {
    identityUserId?: string;
    workspaceId?: string;
    identitySessionToken?: string;
    accessToken?: string;
    accessTokenExpiresAt?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    authSessionVersion?: string;
    identityUserId?: string;
    workspaceId?: string;
    accessToken?: string;
    refreshToken?: string;
    identitySessionToken?: string;
    accessTokenExpiresAt?: number;
    accessTokenError?: string;
    /** Earliest time (ms) to retry a refresh that failed transiently. */
    refreshRetryAt?: number;
    changed?: boolean;
  }
}
