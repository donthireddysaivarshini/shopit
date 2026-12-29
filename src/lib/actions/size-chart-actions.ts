"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

export type SizeChartState = { error: string | null; success?: string };

const schema = z
  .object({
    name: z.string().trim().min(1, "Give the size chart a name.").max(80, "The name can have at most 80 characters."),
    headers: z.string().default("").transform((v) => v.split(",").map((h) => h.trim()).filter(Boolean)),
    rows: z
      .string()
      .max(10_000)
      .default("")
      .transform((v) => v.split("\n").map((line) => line.split(",").map((c) => c.trim())).filter((r) => r.some(Boolean))),
    imageMediaId: z.string().default("").transform((v) => v || null),
    notes: z.string().trim().max(1000, "The notes can have at most 1000 characters.").default("").transform((v) => v || null),
  })
  .superRefine((chart, ctx) => {
    if (chart.rows.length === 0 && chart.imageMediaId) return;
    if (chart.headers.length < 2 || chart.rows.length === 0) {
      ctx.addIssue({ code: "custom", message: "Fill in at least 2 columns and 1 row, or choose a picture of the chart." });
      return;
    }
    const wrong = chart.rows.findIndex((row) => row.length !== chart.headers.length);
    if (wrong >= 0) ctx.addIssue({ code: "custom", message: `Row ${wrong + 1} has ${chart.rows[wrong].length} values, but there are ${chart.headers.length} columns.` });
  });

async function save(storeId: string, sizeChartId: string | null, formData: FormData): Promise<SizeChartState> {
  let userId: string;
  try {
    userId = (await requireStorePermission(storeId, "CATALOG_WRITE")).user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const data = parsed.data;
  if (data.imageMediaId && !(await prisma.mediaAsset.findFirst({ where: { id: data.imageMediaId, storeId }, select: { id: true } }))) {
    return { error: "This photo no longer exists in your library." };
  }
  let id = sizeChartId;
  if (id) {
    if ((await prisma.sizeChart.updateMany({ where: { id, storeId }, data })).count === 0) return { error: "This size chart no longer exists." };
  } else {
    id = (await prisma.sizeChart.create({ data: { ...data, storeId } })).id;
  }
  await logActivity({ storeId, actorUserId: userId, action: sizeChartId ? "SIZE_CHART_UPDATED" : "SIZE_CHART_CREATED", entityType: "SizeChart", entityId: id, metadata: { name: data.name } });
  revalidatePath(`/dashboard/stores/${storeId}/collections`);
  return { error: null, success: `Saved size chart "${data.name}".` };
}

export async function createSizeChartAction(storeId: string, _prev: SizeChartState, formData: FormData): Promise<SizeChartState> {
  void _prev;
  return save(storeId, null, formData);
}

export async function updateSizeChartAction(storeId: string, sizeChartId: string, _prev: SizeChartState, formData: FormData): Promise<SizeChartState> {
  void _prev;
  return save(storeId, sizeChartId, formData);
}

/** Products that used the chart simply stop showing it. */
export async function deleteSizeChartAction(storeId: string, sizeChartId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  const { count } = await prisma.sizeChart.deleteMany({ where: { id: sizeChartId, storeId } });
  if (count > 0) await logActivity({ storeId, actorUserId: user.id, action: "SIZE_CHART_DELETED", entityType: "SizeChart", entityId: sizeChartId });
  revalidatePath(`/dashboard/stores/${storeId}/collections`);
}
