import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 6: AC-EDIT-04, AC-NAV-01, AC-NAV-02, AC-PAGE-01, AC-PAGE-02. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "Owner", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`); }),
  notFound: vi.fn(() => { throw new Error("NOT_FOUND"); }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.id ? { user: session } : null)) }));

import proxy from "@/proxy";
import { addMenuItemAction, createMenuAction, deleteMenuAction, deleteMenuItemAction, reorderMenuItemsAction, updateMenuItemAction } from "@/lib/actions/menu-actions";
import { generateOnboardingPoliciesAction } from "@/lib/actions/onboarding-actions";
import { deletePageAction, updatePolicyPageAction, upsertPageAction } from "@/lib/actions/page-actions";
import { createPreviewLinkAction, revokePreviewLinksAction } from "@/lib/actions/preview-actions";
import { createSystemMenusTx, loadMenus, loadMenusForEditing } from "@/lib/navigation";
import { toSharedPreviewParam } from "@/lib/preview";
import { isValidPreviewKey, newPreviewSecret, PREVIEW_COOKIE, signPreviewKey } from "@/lib/preview-key";
import { getStoreByParam } from "@/lib/store-resolution";

const ok = { error: null };
const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(entries).forEach(([k, v]) => fd.set(k, v));
  return fd;
};

describe("Phase 6: menus, pages, policies and private previews", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let main: string;
  const menu = async () => (await loadMenus(a, ["main-menu"], "x")).get("main-menu")!;
  const savePage = (id: string | null, entries: Record<string, string>) =>
    upsertPageAction(a, id, ok, form(entries)).catch((e: Error) => (e.message.startsWith("REDIRECT") ? { error: null } : Promise.reject(e)));
  const page = (slug: string) => prisma.page.findUniqueOrThrow({ where: { storeId_slug: { storeId: a, slug } } });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("p6");
    a = fx.storeA.id;
    await prisma.$transaction((tx) => createSystemMenusTx(tx, a));
    main = (await prisma.menu.findFirstOrThrow({ where: { storeId: a, handle: "main-menu" } })).id;
  });
  beforeEach(() => {
    session.id = fx.storeA.ownerId;
    cookieJar.clear();
  });
  afterAll(() => fx.cleanup());

  it("links follow a changed address, and disappear with their target", async () => {
    const category = await prisma.category.create({ data: { storeId: a, name: "Kurtas", slug: "kurtas" } });
    expect((await addMenuItemAction(a, main, { label: "Kurtas", linkKind: "CATEGORY", linkRefId: category.id })).error).toBeNull();
    expect((await addMenuItemAction(a, main, { label: "Blog", linkKind: "URL", url: "https://blog.example", openInNewTab: true })).error).toBeNull();
    expect((await menu()).map((n) => [n.label, n.href, n.newTab])).toEqual([["Kurtas", "/category/kurtas", false], ["Blog", "https://blog.example", true]]);
    await prisma.category.update({ where: { id: category.id }, data: { slug: "kurta-sets" } });
    expect((await menu())[0].href).toBe("/category/kurta-sets");
    await prisma.category.update({ where: { id: category.id }, data: { isVisible: false } });
    expect((await menu()).map((n) => n.label)).toEqual(["Blog"]);
    const [first] = (await loadMenusForEditing(a)).find((m) => m.id === main)!.items;
    expect(first).toMatchObject({ label: "Kurtas", broken: true });
    await prisma.category.update({ where: { id: category.id }, data: { isVisible: true } });
  });

  it("nests one level, keeps the order, and refuses a wrong or old tree", async () => {
    const [kurtas, blog] = (await loadMenusForEditing(a)).find((m) => m.id === main)!.items;
    const { id: sale } = await addMenuItemAction(a, main, { label: "All", linkKind: "ALL_PRODUCTS" });
    expect((await reorderMenuItemsAction(a, main, [{ id: blog.id, children: [{ id: kurtas.id }] }, { id: sale!, children: [] }])).error).toBeNull();
    expect((await menu()).map((n) => [n.label, n.children.map((c) => c.label)])).toEqual([["Blog", ["Kurtas"]], ["All", []]]);
    for (const tree of [[{ id: blog.id, children: [] }], [{ id: blog.id, children: [{ id: kurtas.id }, { id: kurtas.id }] }, { id: "x", children: [] }]]) {
      expect((await reorderMenuItemsAction(a, main, tree)).error).toMatch(/changed while/);
    }
    // The parent goes, and so does what is below it.
    await prisma.menuItem.update({ where: { id: blog.id }, data: { linkKind: "PAGE", linkRefId: "gone", url: null } });
    expect((await menu()).map((n) => n.label)).toEqual(["All"]);
    await deleteMenuItemAction(a, blog.id);
    expect(await prisma.menuItem.count({ where: { id: kurtas.id } })).toBe(0);
  });

  it("refuses dangerous addresses, things of another store and system menus", async () => {
    const foreign = await prisma.category.create({ data: { storeId: fx.storeB.id, name: "B", slug: "b" } });
    for (const url of ["javascript:alert(1)", "//evil.example", "data:text/html,x", ""]) {
      expect((await addMenuItemAction(a, main, { label: "x", linkKind: "URL", url })).error, url).toMatch(/https/);
    }
    expect((await addMenuItemAction(a, main, { label: "x", linkKind: "CATEGORY", linkRefId: foreign.id })).error).toMatch(/can see/);
    expect((await deleteMenuAction(a, main)).error).toMatch(/cannot be deleted/);
    const extra = await createMenuAction(a, "Customer service");
    expect(extra.error).toBeNull();
    expect((await createMenuAction(a, "customer  SERVICE")).error).toMatch(/already exists/);
    session.id = fx.storeB.ownerId;
    await expect(deleteMenuAction(a, extra.id!)).rejects.toThrow("NOT_FOUND");
    expect((await updateMenuItemAction(fx.storeB.id, (await prisma.menuItem.findFirstOrThrow({ where: { storeId: a } })).id, { label: "stolen", linkKind: "HOME" })).error).toMatch(/no longer exists/);
  });

  it("pages have drafts, a menu entry, moving addresses and protection against overwriting", async () => {
    expect((await savePage(null, { title: "Our story", contentMd: "", status: "PUBLISHED" })).error).toMatch(/Write some text/);
    expect((await savePage(null, { title: "Our story", contentMd: "Hello", status: "DRAFT", addToMenuId: main })).error).toBeNull();
    const draft = await page("our-story");
    expect(draft).toMatchObject({ isPublished: false, status: "DRAFT", publishedAt: null });
    expect((await menu()).map((n) => n.label)).not.toContain("Our story");
    await savePage(draft.id, { title: "Our story", contentMd: "Hello", status: "PUBLISHED" });
    expect((await menu()).find((n) => n.label === "Our story")?.href).toBe("/pages/our-story");
    const opened = (await page("our-story")).updatedAt.toISOString();
    expect((await savePage(draft.id, { title: "Our story", slug: "about-us", contentMd: "New", status: "PUBLISHED", expectedUpdatedAt: opened })).error).toBeNull();
    expect((await savePage(draft.id, { title: "Mine", contentMd: "Old", status: "PUBLISHED", expectedUpdatedAt: opened })).error).toMatch(/Someone else/);
    expect((await menu()).find((n) => n.label === "Our story")?.href).toBe("/pages/about-us");
    expect(await prisma.slugRedirect.findFirst({ where: { storeId: a, entityType: "PAGE" } })).toMatchObject({ oldSlug: "our-story", newSlug: "about-us" });
    expect((await savePage(null, { title: "About us", contentMd: "x", status: "DRAFT" })).error).toMatch(/already uses/);
    expect((await deletePageAction(a, draft.id)).error).toBeNull();
    expect((await menu()).map((n) => n.label)).not.toContain("Our story");
  });

  it("text the merchant wrote in a policy survives the setup wizard", async () => {
    await prisma.storeProfile.upsert({ where: { storeId: a }, create: { storeId: a, supportEmail: "help@a.example" }, update: { supportEmail: "help@a.example" } });
    const wizard = () => generateOnboardingPoliciesAction(a);
    expect((await wizard()).error).toBeNull();
    expect(await prisma.policyPage.count({ where: { storeId: a, isPublished: true, isCustomised: false } })).toBe(5);
    expect((await updatePolicyPageAction(a, "SHIPPING", ok, form({ title: "How we send", contentMd: "By bicycle." }))).error).toBeNull();
    await wizard();
    expect(await prisma.policyPage.findUniqueOrThrow({ where: { storeId_slug: { storeId: a, slug: "shipping-policy" } } })).toMatchObject({ contentMd: "By bicycle.", isCustomised: true, policyType: "SHIPPING" });
    expect((await updatePolicyPageAction(a, "ANYTHING", ok, form({ title: "x" }))).error).toMatch(/Unknown/);
  });

  it("a private link shows the draft on the store's own address until it ends or is revoked", async () => {
    const visit = (path: string, cookie?: string, sub = fx.storeA.subdomain) =>
      proxy(new NextRequest(`http://${sub}.localhost:3000${path}`, { headers: { host: `${sub}.localhost:3000`, ...(cookie ? { cookie: `${PREVIEW_COOKIE}=${cookie}` } : {}) } }), {} as never);
    await prisma.store.update({ where: { id: a }, data: { status: "DRAFT" } });
    expect((await visit("/")).status).toBe(404);

    const link = await createPreviewLinkAction(a);
    if (!link.ok) throw new Error(link.error);
    const url = new URL(link.url);
    const first = await visit(url.pathname + url.search);
    expect(first.status).toBe(307);
    expect(first.headers.get("location")).toBe(`http://${fx.storeA.subdomain}.localhost:3000/`);
    expect(first.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    const key = url.searchParams.get("preview")!;

    const inside = await visit("/products", key);
    expect(inside.headers.get("x-middleware-rewrite")).toContain(`/storefront/${toSharedPreviewParam(a)}/products`);
    expect(inside.headers.get("cache-control")).toContain("no-store");
    expect(inside.headers.get("x-robots-tag")).toBe("noindex");
    session.id = "";
    visitStore(fx.storeA.subdomain);
    expect(await getStoreByParam(toSharedPreviewParam(a))).toBeNull(); // the inner address alone opens nothing
    cookieJar.set(PREVIEW_COOKIE, key);
    expect((await getStoreByParam(toSharedPreviewParam(a)))?.id).toBe(a);
    expect(await getStoreByParam(toSharedPreviewParam(fx.storeB.id))).toBeNull();

    // Not for another store, not changed, not after its end.
    expect((await visit("/", key, fx.storeB.subdomain)).headers.get("x-middleware-rewrite")).not.toContain("__shared__");
    const secret = (await prisma.store.findUniqueOrThrow({ where: { id: a } })).previewSecret!;
    const store = { id: a, previewSecret: secret };
    expect(isValidPreviewKey(key, store)).toBe(true);
    expect(isValidPreviewKey(key.replace(/\.\d{10}\./, ".9999999999."), store)).toBe(false);
    expect(isValidPreviewKey(signPreviewKey(a, secret, Date.now() - 25 * 3600_000).key, store)).toBe(false);
    expect(isValidPreviewKey(signPreviewKey(a, newPreviewSecret()).key, store)).toBe(false);
    for (const junk of ["", "x", "a.b.c.d", `${a}.9999999999.`]) expect(isValidPreviewKey(junk, store)).toBe(false);

    session.id = fx.storeA.ownerId;
    expect((await revokePreviewLinksAction(a)).error).toBeNull();
    expect((await visit("/", key)).status).toBe(404);
    expect((await visit(`/?preview=${key}`)).status).toBe(410);
    expect((await visit("/?preview=exit", key)).headers.get("set-cookie")).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/i);
  });
});
