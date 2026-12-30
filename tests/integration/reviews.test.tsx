import { rm } from "node:fs/promises";
import path from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 13: AC-REV-01 and AC-REV-02 through the real actions, the photo address and the review page. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { POST as sendPhoto } from "@/app/api/storefront/[subdomain]/review-media/route";
import ReviewPage from "@/app/storefront/[subdomain]/account/(area)/reviews/[slug]/page";
import { moderateReviewAction, removeReviewPhotoAction, replyToReviewAction, setReviewFeaturedAction, submitReviewAction, updateReviewSettingsAction } from "@/lib/actions/review-actions";
import { findProductCards } from "@/lib/catalog/product-cards";
import { loadProductPage } from "@/lib/catalog/product-page";
import { findMediaUsage } from "@/lib/media";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";
import { setShopperSessionCookie } from "@/lib/shopper-auth";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=", "base64");
const find = (node: ReactNode, name: string): Record<string, unknown> | null => {
  if (Array.isArray(node)) return node.reduce<Record<string, unknown> | null>((got, n) => got ?? find(n, name), null);
  if (!isValidElement(node)) return null;
  const { type, props } = node as ReactElement<{ children?: ReactNode }>;
  return typeof type === "function" && type.name === name ? (props as Record<string, unknown>) : find(props.children, name);
};

const text = (node: ReactNode): string => (Array.isArray(node) ? node.map(text).join("") : isValidElement(node) ? text((node as ReactElement<{ children?: ReactNode }>).props.children) : typeof node === "string" ? node : "");

describe("Reviews", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let sub: string;
  let n = 0;
  const people = { asha: "", ravi: "" };
  const inB = { customer: "", item: "" };

  const customer = async (storeId: string, email: string) => (await prisma.customer.create({ data: { storeId, email, firstName: "Asha", lastName: "Rao", emailVerifiedAt: new Date(), passwordHash: "x", hasAccount: true } })).id;
  async function bought(storeId: string, customerId: string, delivered: boolean, direction: "FORWARD" | "REVERSE" = "FORWARD") {
    n += 1;
    const product = await prisma.product.create({ data: { storeId, name: `Kurta ${n}`, slug: `kurta-${n}`, description: "d", priceInPaise: 100000, inventory: 5, publishedAt: new Date("2020-01-01") } });
    const order = await prisma.order.create({
      data: {
        storeId, customerId, orderNumber: `RV-${Date.now()}-${n}`, status: "CONFIRMED", paymentMethod: "COD", paymentStatus: "COD_PENDING", customerName: "Asha", customerEmail: "a@rev.test", customerPhone: "+919800000001", shippingAddress: {}, subtotalInPaise: 100000, totalInPaise: 100000,
        items: { create: { productId: product.id, productNameSnapshot: product.name, priceInPaiseSnapshot: 100000, quantity: 1 } },
      },
      include: { items: true },
    });
    const item = order.items[0].id;
    await prisma.shipment.create({ data: { storeId, orderId: order.id, provider: "SELF_SHIP", courierName: "India Post", awbNumber: `RV${Date.now()}${n}`, status: delivered ? "DELIVERED" : "IN_TRANSIT", direction, items: { create: { orderItemId: item, quantity: 1 } } } });
    return { item, slug: product.slug, productId: product.id };
  }
  const signIn = async (id: string) => {
    cookieJar.clear();
    if (id) await setShopperSessionCookie(await prisma.customer.findUniqueOrThrow({ where: { id } }));
  };
  const write = (orderItemId: string, over = {}) => submitReviewAction(sub, { orderItemId, rating: 4, comment: "Soft cotton, true to size.", authorName: "Asha R.", ...over });
  const photo = async (bytes = PNG) => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(bytes)], "x.png", { type: "image/png" }));
    return sendPhoto(new Request("http://x.test", { method: "POST", body }), { params: Promise.resolve({ subdomain: sub }) });
  };
  const of = (orderItemId: string) => prisma.review.findUniqueOrThrow({ where: { orderItemId }, include: { media: true } });
  const page = (slug: string, item?: string) => ReviewPage({ params: Promise.resolve({ subdomain: sub, slug }), searchParams: Promise.resolve(item ? { item } : {}) });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("rev");
    a = fx.storeA.id;
    sub = fx.storeA.subdomain;
    people.ravi = await customer(a, "ravi@rev.test");
    inB.customer = await customer(fx.storeB.id, "asha@rev.test");
    inB.item = (await bought(fx.storeB.id, inB.customer, true)).item;
  });
  beforeEach(async () => {
    resetMemoryRateLimitsForTests();
    visitStore(sub);
    session.id = fx.storeA.ownerId;
    // A buyer of their own for each test: with Redis the limits outlive a test.
    people.asha = await customer(a, `asha${(n += 1)}@rev.test`);
    await signIn(people.asha);
  });
  afterAll(async () => {
    await rm(path.join(process.cwd(), "public", "uploads", a), { recursive: true, force: true });
    await rm(path.join(process.cwd(), "public", "uploads", "stores", a), { recursive: true, force: true });
    await prisma.review.deleteMany({ where: { storeId: { in: [a, fx.storeB.id] } } });
    await prisma.order.deleteMany({ where: { storeId: { in: [a, fx.storeB.id] } } });
    await fx.cleanup();
  });

  it("only the buyer of a delivered item can review it, and only once (AC-REV-01)", async () => {
    const mine = await bought(a, people.asha, true);
    await signIn("");
    expect((await write(mine.item)).error).toMatch(/sign in/i);
    await signIn(people.ravi);
    expect((await write(mine.item)).error).toMatch(/after it was delivered/);
    await signIn(people.asha);
    expect((await write((await bought(a, people.asha, false)).item)).error).toMatch(/after it was delivered/);
    expect((await write((await bought(a, people.asha, true, "REVERSE")).item)).error).toMatch(/after it was delivered/);
    expect((await write(inB.item)).error).toMatch(/after it was delivered/);
    for (const wrong of [{ rating: 0 }, { rating: 6 }, { comment: "short" }, { authorName: " " }]) expect((await write(mine.item, wrong)).error).toBeTruthy();
    expect(await prisma.review.count({ where: { storeId: a } })).toBe(0);

    const both = await Promise.all([write(mine.item), write(mine.item)]);
    expect(both.filter((r) => r.error === null)).toHaveLength(1);
    expect(await of(mine.item)).toMatchObject({ storeId: a, productId: mine.productId, customerId: people.asha, status: "PENDING", isApproved: false, isVerifiedBuyer: true, source: "STOREFRONT" });
  });

  it("nothing shows before approval; approving, hiding and switching off change the stars (AC-REV-01, 02)", async () => {
    const { item, slug, productId } = await bought(a, people.asha, true);
    expect((await write(item, { title: "Lovely" })).message).toMatch(/once the store has approved/);
    const stars = async () => ({ page: (await loadProductPage(a, slug, 3))!.rating?.average ?? null, card: (await findProductCards(a, sub, { where: { id: productId }, take: 1 }))[0].rating?.average ?? null });
    expect(await stars()).toEqual({ page: null, card: null });
    const { id } = await of(item);
    expect(await moderateReviewAction(a, id, "APPROVED")).toEqual({ error: null });
    expect(await stars()).toEqual({ page: 4, card: 4 });
    await setReviewFeaturedAction(a, id, true);
    await moderateReviewAction(a, id, "REJECTED");
    expect(await stars()).toEqual({ page: null, card: null });
    expect(await of(item)).toMatchObject({ isFeatured: false, rating: 4, comment: "Soft cotton, true to size." });
    await moderateReviewAction(a, id, "APPROVED");
    await updateReviewSettingsAction(a, { enabled: false, requireApproval: true, allowPhotos: true });
    expect(await stars()).toEqual({ page: null, card: null });
    await expect(page(slug)).rejects.toThrow("NOT_FOUND");
    expect((await write((await bought(a, people.asha, true)).item)).error).toMatch(/does not take reviews/);
    await updateReviewSettingsAction(a, { enabled: true, requireApproval: false, allowPhotos: true });
    const next = await bought(a, people.asha, true);
    expect((await write(next.item)).message).toMatch(/now live/);
    expect((await of(next.item)).status).toBe("APPROVED");
    await updateReviewSettingsAction(a, { enabled: true, requireApproval: true, allowPhotos: true });
  });

  it("the merchant hears about it, answers, and staff of another store can do nothing", async () => {
    const { item } = await bought(a, people.asha, true);
    await write(item);
    const { id } = await of(item);
    const mail = await prisma.notificationLog.findMany({ where: { storeId: a, eventType: "MERCHANT_REVIEW" } });
    expect(mail.some((m) => m.dedupeKey?.includes(id))).toBe(true);
    expect(await replyToReviewAction(a, id, " Thank you! ")).toEqual({ error: null });
    expect(await of(item)).toMatchObject({ merchantReply: "Thank you!", merchantRepliedAt: expect.any(Date) });
    await replyToReviewAction(a, id, "");
    expect(await of(item)).toMatchObject({ merchantReply: null, merchantRepliedAt: null });

    session.id = fx.storeB.ownerId;
    expect((await moderateReviewAction(fx.storeB.id, id, "APPROVED")).error).toBe("Review not found.");
    for (const attempt of [() => moderateReviewAction(a, id, "APPROVED"), () => replyToReviewAction(a, id, "x"), () => updateReviewSettingsAction(a, { enabled: false, requireApproval: false, allowPhotos: false })]) {
      expect(await attempt().then((r) => r.error, (e: Error) => e.message)).toBeTruthy();
    }
    expect(await of(item)).toMatchObject({ status: "PENDING", merchantReply: null });
  });

  it("photos: signed-in customers only, real pictures only, each used once, and the merchant can remove one", async () => {
    const { item } = await bought(a, people.asha, true);
    await signIn("");
    expect((await photo()).status).toBe(401);
    await signIn(people.asha);
    expect((await photo(Buffer.from("<script>"))).status).toBe(400);
    const sent = await photo();
    expect(sent.status).toBe(201);
    const { mediaId } = (await sent.json()) as { mediaId: string };
    const foreign = await prisma.mediaAsset.create({ data: { storeId: fx.storeB.id, url: "/x.webp", storageKey: `x-${mediaId}`, folder: "reviews", mimeType: "image/webp" } });
    expect((await write(item, { photoMediaIds: [foreign.id] })).error).toMatch(/photo could not be found/i);
    expect((await write(item, { photoMediaIds: [mediaId] })).error).toBeNull();
    expect((await write((await bought(a, people.asha, true)).item, { photoMediaIds: [mediaId] })).error).toMatch(/photo could not be found/i);
    const { id } = await of(item);
    expect(JSON.stringify(await findMediaUsage(a, await prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })))).toContain("Review by");
    expect(await removeReviewPhotoAction(a, id, mediaId)).toEqual({ error: null });
    expect((await of(item)).media).toEqual([]);
    await updateReviewSettingsAction(a, { enabled: true, requireApproval: true, allowPhotos: false });
    expect((await photo()).status).toBe(403);
    await updateReviewSettingsAction(a, { enabled: true, requireApproval: true, allowPhotos: true });
  });

  it("a big order can be reviewed in one go, a flood cannot", async () => {
    const { item } = await bought(a, people.asha, true);
    for (let i = 0; i < 19; i += 1) expect((await write("nothing")).error).toMatch(/after it was delivered/);
    expect((await write(item)).error).toBeNull();
    expect((await write("nothing")).error).toMatch(/Too many attempts/);
  });

  it("the page asks visitors to sign in, shows the form for the chosen item, or says why not", async () => {
    const { item, slug } = await bought(a, people.asha, true);
    await signIn("");
    await expect(page(slug, item)).rejects.toThrow(`returnTo=${encodeURIComponent(`/account/reviews/${slug}?item=${item}`)}`);
    await signIn(people.asha);
    expect(find(await page(slug, item), "ReviewForm")).toMatchObject({ orderItemId: item, name: "Asha R.", allowPhotos: true });
    await write(item);
    // What the shopper reads right after sending.
    expect(find(await page(slug), "ReviewForm")).toBeNull();
    expect(text(await page(slug))).toContain("once the store has approved it");
    await prisma.review.update({ where: { orderItemId: item }, data: { status: "APPROVED" } });
    expect(text(await page(slug))).toContain("now live");
    await signIn(people.ravi);
    expect(text(await page(slug))).toContain("Only customers who bought");
  });
});
