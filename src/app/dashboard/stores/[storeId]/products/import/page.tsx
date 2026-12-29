import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { ImportUploadForm, RefreshWhileRunning, StartImportButton } from "@/components/dashboard/product-import";
import { escapeCsvCell } from "@/lib/catalog";
import { IMPORT_COLUMNS, planProductImport, type ImportIssue } from "@/lib/catalog/product-import";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

const SHOWN_ISSUES = 100;

const EXAMPLE = [
  { name: "Cotton Kurta", slug: "cotton-kurta", description: "Soft cotton, machine wash", status: "DRAFT", tags: "cotton, daily", option1Name: "Size", option1Value: "M", option2Name: "Color", option2Value: "Maroon", priceRupees: "999", mrpRupees: "1299", inventory: "10", sku: "KUR-M-MAR", hsnCode: "6204", gstRatePercent: "5", countryOfOrigin: "India" },
  { slug: "cotton-kurta", option1Name: "Size", option1Value: "L", option2Name: "Color", option2Value: "Maroon", priceRupees: "999", mrpRupees: "1299", inventory: "6", sku: "KUR-L-MAR" },
  { name: "Silk Scarf", slug: "silk-scarf", description: "Pure silk", status: "DRAFT", priceRupees: "499", inventory: "20", hsnCode: "6214", gstRatePercent: "5", countryOfOrigin: "India" },
];

const csvLink = (lines: string[]) => `data:text/csv;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
const exampleCsv = [
  IMPORT_COLUMNS.join(","),
  ...EXAMPLE.map((row) => IMPORT_COLUMNS.map((c) => escapeCsvCell((row as Partial<Record<string, string>>)[c])).join(",")),
];

function Issues({ issues }: { issues: ImportIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-neutral-900">{issues.length} notes</h3>
      <ul className="max-h-80 space-y-1 overflow-y-auto text-sm text-neutral-700">
        {issues.slice(0, SHOWN_ISSUES).map((issue, i) => (
          <li key={i}>
            <span className="font-semibold">Line {issue.line}:</span> {issue.message}
          </li>
        ))}
      </ul>
      <a className="text-xs underline" download="import-notes.csv" href={csvLink(["line,message", ...issues.map((i) => `${i.line},${escapeCsvCell(i.message)}`)])}>
        Download all notes
      </a>
    </div>
  );
}

export default async function ProductImportPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ job?: string }> }) {
  const [{ storeId }, { job: jobId }] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="import products" />;

  const [job, history] = await Promise.all([
    jobId ? prisma.csvImportJob.findFirst({ where: { id: jobId, storeId } }) : null,
    prisma.csvImportJob.findMany({ where: { storeId, status: { not: "PENDING" } }, orderBy: { createdAt: "desc" }, take: 10, omit: { source: true, errorRows: true } }),
  ]);
  const plan = job?.status === "PENDING" && job.source !== null ? await planProductImport(storeId, job.source) : null;
  const added = plan?.products.filter((p) => !p.existingId).length ?? 0;
  const changed = (plan?.products.length ?? 0) - added;
  const results = Array.isArray(job?.errorRows) ? (job.errorRows as ImportIssue[]) : [];

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href={`/dashboard/stores/${storeId}/products`} className="text-xs underline">
          All products
        </Link>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-900">Import products</h1>
      </div>

      {job && (
        <section aria-live="polite" className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
          {plan && (
            <>
              <h2 className="text-lg font-bold text-neutral-900">Check before importing</h2>
              <p className="text-sm text-neutral-700">
                {added} new products, {changed} products to change, {plan.issues.length} rows with a problem. Nothing has changed yet.
                {plan.issues.length > 0 && " Products with a problem are left out."}
              </p>
              <ul className="max-h-60 space-y-1 overflow-y-auto text-sm text-neutral-700">
                {plan.products.slice(0, 50).map((p) => (
                  <li key={p.slug}>
                    {p.existingId ? "Change" : "Add"}: {p.name}
                    {p.input.variants && ` (${p.input.variants.rows.length} variants)`}
                  </li>
                ))}
                {plan.products.length > 50 && <li>and {plan.products.length - 50} more</li>}
              </ul>
              <Issues issues={plan.issues} />
              {plan.products.length > 0 && <StartImportButton storeId={storeId} jobId={job.id} label={`Import ${plan.products.length} products`} />}
            </>
          )}
          {job.status === "PROCESSING" && (
            <>
              <RefreshWhileRunning />
              <h2 className="text-lg font-bold text-neutral-900">Importing...</h2>
              <p className="text-sm text-neutral-700">
                {job.createdCount + job.updatedCount} products saved so far. You can leave this page; the import goes on.
              </p>
            </>
          )}
          {(job.status === "COMPLETED" || job.status === "FAILED") && (
            <>
              <h2 className="text-lg font-bold text-neutral-900">{job.status === "COMPLETED" ? "Import finished" : "Nothing was imported"}</h2>
              <p className="text-sm text-neutral-700">
                {job.createdCount} added, {job.updatedCount} changed, {job.failedCount} not imported.
              </p>
              <Issues issues={results} />
            </>
          )}
        </section>
      )}

      <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
        <h2 className="text-lg font-bold text-neutral-900">{job ? "Another file" : "Choose a file"}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-700">
          <li>One row for each product, or one row for each size and colour with the same slug.</li>
          <li>A slug that exists already changes that product. An empty cell changes nothing.</li>
          <li>Inventory is the number of pieces you have now.</li>
          <li>Separate several photo addresses with |. The photos are copied into your store.</li>
        </ul>
        <a href={csvLink(exampleCsv)} download="products-example.csv" className="text-sm underline">
          Download an example file
        </a>
        <ImportUploadForm storeId={storeId} />
      </section>

      {history.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-bold text-neutral-900">Earlier imports</h2>
          <ul className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id}>
                <Link href={`/dashboard/stores/${storeId}/products/import?job=${h.id}`} className="underline">
                  {h.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
                </Link>{" "}
                {h.status === "PROCESSING" ? "running" : `${h.createdCount} added, ${h.updatedCount} changed, ${h.failedCount} not imported`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
