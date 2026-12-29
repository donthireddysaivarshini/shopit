import { cookies } from "next/headers";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

/** Short-lived, encrypted, browser-bound state for a flow of several pages (sign-up, Google link). */
type Stored<T> = { value: T; exp: number };

export async function setFlowCookie<T>(name: string, value: T, ttlSeconds: number): Promise<void> {
  const body = JSON.stringify({ value, exp: Date.now() + ttlSeconds * 1000 } satisfies Stored<T>);
  (await cookies()).set(name, encryptSecret(body, `cookie:${name}`), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ttlSeconds,
  });
}

export async function readFlowCookie<T>(name: string): Promise<T | null> {
  const raw = (await cookies()).get(name)?.value;
  if (!raw) return null;
  try {
    const stored = JSON.parse(decryptSecret(raw, `cookie:${name}`)) as Stored<T>;
    return stored.exp > Date.now() ? stored.value : null;
  } catch {
    return null;
  }
}

export async function clearFlowCookie(name: string): Promise<void> {
  (await cookies()).delete(name);
}

export const SIGNUP_COOKIE = "shopit_signup";
/**
 * The account is created only after the code is confirmed, with the password from this browser.
 * Otherwise somebody could sign up with another person's address first and keep a working password.
 */
export type SignupFlow = { email: string; name: string; passwordHash: string; next: string; devCode?: string };

export const GOOGLE_LINK_COOKIE = "shopit_google_link";
export type GoogleLinkFlow = { email: string; providerAccountId: string };

const TICKET_CONTEXT = "session-ticket";

/** Valid for one minute and made only on the server, directly before signIn("session-ticket"). */
export function createSessionTicket(userId: string): string {
  return encryptSecret(JSON.stringify({ userId, exp: Date.now() + 60_000 }), TICKET_CONTEXT);
}

export function readSessionTicket(ticket: unknown): string | null {
  if (typeof ticket !== "string" || !ticket) return null;
  try {
    const data = JSON.parse(decryptSecret(ticket, TICKET_CONTEXT)) as { userId: string; exp: number };
    return data.exp > Date.now() ? data.userId : null;
  } catch {
    return null;
  }
}
