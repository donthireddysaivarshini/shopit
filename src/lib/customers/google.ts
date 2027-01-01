import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Customer } from "@/generated/prisma/client";
import { normalizeCustomerEmail } from "@/lib/customers/identity";
import { openConfirmedAccount } from "@/lib/customers/session";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { rootDomainWithPort } from "@/lib/hosts";
import { getRedisProducer } from "@/lib/redis";
import { originFromHost } from "@/lib/storefront-url";

/**
 * "Continue with Google" for shoppers of any store (ADR-034, INTEGRATION_ARCHITECTURE §5.2).
 * Google knows one address only, on the auth host. The shop sends a sealed request there; the auth host
 * answers with a code that works once, for 60 seconds, in the browser and on the shop it was made for.
 * No session and no token of Google ever stands in an address or in the database.
 */
export const GOOGLE_SIGNIN = "GOOGLE_SIGNIN";
/** On the shop: proves that the browser that comes back is the one that left. */
export const LEAVE_COOKIE = "shopper_google";
/** On the auth host. */
export const STATE_COOKIE = "google_state";
export const FLOW_SECONDS = 600;
const CODE_SECONDS = 60;

export type GoogleClient = { id: string; secret: string };
export const platformGoogleClient = (): GoogleClient | null => (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET ? { id: process.env.AUTH_GOOGLE_ID, secret: process.env.AUTH_GOOGLE_SECRET } : null);
/** Shopit has a Google client that stores without their own can use. */
export const isGoogleConfigured = (): boolean => platformGoogleClient() !== null;

const keysContext = (storeId: string) => `${storeId}:${GOOGLE_SIGNIN}`;
export const sealGoogleKeys = (storeId: string, client: GoogleClient): string => encryptSecret(JSON.stringify(client), keysContext(storeId));
export const openGoogleKeys = (storeId: string, sealed: string): GoogleClient => z.object({ id: z.string(), secret: z.string() }).parse(JSON.parse(decryptSecret(sealed, keysContext(storeId))));
/**
 * The client of the store itself, else the shared one of Shopit (ADR-048). A person has the same number at
 * Google for every client, so changing between the two keeps the accounts of the customers.
 */
export async function googleClientOf(storeId: string): Promise<GoogleClient | null> {
  const row = await prisma.merchantIntegration.findUnique({ where: { storeId_provider: { storeId, provider: GOOGLE_SIGNIN } }, select: { isEnabled: true, credentialsEnc: true, lastTestStatus: true } });
  if (!row?.isEnabled || row.lastTestStatus === "ERROR") return null;
  return row.credentialsEnc ? openGoogleKeys(storeId, row.credentialsEnc) : platformGoogleClient();
}
export const storeAllowsGoogle = async (storeId: string): Promise<boolean> => (await googleClientOf(storeId)) !== null;

/**
 * Asks Google before customers do. KEYS: id or secret is wrong. ADDRESS: our address is not in the list of
 * the client yet. Google answers the first question with an error code; the second one only on its own error
 * page, so an unexpected page counts as "no problem found", never as proof.
 */
export async function checkGoogleClient(client: GoogleClient): Promise<"KEYS" | "ADDRESS" | "UNREACHABLE" | null> {
  try {
    const answer = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", signal: AbortSignal.timeout(10_000), redirect: "error",
      body: new URLSearchParams({ grant_type: "authorization_code", code: "shopit-check", client_id: client.id, client_secret: client.secret, redirect_uri: callbackUrl() }),
    });
    const { error } = (await answer.json()) as { error?: string };
    if (error === "invalid_client" || error === "unauthorized_client") return "KEYS";
    if (error !== "invalid_grant" && error !== "redirect_uri_mismatch") return "UNREACHABLE";
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({ client_id: client.id, redirect_uri: callbackUrl(), response_type: "code", scope: "openid email", state: "check" }).toString();
    const page = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return error === "redirect_uri_mismatch" || /redirect_uri_mismatch/.test(page.url + (await page.text())) ? "ADDRESS" : null;
  } catch {
    return "UNREACHABLE";
  }
}

/** Locally everything runs on one host. */
export function getAuthOrigin(): string {
  const root = rootDomainWithPort();
  return originFromHost(root).startsWith("http:") ? originFromHost(root) : `https://auth.${root}`;
}
export const callbackUrl = () => `${getAuthOrigin()}/google/callback`;

export const random = () => randomBytes(32).toString("base64url");
export const hash = (text: string) => createHash("sha256").update(text).digest("base64url");
export const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Sealed: nobody outside can read, change or make one, and one made for a step does not fit another. */
type Label = "google-request" | "google-state";
export const seal = (label: Label, value: object) => encryptSecret(JSON.stringify({ ...value, exp: Date.now() + FLOW_SECONDS * 1000 }), label);
const requestSchema = z.object({ storeId: z.string().min(1), returnTo: z.string(), v: z.string().min(20), exp: z.number() });
const stateSchema = requestSchema.extend({ n: z.string().min(20) });
function open<T extends { exp: number }>(label: Label, schema: z.ZodType<T>, raw: string | null): T | null {
  try {
    const value = schema.parse(JSON.parse(decryptSecret(raw ?? "", label)));
    return value.exp > Date.now() ? value : null;
  } catch {
    return null;
  }
}
export const openRequest = (raw: string | null) => open("google-request", requestSchema, raw);
export const openState = (raw: string | null) => open("google-state", stateSchema, raw);

export function googleAddress(client: GoogleClient, state: string, nonce: string, verifier: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client.id, redirect_uri: callbackUrl(), response_type: "code", scope: "openid email profile", state, nonce: hash(nonce), code_challenge: hash(verifier), code_challenge_method: "S256", prompt: "select_account",
  }).toString();
  return url.href;
}

const idTokenSchema = z.object({
  iss: z.enum(["https://accounts.google.com", "accounts.google.com"]), aud: z.string(), exp: z.number(), nonce: z.string(), sub: z.string().min(1).max(255),
  email: z.string(), email_verified: z.boolean(), given_name: z.string().optional(), family_name: z.string().optional(), name: z.string().optional(),
});
export type GooglePerson = z.infer<typeof idTokenSchema>;

/** The token comes straight from Google over TLS, so its origin is certain; what it says is checked here. */
export async function askGoogle(client: GoogleClient, code: string, nonce: string, verifier: string): Promise<GooglePerson | null> {
  const { id, secret } = client;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(10_000), redirect: "error",
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: id, client_secret: secret, redirect_uri: callbackUrl(), code_verifier: verifier }),
  });
  if (!res.ok) return null;
  const { id_token } = (await res.json()) as { id_token?: string };
  const person = idTokenSchema.safeParse(JSON.parse(Buffer.from(id_token?.split(".")[1] ?? "", "base64url").toString("utf8") || "null"));
  if (!person.success) return null;
  const p = person.data;
  return p.aud === id && p.exp * 1000 > Date.now() && same(p.nonce, hash(nonce)) ? p : null;
}

/** Null: blocked, or Google has not confirmed the email. An unconfirmed email never opens an account. */
export async function openGoogleAccount(storeId: string, person: GooglePerson): Promise<Customer | null> {
  const known = await prisma.customerIdentity.findUnique({ where: { storeId_provider_providerSubject: { storeId, provider: "GOOGLE", providerSubject: person.sub } }, include: { customer: true } });
  if (known) return known.customer.status === "ACTIVE" && !known.customer.deletedAt ? known.customer : null;
  const email = normalizeCustomerEmail(person.email);
  if (!email || !person.email_verified) return null;
  const firstName = (person.given_name || person.name || email.split("@")[0]).trim().slice(0, 60);
  return openConfirmedAccount({ id: storeId }, email, { firstName, lastName: person.family_name?.trim().slice(0, 60) || null, passwordHash: null, acceptsMarketing: false }, { provider: "GOOGLE", subject: person.sub });
}

const ticketSchema = z.object({ storeId: z.string(), customerId: z.string(), origin: z.string(), v: z.string(), returnTo: z.string() });
export type Ticket = z.infer<typeof ticketSchema>;
const local = new Map<string, { value: string; exp: number }>();

/** Only the hash of the code is stored. */
export async function makeTicket(ticket: Ticket): Promise<string> {
  const code = random();
  const [key, value] = [`google-ticket:${hash(code)}`, JSON.stringify(ticket)];
  const redis = getRedisProducer();
  if (redis) await redis.set(key, value, "EX", CODE_SECONDS);
  else local.set(key, { value, exp: Date.now() + CODE_SECONDS * 1000 });
  return code;
}
/** Read and gone in one step: of two that come with the same code, one gets it. */
export async function takeTicket(code: string): Promise<Ticket | null> {
  const key = `google-ticket:${hash(code)}`;
  const redis = getRedisProducer();
  let value: string | null;
  if (redis) value = await redis.getdel(key);
  else {
    const kept = local.get(key);
    local.delete(key);
    value = kept && kept.exp > Date.now() ? kept.value : null;
  }
  return value ? ticketSchema.parse(JSON.parse(value)) : null;
}
