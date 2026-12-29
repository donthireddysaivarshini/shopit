import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { getRedisProducer } from "@/lib/redis";
import { normalizeIndianPhone } from "@/lib/gstin";
import { verifyOtpChallenge } from "@/lib/otp";
import { GOOGLE_LINK_COOKIE, readSessionTicket, setFlowCookie, type GoogleLinkFlow } from "@/lib/flow-cookies";
import { decideGoogleSignIn } from "@/lib/google-sign-in";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { getAppOrigin } from "@/lib/storefront-url";

const SESSION_CHECK_INTERVAL_MS = 30_000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
// Compared when the account does not exist, so the answer takes equally long (AC-AUTH-02).
const UNKNOWN_USER_HASH = bcrypt.hash("no such account", 10);

async function readSessionVersion(userId: string): Promise<number | null> {
  const redis = getRedisProducer();
  if (redis) {
    try {
      const cached = await redis.get(`shopit:user_sv:${userId}`);
      if (cached !== null) {
        const parsed = Number(cached);
        if (Number.isInteger(parsed)) return parsed;
      }
    } catch {
      // Fallback to DB if Redis is unavailable
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });
  if (!user) return null;

  if (redis) {
    try {
      await redis.set(`shopit:user_sv:${userId}`, String(user.sessionVersion), "EX", 60);
    } catch {
      // Ignore cache write failures
    }
  }

  return user.sessionVersion;
}

const providers = [
  Credentials({
    id: "credentials",
    name: "credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
    },
    authorize: async (credentials) => {
      const email = credentials?.email;
      const password = credentials?.password;
      if (typeof email !== "string" || typeof password !== "string") {
        return null;
      }

      const normalizedEmail = email.trim().toLowerCase();
      const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (!user?.passwordHash) {
        await bcrypt.compare(password, await UNKNOWN_USER_HASH);
        return null;
      }

      if (user.lockedUntil && user.lockedUntil > new Date()) {
        return null;
      }

      const isValid = await bcrypt.compare(password, user.passwordHash);
      if (!isValid) {
        const nextAttempts = (user.lockedUntil && user.lockedUntil <= new Date() ? 0 : user.failedLoginAttempts) + 1;
        const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
        const lockedUntil = shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null;
        await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: nextAttempts, lockedUntil },
        });
        if (lockedUntil) {
          // The login page never says "locked"; the owner of the mailbox is told instead (AU-02).
          const logId = await queueEmail(prisma, {
            type: "ACCOUNT_LOCKED",
            vars: { resetUrl: `${getAppOrigin()}/forgot-password` },
            to: user.email,
            dedupeKey: `locked:${user.id}:${lockedUntil.getTime()}`,
          });
          await deliverSoon(logId);
        }
        return null;
      }

      if (user.failedLoginAttempts > 0 || user.lockedUntil) {
        await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        });
      }

      return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
    },
  }),
  /** Opens a session for a user the server has just proven itself (end of sign-up). */
  Credentials({
    id: "session-ticket",
    name: "session-ticket",
    credentials: { ticket: { type: "text" } },
    authorize: async (credentials) => {
      const userId = readSessionTicket(credentials?.ticket);
      const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
      return user ? { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion } : null;
    },
  }),
  Credentials({
    id: "mobile-otp",
    name: "mobile-otp",
    credentials: {
      phone: { label: "Phone", type: "text" },
      code: { label: "Code", type: "text" },
    },
    authorize: async (credentials) => {
      const rawPhone = typeof credentials?.phone === "string" ? credentials.phone : "";
      const code = typeof credentials?.code === "string" ? credentials.code : "";
      const phone = normalizeIndianPhone(rawPhone);
      if (!phone || !code) return null;

      const user = await prisma.user.findUnique({ where: { phone } });
      if (!user) return null;
      if (user.lockedUntil && user.lockedUntil > new Date()) return null;

      const verified = await verifyOtpChallenge({
        target: phone,
        purpose: "MERCHANT_LOGIN",
        code,
      });
      if (!verified.ok) return null;

      if (!user.phoneVerifiedAt || user.failedLoginAttempts > 0 || user.lockedUntil) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            phoneVerifiedAt: user.phoneVerifiedAt ?? new Date(),
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });
      }

      return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
    },
  }),
  ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
    ? [
        Google({
          clientId: process.env.AUTH_GOOGLE_ID,
          clientSecret: process.env.AUTH_GOOGLE_SECRET,
        }),
      ]
    : []),
];

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(prisma),
  trustHost: true,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers,
  events: {
    // Google has verified the address of a new account; decideGoogleSignIn refused all others.
    createUser: async ({ user }) => {
      if (user.id) {
        await prisma.user.updateMany({ where: { id: user.id, emailVerified: null }, data: { emailVerified: new Date() } });
      }
    },
  },
  callbacks: {
    signIn: async ({ account, profile }) => {
      if (account?.provider !== "google") return true;
      const decision = await decideGoogleSignIn({
        providerAccountId: account.providerAccountId,
        email: profile?.email,
        emailVerified: profile?.email_verified === true,
      });
      if (decision === "ALLOW") return true;
      if (decision === "REFUSE") return "/login?error=google";
      const flow: GoogleLinkFlow = {
        email: String(profile?.email).trim().toLowerCase(),
        providerAccountId: account.providerAccountId,
      };
      await setFlowCookie(GOOGLE_LINK_COOKIE, flow, 10 * 60);
      return "/login/link";
    },
    jwt: async ({ token, user }) => {
      if (user) {
        token.id = user.id;
        token.sessionVersion = user.sessionVersion ?? 1;
        token.lastChecked = Date.now();
        return token;
      }

      const userId = typeof token.id === "string" ? token.id : null;
      const lastChecked = typeof token.lastChecked === "number" ? token.lastChecked : 0;

      if (userId && Date.now() - lastChecked > SESSION_CHECK_INTERVAL_MS) {
        const currentVersion = await readSessionVersion(userId);
        if (currentVersion === null || currentVersion !== (token.sessionVersion ?? 1)) {
          return null;
        }
        token.lastChecked = Date.now();
      }

      return token;
    },
    session: async ({ session, token }) => {
      if (!token) {
        return { ...session, user: undefined as never };
      }
      if (session.user && token.id) {
        session.user.id = token.id as string;
        session.user.sessionVersion = (token.sessionVersion as number | undefined) ?? 1;
      }
      return session;
    },
  },
});
