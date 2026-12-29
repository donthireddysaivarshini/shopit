import { headers } from "next/headers";
import { checkRateLimit } from "@/lib/rate-limit";

/** Shown for every limit; it never says which one was reached (AU §4.6). */
export const TOO_MANY = "Too many attempts. Please try again in a few minutes.";

/**
 * Address of the caller. The edge server appends the real address, so only the last entry of the
 * header is trusted. Null when no edge server is in front (local development).
 */
export async function getClientAddress(): Promise<string | null> {
  try {
    const forwarded = (await headers()).get("x-forwarded-for");
    return forwarded?.split(",").at(-1)?.trim() || null;
  } catch {
    return null; // Outside a request (jobs, scripts).
  }
}

type Limit = { limit: number; windowSeconds: number };

/** True when the action may go on. Counts per address and, when given, per target. */
export async function allowAttempt(action: string, perAddress: Limit | null, target?: { key: string } & Limit): Promise<boolean> {
  if (perAddress) {
    const address = (await getClientAddress()) ?? (process.env.NODE_ENV === "production" ? "unknown" : null);
    if (address && !(await checkRateLimit({ key: `ip:${action}:${address}`, ...perAddress })).allowed) return false;
  }
  if (target) {
    const { key, limit, windowSeconds } = target;
    if (!(await checkRateLimit({ key: `target:${action}:${key}`, limit, windowSeconds })).allowed) return false;
  }
  return true;
}
