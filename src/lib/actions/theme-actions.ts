"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import {
  deleteThemeVersion,
  discardThemeDraft,
  ensureStoreThemeTx,
  publishTheme,
  restoreThemeVersion,
  saveThemeDraft,
  saveThemeVersion,
  ThemeError,
  themeTag,
} from "@/lib/themes/store-themes";
import type { ThemeProblem } from "@/templates/core/document";

/** Actions of the theme editor (THEME_CUSTOMIZATION_ARCHITECTURE §12). They always work on the store's current template. */
export type ThemeActionResult<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; code: ThemeError["code"] | "FORBIDDEN"; error: string; problems: ThemeProblem[]; /** For a conflict: the number of the state that is saved now. */ revision?: number };

async function run<T extends object>(storeId: string, work: (actor: { storeId: string; templateKey: string; userId: string }) => Promise<T>): Promise<ThemeActionResult<T>> {
  try {
    const { user, store } = await requireStorePermission(storeId, "THEME_WRITE");
    return { ok: true, ...(await work({ storeId, templateKey: store.template.key, userId: user.id })) };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, code: "FORBIDDEN", error: err.message, problems: [] };
    if (err instanceof ThemeError) return { ok: false, code: err.code, error: err.message, problems: err.problems, revision: err.revision };
    throw err;
  }
}

export async function saveThemeDraftAction(storeId: string, document: unknown, baseRevision: number) {
  return run(storeId, (actor) => saveThemeDraft(actor, document, z.number().int().parse(baseRevision)));
}

export async function publishThemeAction(storeId: string) {
  return run(storeId, async (actor) => {
    const { publishedAt, versionId } = await publishTheme(actor);
    updateTag(themeTag(storeId));
    await logActivity({ storeId, actorUserId: actor.userId, action: "THEME_PUBLISHED", entityType: "ThemeVersion", entityId: versionId });
    revalidatePath(`/dashboard/stores/${storeId}/customize`);
    return { publishedAt: publishedAt.toISOString(), versionId };
  });
}

export async function discardThemeDraftAction(storeId: string) {
  return run(storeId, async (actor) => {
    const result = await discardThemeDraft(actor);
    await logActivity({ storeId, actorUserId: actor.userId, action: "THEME_DRAFT_DISCARDED", entityType: "Store", entityId: storeId });
    return result;
  });
}

export async function saveThemeVersionAction(storeId: string, label: string) {
  return run(storeId, (actor) => {
    const parsed = z.string().trim().min(1).max(60).safeParse(label);
    if (!parsed.success) throw new ThemeError("INVALID_STATE", "Give the version a name of up to 60 characters.");
    return saveThemeVersion(actor, parsed.data);
  });
}

export async function restoreThemeVersionAction(storeId: string, versionId: string) {
  return run(storeId, async (actor) => {
    const result = await restoreThemeVersion(actor, String(versionId));
    await logActivity({ storeId, actorUserId: actor.userId, action: "THEME_VERSION_RESTORED", entityType: "ThemeVersion", entityId: versionId });
    return result;
  });
}

export async function deleteThemeVersionAction(storeId: string, versionId: string) {
  return run(storeId, async (actor) => {
    await deleteThemeVersion(actor, String(versionId));
    return {};
  });
}

/** Each template keeps its own design, so changing back finds everything as it was. */
export async function changeStoreTemplateAction(storeId: string, templateKey: string) {
  return run(storeId, async ({ userId }) => {
    const template = await prisma.template.findFirst({ where: { key: String(templateKey), isEnabled: true } });
    if (!template) throw new ThemeError("NOT_FOUND", "This template is not available.");
    await prisma.$transaction(async (tx) => {
      await tx.store.update({ where: { id: storeId }, data: { templateId: template.id, draftTemplateId: null } });
      await ensureStoreThemeTx(tx, storeId, template.key);
    });
    updateTag(themeTag(storeId));
    await logActivity({ storeId, actorUserId: userId, action: "TEMPLATE_CHANGED", entityType: "Store", entityId: storeId, metadata: { templateKey: template.key } });
    revalidatePath(`/dashboard/stores/${storeId}`, "layout");
    return {};
  });
}
