"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { planProductImport, runProductImport } from "@/lib/catalog/product-import";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { getQueue, isWorkerAlive, SHOPIT_QUEUES } from "@/lib/queues";

export type CatalogActionState = { error: string | null };

const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** An import that shows no end after this time was interrupted and may be started again. */
const STUCK_AFTER_MS = 15 * 60_000;

/** Step 1: keep the file and show what it would do. Nothing in the shop changes yet. */
export async function importProductsCsvAction(storeId: string, _prevState: CatalogActionState, formData: FormData): Promise<CatalogActionState> {
  void _prevState;
  let jobId: string;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
    if (file.size > MAX_FILE_BYTES) return { error: "The file is larger than 5 MB. Split it into smaller files." };
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.includes(0)) return { error: "This is not a CSV file. In your spreadsheet program choose Save as > CSV." };

    const source = bytes.toString("utf8");
    const plan = await planProductImport(storeId, source);
    const job = await prisma.csvImportJob.create({
      data: { storeId, actorUserId: user.id, source, totalRows: plan.totalRows, failedCount: plan.issues.length },
    });
    // An older preview that nobody confirmed is replaced by this one.
    await prisma.csvImportJob.deleteMany({ where: { storeId, status: "PENDING", id: { not: job.id } } });
    jobId = job.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
  redirect(`/dashboard/stores/${storeId}/products/import?job=${jobId}`);
}

/** Step 2: the merchant has seen the preview and says yes. */
export async function startProductImportAction(storeId: string, jobId: string): Promise<CatalogActionState> {
  try {
    await requireStorePermission(storeId, "CATALOG_WRITE");
    await assertEntitlement(storeId, "create_product").catch((err) => {
      // A full plan still allows changes to existing products; new rows are reported one by one.
      if (!(err instanceof EntitlementError) || err.code !== "PRODUCT_LIMIT") throw err;
    });
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) return { error: err.message };
    throw err;
  }
  const { count } = await prisma.csvImportJob.updateMany({
    where: {
      id: jobId,
      storeId,
      source: { not: null },
      OR: [{ status: "PENDING" }, { status: "PROCESSING", createdAt: { lt: new Date(Date.now() - STUCK_AFTER_MS) } }],
    },
    data: { status: "PROCESSING" },
  });
  if (count === 0) return { error: "This import has already started." };

  const queued =
    (await isWorkerAlive()) &&
    (await getQueue(SHOPIT_QUEUES.IMPORTS)
      ?.add("catalog.import", { jobId })
      .catch(() => null));
  // Without a worker (for example on a developer's computer) this server does it after answering.
  if (!queued) after(() => runProductImport(jobId).catch((err) => console.error("[import]", jobId, err instanceof Error ? err.message : err)));
  revalidatePath(`/dashboard/stores/${storeId}/products/import`);
  return { error: null };
}
