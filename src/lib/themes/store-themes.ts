import { unstable_cache } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { DEFAULT_THEME, parseStoreTheme, type StoreTheme as LegacyTheme } from "@/lib/theme";
import { readableOn } from "@/templates/core/colors";
import type { TemplateManifest, ThemeDocument } from "@/templates/core/define";
import { checkDocument, readDocument, type ThemeProblem } from "@/templates/core/document";
import { outsideUrl, type LinkValue } from "@/templates/core/settings";
import { getManifest } from "@/templates/registry";

/**
 * The only code that writes StoreTheme and ThemeVersion (ADR-012). Shoppers see PUBLISHED; the team
 * edits DRAFT. Publishing, discarding and restoring copy one row, so a shop is never half changed.
 */
type Tx = Prisma.TransactionClient;

const KEPT_VERSIONS = 30;
const MAX_LABELLED = 20;

export const themeTag = (storeId: string) => `store:${storeId}:theme`;

export class ThemeError extends Error {
  constructor(
    readonly code: "CONFLICT" | "VALIDATION_FAILED" | "INVALID_STATE" | "NOT_FOUND",
    message: string,
    readonly problems: ThemeProblem[] = [],
    /** For a conflict: the state that is saved now. */
    readonly revision?: number
  ) {
    super(message);
  }
}

function manifestOrFail(templateKey: string): TemplateManifest {
  const manifest = getManifest(templateKey);
  if (!manifest) throw new ThemeError("INVALID_STATE", "This template cannot be edited in sections.");
  return manifest;
}

const asJson = (document: ThemeDocument) => document as unknown as Prisma.InputJsonValue;

// ---------- From the old five fields to a document ----------

export type LegacyLook = {
  theme: LegacyTheme;
  announcementEnabled: boolean;
  announcementText: string | null;
  announcementLink: string | null;
};
type LegacyMedia = { logoId: string | null; heroId: string | null };

function announcementLinkValue(raw: string | null, ids: { pages: Map<string, string>; products: Map<string, string> }): LinkValue | null {
  if (!raw) return null;
  if (outsideUrl.safeParse(raw).success) return { kind: "url", url: raw };
  const [, section, slug] = raw.match(/^\/(pages|products)\/([^/?#]+)/) ?? [];
  const id = section === "pages" ? ids.pages.get(slug) : section === "products" ? ids.products.get(slug) : undefined;
  if (id) return section === "pages" ? { kind: "page", id } : { kind: "product", id };
  return raw === "/contact" ? { kind: "contact" } : raw === "/" ? { kind: "home" } : { kind: "all_products" };
}

/** Writes logo, colours, first slide and announcement into a document. Everything else stays. */
export function applyLegacyLook(document: ThemeDocument, look: LegacyLook, media: LegacyMedia, link: LinkValue | null): ThemeDocument {
  const next = structuredClone(document);
  const { theme } = look;
  Object.assign(next.settings.colors, { primary: theme.primaryColor.toLowerCase(), primaryText: readableOn(theme.primaryColor) });
  next.settings.brand.logo = media.logoId ? { mediaId: media.logoId, alt: "" } : null;

  const hero = Object.values(next.templates.home.sections).find((s) => s.type === "hero_slider");
  const slide = hero?.blocks?.[hero.blockOrder?.[0] ?? ""];
  if (slide) {
    Object.assign(slide.settings, { heading: theme.heroHeadline, subheading: theme.heroSubtext.slice(0, 160) });
    if (!slide.settings.desktopImage && media.heroId) slide.settings.desktopImage = { mediaId: media.heroId, alt: "" };
  }

  // Templates that open with one large picture keep the words in the section itself.
  const opening = hero ? undefined : Object.values(next.templates.home.sections).find((s) => "heading" in s.settings && "image" in s.settings);
  if (opening) {
    Object.assign(opening.settings, { heading: theme.heroHeadline.slice(0, 60), text: theme.heroSubtext.slice(0, 160) });
    if (!opening.settings.image && media.heroId) opening.settings.image = { mediaId: media.heroId, alt: "" };
  }

  const bar = Object.values(next.groups.header.sections).find((s) => s.type === "announcement_bar");
  if (bar) {
    if (look.announcementEnabled) delete bar.disabled;
    else bar.disabled = true;
    const message = bar.blocks?.[bar.blockOrder?.[0] ?? ""];
    if (message) Object.assign(message.settings, { text: (look.announcementText ?? "").slice(0, 120), link });
  }
  return next;
}

type LegacyStore = { id: string; theme: unknown } & Omit<LegacyLook, "theme">;

/** The photo the old template showed: the first photo of the newest product. */
async function legacyParts(db: Tx, store: LegacyStore, theme: LegacyTheme): Promise<{ media: LegacyMedia; link: LinkValue | null }> {
  const [logo, hero, pages, products] = await Promise.all([
    theme.logoUrl ? db.mediaAsset.findFirst({ where: { storeId: store.id, url: theme.logoUrl }, select: { id: true } }) : null,
    db.productMedia.findFirst({
      where: { storeId: store.id, position: 0, product: { status: "ACTIVE", isActive: true, deletedAt: null } },
      orderBy: { product: { createdAt: "desc" } },
      select: { mediaId: true },
    }),
    store.announcementLink?.startsWith("/pages/") ? db.page.findMany({ where: { storeId: store.id }, select: { id: true, slug: true } }) : [],
    store.announcementLink?.startsWith("/products/") ? db.product.findMany({ where: { storeId: store.id, deletedAt: null }, select: { id: true, slug: true } }) : [],
  ]);
  const ids = { pages: new Map(pages.map((p) => [p.slug, p.id])), products: new Map(products.map((p) => [p.slug, p.id])) };
  return { media: { logoId: logo?.id ?? null, heroId: hero?.mediaId ?? null }, link: announcementLinkValue(store.announcementLink, ids) };
}

async function documentFromLegacy(db: Tx, manifest: TemplateManifest, store: LegacyStore): Promise<ThemeDocument> {
  const theme = parseStoreTheme(store.theme);
  const preset = manifest.preset();
  // A store that never touched the old customiser gets the design of the template as it is.
  const first = parseStoreTheme((await db.template.findUnique({ where: { key: manifest.key }, select: { defaultTheme: true } }))?.defaultTheme);
  if ([DEFAULT_THEME, first].some((untouched) => JSON.stringify(theme) === JSON.stringify(untouched)) && !store.announcementEnabled) return preset;
  const { media, link } = await legacyParts(db, store, theme);
  return applyLegacyLook(preset, { ...store, theme }, media, link);
}

const LEGACY_FIELDS = { id: true, theme: true, announcementEnabled: true, announcementText: true, announcementLink: true } as const;

/** Creates the two documents of a store when they do not exist yet. Safe to call at any time. */
export async function ensureStoreThemeTx(tx: Tx, storeId: string, templateKey: string): Promise<void> {
  const manifest = getManifest(templateKey);
  if (!manifest) return;
  if ((await tx.storeTheme.count({ where: { storeId, templateKey } })) === 2) return;
  const store = await tx.store.findUniqueOrThrow({ where: { id: storeId }, select: LEGACY_FIELDS });

  // A new store: a "logo" from the old wizard may be an address without a record in the library.
  const { logoUrl } = parseStoreTheme(store.theme);
  if (logoUrl && !(await tx.mediaAsset.findFirst({ where: { storeId, url: logoUrl }, select: { id: true } }))) {
    await tx.mediaAsset.create({ data: { storeId, url: logoUrl, folder: "theme" } });
  }
  const document = asJson(await documentFromLegacy(tx, manifest, store));
  const row = { storeId, templateKey, schemaVersion: manifest.schemaVersion, document };
  await tx.storeTheme.createMany({ data: [{ ...row, role: "DRAFT" }, { ...row, role: "PUBLISHED", publishedAt: new Date() }], skipDuplicates: true });
}

/** The finished design a new store starts with. Refused as soon as anybody changed or published something. */
export async function setFirstDesign(storeId: string, templateKey: string, input: ThemeDocument): Promise<boolean> {
  const manifest = manifestOrFail(templateKey);
  const { document, problems } = checkDocument(manifest, input, { publishing: true });
  if (!document) throw new ThemeError("VALIDATION_FAILED", problems[0].message, problems);
  return prisma.$transaction(async (tx) => {
    const { draft, published } = await lockTheme(tx, { storeId, templateKey, userId: "" });
    if (draft.revision !== published.revision || draft.updatedByUserId || published.updatedByUserId) return false;
    await tx.storeTheme.updateMany({ where: { storeId, templateKey }, data: { document: asJson(document), schemaVersion: manifest.schemaVersion } });
    return true;
  });
}

// ---------- Reading ----------

/** Checked once and then cached with the tag of the store; publishing empties it. Another version of the app checks again. */
const loadPublished = (storeId: string, manifest: TemplateManifest) =>
  unstable_cache(
    async () => {
      const row = await prisma.storeTheme.findUnique({ where: { storeId_templateKey_role: { storeId, templateKey: manifest.key, role: "PUBLISHED" } }, select: { document: true } });
      return row && readDocument(manifest, row.document);
    },
    ["store-theme", storeId, manifest.key, process.env.DEPLOYMENT_VERSION ?? ""],
    { tags: [themeTag(storeId)], revalidate: 300 }
  )();

/**
 * The document to render, always complete and valid. Drafts are never cached. The worker has no page
 * cache (the call would throw there), so it reads with `cached: false`.
 */
export async function getThemeDocument(storeId: string, templateKey: string, role: "DRAFT" | "PUBLISHED", { cached = true } = {}): Promise<ThemeDocument> {
  const manifest = manifestOrFail(templateKey);
  if (role === "PUBLISHED" && cached) {
    const ready = await loadPublished(storeId, manifest);
    if (ready) return ready;
  }
  const stored = (await prisma.storeTheme.findUnique({ where: { storeId_templateKey_role: { storeId, templateKey, role } }, select: { document: true } }))?.document;
  if (stored) return readDocument(manifest, stored);
  // A store from before this table existed: the same document that ensureStoreThemeTx would save.
  const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: LEGACY_FIELDS });
  return documentFromLegacy(prisma, manifest, store);
}

export async function getThemeForEditing(storeId: string, templateKey: string) {
  const manifest = manifestOrFail(templateKey);
  await prisma.$transaction((tx) => ensureStoreThemeTx(tx, storeId, templateKey));
  const rows = await prisma.storeTheme.findMany({ where: { storeId, templateKey } });
  const draft = rows.find((r) => r.role === "DRAFT")!;
  const published = rows.find((r) => r.role === "PUBLISHED")!;
  const [draftDocument, publishedDocument] = [readDocument(manifest, draft.document), readDocument(manifest, published.document)];
  return {
    document: draftDocument,
    revision: draft.revision,
    publishedAt: published.publishedAt,
    hasChanges: JSON.stringify(sorted(draftDocument)) !== JSON.stringify(sorted(publishedDocument)),
  };
}

/** PostgreSQL returns the keys of JSON in its own order; compare without order. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]));
  return value;
}

// ---------- Writing ----------

type Actor = { storeId: string; templateKey: string; userId: string };

async function lockTheme(tx: Tx, { storeId, templateKey }: Actor) {
  await ensureStoreThemeTx(tx, storeId, templateKey);
  await tx.$executeRaw`SELECT 1 FROM "StoreTheme" WHERE "storeId" = ${storeId} AND "templateKey" = ${templateKey} ORDER BY role FOR UPDATE`;
  const rows = await tx.storeTheme.findMany({ where: { storeId, templateKey } });
  return { draft: rows.find((r) => r.role === "DRAFT")!, published: rows.find((r) => r.role === "PUBLISHED")! };
}

export async function saveThemeDraft(actor: Actor, input: unknown, baseRevision: number): Promise<{ revision: number }> {
  const manifest = manifestOrFail(actor.templateKey);
  const { document, problems } = checkDocument(manifest, input);
  if (!document) throw new ThemeError("VALIDATION_FAILED", problems[0].message, problems);
  return prisma.$transaction(async (tx) => {
    const { draft } = await lockTheme(tx, actor);
    if (draft.revision !== baseRevision) throw new ThemeError("CONFLICT", "Someone else changed the design after you opened it.", [], draft.revision);
    return tx.storeTheme.update({
      where: { id: draft.id },
      data: { document: asJson(document), schemaVersion: manifest.schemaVersion, revision: { increment: 1 }, updatedByUserId: actor.userId },
      select: { revision: true },
    });
  });
}

/** Changes the draft with the old customiser form. It has no revision, so it reads and writes under the lock. */
export async function saveLegacyLook(actor: Actor, look: LegacyLook): Promise<void> {
  const manifest = manifestOrFail(actor.templateKey);
  await prisma.$transaction(async (tx) => {
    const { draft } = await lockTheme(tx, actor);
    const { storeId } = actor;
    if (look.theme.logoUrl && !(await tx.mediaAsset.findFirst({ where: { storeId, url: look.theme.logoUrl }, select: { id: true } }))) {
      await tx.mediaAsset.create({ data: { storeId, url: look.theme.logoUrl, folder: "theme" } });
    }
    const { media, link } = await legacyParts(tx, { id: storeId, ...look }, look.theme);
    const document = applyLegacyLook(readDocument(manifest, draft.document), look, media, link);
    await tx.storeTheme.update({
      where: { id: draft.id },
      data: { document: asJson(document), schemaVersion: manifest.schemaVersion, revision: { increment: 1 }, updatedByUserId: actor.userId },
    });
  });
}

/**
 * The setup wizard and the old customiser know only five fields. For a template made of sections they
 * change the same things in its document. Returns true when the shop itself changed.
 */
export async function syncLegacyLook(actor: Actor, look: LegacyLook, publish: boolean): Promise<boolean> {
  if (!getManifest(actor.templateKey)) return false;
  await saveLegacyLook(actor, look);
  if (publish) await publishTheme(actor);
  return publish;
}

/** Callers empty the cache afterwards with updateTag(themeTag(storeId)). */
export async function publishTheme(actor: Actor): Promise<{ publishedAt: Date; versionId: string }> {
  const { storeId, templateKey, userId } = actor;
  const manifest = manifestOrFail(templateKey);
  return prisma.$transaction(async (tx) => {
    const { draft, published } = await lockTheme(tx, actor);
    const { document, problems } = checkDocument(manifest, readDocument(manifest, draft.document), { publishing: true });
    if (!document) throw new ThemeError("VALIDATION_FAILED", problems[0].message, problems);

    const version = await tx.themeVersion.create({
      data: { storeId, templateKey, schemaVersion: published.schemaVersion, document: published.document as Prisma.InputJsonValue, source: "PUBLISH", createdByUserId: userId },
    });
    const publishedAt = new Date();
    await tx.storeTheme.update({
      where: { id: published.id },
      data: { document: asJson(document), schemaVersion: manifest.schemaVersion, revision: { increment: 1 }, updatedByUserId: userId, publishedAt },
    });
    const old = await tx.themeVersion.findMany({ where: { storeId, templateKey, label: null }, orderBy: { createdAt: "desc" }, skip: KEPT_VERSIONS, select: { id: true } });
    await tx.themeVersion.deleteMany({ where: { id: { in: old.map((v) => v.id) } } });
    return { publishedAt, versionId: version.id };
  });
}

type DraftState = { revision: number; document: ThemeDocument };

export async function discardThemeDraft(actor: Actor): Promise<DraftState> {
  const manifest = manifestOrFail(actor.templateKey);
  const saved = await prisma.$transaction(async (tx) => {
    const { draft, published } = await lockTheme(tx, actor);
    return tx.storeTheme.update({
      where: { id: draft.id },
      data: { document: published.document as Prisma.InputJsonValue, schemaVersion: published.schemaVersion, revision: { increment: 1 }, updatedByUserId: actor.userId },
    });
  });
  return { revision: saved.revision, document: readDocument(manifest, saved.document) };
}

export async function saveThemeVersion(actor: Actor, label: string): Promise<{ versionId: string }> {
  const { storeId, templateKey, userId } = actor;
  return prisma.$transaction(async (tx) => {
    const { draft } = await lockTheme(tx, actor);
    if ((await tx.themeVersion.count({ where: { storeId, templateKey, label: { not: null } } })) >= MAX_LABELLED) {
      throw new ThemeError("INVALID_STATE", `You can keep ${MAX_LABELLED} named versions. Delete one first.`);
    }
    const version = await tx.themeVersion.create({
      data: { storeId, templateKey, schemaVersion: draft.schemaVersion, document: draft.document as Prisma.InputJsonValue, label, source: "MANUAL", createdByUserId: userId },
    });
    return { versionId: version.id };
  });
}

/** Puts an earlier design into the draft. Shoppers see it only after publishing. */
export async function restoreThemeVersion(actor: Actor, versionId: string): Promise<DraftState> {
  const { storeId, templateKey, userId } = actor;
  const manifest = manifestOrFail(templateKey);
  const saved = await prisma.$transaction(async (tx) => {
    const { draft } = await lockTheme(tx, actor);
    const version = await tx.themeVersion.findFirst({ where: { id: versionId, storeId, templateKey } });
    if (!version) throw new ThemeError("NOT_FOUND", "This version no longer exists.");
    await tx.themeVersion.create({
      data: { storeId, templateKey, schemaVersion: draft.schemaVersion, document: draft.document as Prisma.InputJsonValue, source: "PRE_RESTORE", createdByUserId: userId },
    });
    return tx.storeTheme.update({
      where: { id: draft.id },
      data: { document: version.document as Prisma.InputJsonValue, schemaVersion: version.schemaVersion, revision: { increment: 1 }, updatedByUserId: userId },
    });
  });
  return { revision: saved.revision, document: readDocument(manifest, saved.document) };
}

export async function deleteThemeVersion({ storeId, templateKey }: Actor, versionId: string): Promise<void> {
  await prisma.themeVersion.deleteMany({ where: { id: versionId, storeId, templateKey } });
}

export async function listThemeVersions(storeId: string, templateKey: string) {
  const versions = await prisma.themeVersion.findMany({ where: { storeId, templateKey }, orderBy: { createdAt: "desc" }, select: { id: true, label: true, source: true, createdAt: true, createdByUserId: true } });
  const people = await prisma.user.findMany({ where: { id: { in: versions.flatMap((v) => v.createdByUserId ?? []) } }, select: { id: true, name: true } });
  return versions.map((v) => ({ id: v.id, label: v.label, source: v.source, createdAt: v.createdAt.toISOString(), by: people.find((p) => p.id === v.createdByUserId)?.name ?? null }));
}
export type ThemeVersionInfo = Awaited<ReturnType<typeof listThemeVersions>>[number];
