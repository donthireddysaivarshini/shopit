import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 14: AC-INT-04 without the real Google, IN-21, IN-22. All four steps through the real addresses. */
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));

import { GET as callback } from "@/app/google/callback/route";
import { GET as start } from "@/app/google/start/route";
import { GET as land } from "@/app/storefront/[subdomain]/account/auth/callback/route";
import { GET as leave } from "@/app/storefront/[subdomain]/account/google/route";
import { GOOGLE_SIGNIN } from "@/lib/customers/google";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStorefrontUrl } from "@/lib/storefront-url";

import { removeGoogleKeysAction, saveGoogleKeysAction, saveGoogleSignInAction } from "@/lib/actions/tracking-actions";

const to = (res: Response) => new URL(res.headers.get("location")!);

describe("Google sign-in of shoppers", () => {
  let fx: TwoStoreFixture;
  let person: Record<string, unknown>;
  const asked: URLSearchParams[] = [];
  const at = (sub: string) => ({ params: Promise.resolve({ subdomain: sub }) });
  const req = (url: string | URL) => new Request(url, { headers: { host: new URL(url).host } });
  const email = (name: string) => `${name}@google.test`;

  /** Until Google sends the browser back. */
  async function toGoogle(sub = fx.storeA.subdomain, returnTo = "/account/orders") {
    visitStore(sub);
    const first = await leave(req(`${getStorefrontUrl(sub)}/account/google?returnTo=${encodeURIComponent(returnTo)}`), at(sub));
    expect(first.status).toBe(303);
    const google = to(await start(req(to(first))));
    expect(google.origin + google.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    return google.searchParams;
  }
  const answer = (q: URLSearchParams, more: Record<string, unknown> = {}) => {
    person = { iss: "https://accounts.google.com", aud: "client-1", exp: Math.floor(Date.now() / 1000) + 600, nonce: q.get("nonce"), sub: "g-1", email: email("asha"), email_verified: true, given_name: "Asha", family_name: "Rao", ...more };
    return callback(req(`http://localhost:3000/google/callback?code=from-google&state=${encodeURIComponent(q.get("state")!)}`));
  };
  const arrive = (url: URL, sub = fx.storeA.subdomain) => land(req(url), at(sub));
  const signedIn = (storeId = fx.storeA.id) => getAuthenticatedShopper(storeId);

  beforeAll(async () => {
    fx = await createTwoStoreFixture("goo");
    await prisma.merchantIntegration.createMany({ data: [fx.storeA.id, fx.storeB.id].map((storeId) => ({ storeId, provider: GOOGLE_SIGNIN, category: "AUTH", isEnabled: true })) });
  });
  beforeEach(() => {
    vi.stubEnv("AUTH_GOOGLE_ID", "client-1");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "secret-1");
    cookieJar.clear();
    asked.length = 0;
    vi.stubGlobal("fetch", async (url: string, init: { body: URLSearchParams }) => {
      expect(url).toBe("https://oauth2.googleapis.com/token");
      asked.push(init.body);
      return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(person)).toString("base64url")}.x`, access_token: "never-kept" });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.order.deleteMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] } } });
    await fx.cleanup();
  });

  it("opens an account of this store only, with the earlier guest orders, and no session in any address", async () => {
    const order = await prisma.order.create({ data: { storeId: fx.storeA.id, orderNumber: `G-${Date.now()}`, status: "CONFIRMED", paymentMethod: "COD", customerName: "Asha", customerEmail: email("asha"), customerPhone: "+919800000001", shippingAddress: {}, subtotalInPaise: 1, totalInPaise: 1 } });
    const q = await toGoogle();
    expect(q.get("redirect_uri")).toBe("http://localhost:3000/google/callback");
    expect(q.get("scope")).toBe("openid email profile");
    expect(q.get("state")).not.toContain(fx.storeA.id);
    const back = to(await answer(q));
    expect(asked[0].get("code_verifier")).toMatch(/^[\w-]{43}$/);
    expect(back.origin).toBe(getStorefrontUrl(fx.storeA.subdomain));
    expect([...back.searchParams.keys()]).toEqual(["code"]);
    const done = await arrive(back);
    expect(to(done).pathname).toBe("/account/orders");
    const me = (await signedIn())!;
    expect(me).toMatchObject({ email: email("asha"), firstName: "Asha", lastName: "Rao", hasAccount: true, passwordHash: null, emailVerifiedAt: expect.any(Date) });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).customerId).toBe(me.id);

    // The same person in another store is another customer.
    cookieJar.clear();
    await arrive(to(await answer(await toGoogle(fx.storeB.subdomain))), fx.storeB.subdomain);
    const there = (await signedIn(fx.storeB.id))!;
    expect(there.id).not.toBe(me.id);
    expect(await signedIn()).toBeNull();

    // Google knows them by number: a new email at Google opens the same account.
    cookieJar.clear();
    await arrive(to(await answer(await toGoogle(), { email: email("new-address") })));
    expect((await signedIn())!.id).toBe(me.id);
    expect(await prisma.customerIdentity.count({ where: { providerSubject: "g-1" } })).toBe(2);
  });

  it("the code works once, in the same browser, on the same shop", async () => {
    const back = to(await answer(await toGoogle()));
    const browser = new Map(cookieJar);
    cookieJar.clear();
    expect(to(await arrive(back)).searchParams.get("google")).toBe("failed"); // sent to somebody else
    expect(await signedIn()).toBeNull();
    for (const [k, v] of browser) cookieJar.set(k, v);
    expect(to(await arrive(back)).searchParams.get("google")).toBe("failed"); // used already
    expect(await signedIn()).toBeNull();

    const other = to(await answer(await toGoogle()));
    expect(to(await arrive(new URL(other.pathname + other.search, getStorefrontUrl(fx.storeB.subdomain)), fx.storeB.subdomain)).searchParams.get("google")).toBe("failed");
    expect(await signedIn(fx.storeB.id)).toBeNull();
  });

  it("refuses made-up, old and foreign requests", async () => {
    expect((await start(req("http://localhost:3000/google/start?r=nonsense"))).status).toBe(400);
    expect((await callback(req("http://localhost:3000/google/callback?code=x&state=nonsense"))).status).toBe(400);
    const q = await toGoogle();
    expect((await start(req(`http://localhost:3000/google/start?r=${encodeURIComponent(q.get("state")!)}`))).status).toBe(400); // a seal of another step
    const mine = new Map(cookieJar);
    cookieJar.clear(); // the callback in a browser that never left for Google
    expect(to(await answer(q)).searchParams.get("google")).toBe("failed");
    expect(asked).toHaveLength(0);
    for (const [k, v] of mine) cookieJar.set(k, v);
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
    expect((await answer(q)).status).toBe(400);
    vi.useRealTimers();
    for (const wrong of [{ aud: "another-app" }, { nonce: "other" }, { iss: "https://evil.test" }, { exp: 1 }]) {
      cookieJar.clear();
      expect(to(await answer(await toGoogle(), { sub: "g-evil", email: email("evil"), ...wrong })).searchParams.get("google"), JSON.stringify(wrong)).toBe("failed");
    }
    expect(await prisma.customer.count({ where: { email: email("evil") } })).toBe(0);
  });

  it("never links an email Google has not confirmed, nor opens a blocked account", async () => {
    await prisma.customer.create({ data: { storeId: fx.storeA.id, email: email("victim"), emailNormalized: email("victim"), hasAccount: true, passwordHash: "x", emailVerifiedAt: new Date() } });
    expect(to(await answer(await toGoogle(), { sub: "g-2", email: email("victim"), email_verified: false })).searchParams.get("google")).toBe("email");
    expect(await prisma.customerIdentity.count({ where: { providerSubject: "g-2" } })).toBe(0);
    await prisma.customer.updateMany({ where: { storeId: fx.storeA.id, email: email("asha") }, data: { status: "BLOCKED" } });
    cookieJar.clear();
    expect(to(await answer(await toGoogle())).searchParams.get("google")).toBe("failed");
  });

  it("a store can use its own Google client: checked, encrypted, only for itself, and customers keep their account", async () => {
    const [a, b] = [fx.storeA.id, fx.storeB.id];
    session.id = fx.storeA.ownerId;
    const own = { clientId: "42-own.apps.googleusercontent.com", clientSecret: "GOCSPX-own-very-secret" };
    const google = { token: "invalid_client", page: "https://accounts.google.com/v3/signin" };
    const signIn = globalThis.fetch;
    const real: string[] = [];
    vi.stubGlobal("fetch", async (url: string | URL, init?: { body: URLSearchParams }) => {
      if (init?.body?.get("code") === "shopit-check") {
        real.push(init.body.get("redirect_uri")!);
        return Response.json({ error: google.token }, { status: 400 });
      }
      if (String(url).startsWith("https://accounts.google.com/")) return Object.defineProperty(new Response("page"), "url", { value: google.page });
      return signIn(url as string, init as never);
    });
    const row = () => prisma.merchantIntegration.findUniqueOrThrow({ where: { storeId_provider: { storeId: a, provider: GOOGLE_SIGNIN } } });

    await prisma.customer.updateMany({ where: { storeId: a, email: email("asha") }, data: { status: "ACTIVE" } });
    await arrive(to(await answer(await toGoogle())));
    const before = (await signedIn())!.id;

    expect((await saveGoogleKeysAction(a, { ...own, clientId: "nonsense" })).error).toMatch(/googleusercontent/);
    expect((await saveGoogleKeysAction(a, own)).error).toMatch(/refuses these keys/);
    expect((await row()).credentialsEnc).toBe("");
    google.token = "invalid_grant";
    google.page = "https://accounts.google.com/signin/oauth/error?redirect_uri_mismatch";
    expect((await saveGoogleKeysAction(a, own)).error).toContain("http://localhost:3000/google/callback");
    expect((await row()).isEnabled).toBe(false); // no button that leads to an error
    expect((await saveGoogleSignInAction(a, true)).error).toMatch(/Authorized redirect URIs/);
    google.page = "https://accounts.google.com/v3/signin";
    expect(await saveGoogleSignInAction(a, true)).toMatchObject({ error: null });
    expect(new Set(real)).toEqual(new Set(["http://localhost:3000/google/callback"]));
    expect(JSON.stringify(await row())).not.toMatch(/GOCSPX|42-own/);

    // Works also when Shopit has no client of its own; the same person is the same customer.
    vi.stubEnv("AUTH_GOOGLE_ID", "");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "");
    cookieJar.clear();
    const q = await toGoogle();
    expect(q.get("client_id")).toBe(own.clientId);
    await arrive(to(await answer(q, { aud: own.clientId })));
    expect([asked.at(-1)!.get("client_id"), asked.at(-1)!.get("client_secret")]).toEqual([own.clientId, own.clientSecret]);
    expect((await signedIn())!.id).toBe(before);
    // An answer made for another client is worth nothing, and the other store has no keys.
    cookieJar.clear();
    expect(to(await answer(await toGoogle(), { aud: "client-1" })).searchParams.get("google")).toBe("failed");
    visitStore(fx.storeB.subdomain);
    expect((await leave(req(`${getStorefrontUrl(fx.storeB.subdomain)}/account/google`), at(fx.storeB.subdomain))).status).toBe(404);
    await expect(saveGoogleKeysAction(b, own)).rejects.toThrow("NEXT_NOT_FOUND");

    expect(await removeGoogleKeysAction(a)).toMatchObject({ error: null });
    expect(await row()).toMatchObject({ credentialsEnc: "", isEnabled: false });
    expect((await saveGoogleSignInAction(a, true)).error).toMatch(/Enter your Google/);
    await prisma.merchantIntegration.updateMany({ where: { storeId: a, provider: GOOGLE_SIGNIN }, data: { isEnabled: true } });
  });

  it("goes only to pages of the shop, only from its main address, and only when switched on", async () => {
    const back = to(await answer(await toGoogle(undefined, "https://evil.test/x"), { sub: "g-3", email: email("ravi") }));
    expect(to(await arrive(back)).href).toBe(`${getStorefrontUrl(fx.storeA.subdomain)}/account`);
    const elsewhere = await leave(req("http://old-name.localhost:3000/account/google"), at(fx.storeA.subdomain));
    expect(to(elsewhere).href).toMatch(new RegExp(`^${getStorefrontUrl(fx.storeA.subdomain)}/account/login`));
    await prisma.merchantIntegration.updateMany({ where: { storeId: fx.storeA.id, provider: GOOGLE_SIGNIN }, data: { isEnabled: false } });
    expect((await leave(req(`${getStorefrontUrl(fx.storeA.subdomain)}/account/google`), at(fx.storeA.subdomain))).status).toBe(404);
  });
});
