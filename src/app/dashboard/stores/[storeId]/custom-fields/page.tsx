import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { CustomFieldBuilderForm } from "@/components/dashboard/custom-field-builder-form";
import { HighlightToggle, SpecSets } from "@/components/dashboard/spec-sets";
import { DeleteCustomFieldButton } from "@/components/dashboard/delete-custom-field-button";

export default async function CustomFieldsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view custom fields" />;
  }
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");

  const [definitions, categories] = await Promise.all([
    prisma.customFieldDefinition.findMany({ where: { storeId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.category.findMany({ where: { storeId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const productFields = definitions.filter((d) => d.scope === "PRODUCT");
  const groups = [...new Set(productFields.map((d) => d.groupName || "General"))];
  const storeFields = definitions.filter((d) => d.scope === "STORE");

  return (
    <div className="max-w-2xl space-y-10">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Custom fields</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Details of your products, such as material, memory or diet. Shoppers see them on the product page, filter by lists and compare products with them.
        </p>
      </div>

      <section>
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Product fields</h2>
        {canWrite && <SpecSets storeId={storeId} categories={categories} first={ctx.store.template.key} />}
        {groups.map((group) => (
          <div key={group} className="mb-5">
            {(groups.length > 1 || group !== "General") && <h3 className="mb-2 text-sm font-semibold">{group}</h3>}
            <ul className="space-y-2">
              {productFields.filter((d) => (d.groupName || "General") === group).map((def) => (
                <li key={def.id} className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm">
                  <span>
                    <span className="font-semibold text-neutral-900">{def.label}</span>{" "}
                    <span className="text-neutral-600">
                      {[def.unit, def.fieldType === "SELECT" ? `one of ${def.options.length}, filter in the shop` : def.fieldType.toLowerCase().replace("_", " "), def.required && "required", def.categoryIds.length > 0 && `only for ${def.categoryIds.map((id) => categories.find((c) => c.id === id)?.name ?? "a deleted category").join(", ")}`].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  {canWrite && <span className="flex items-center gap-4"><HighlightToggle storeId={storeId} id={def.id} label={def.label} on={def.isHighlight} /><DeleteCustomFieldButton storeId={storeId} definitionId={def.id} /></span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {canWrite && <CustomFieldBuilderForm storeId={storeId} scope="PRODUCT" groups={groups} categories={categories} />}
      </section>

      <section>
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Store fields</h2>
        {storeFields.length > 0 && (
          <ul className="mb-4 space-y-2">
            {storeFields.map((def) => (
              <li
                key={def.id}
                className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
              >
                <span>
                  <span className="font-semibold text-neutral-900">{def.label}</span>{" "}
                  <span className="text-neutral-400">
                    ({def.fieldType.toLowerCase().replace("_", " ")}
                    {def.required ? ", required" : ""})
                  </span>
                </span>
                {canWrite && <DeleteCustomFieldButton storeId={storeId} definitionId={def.id} />}
              </li>
            ))}
          </ul>
        )}
        {canWrite && <CustomFieldBuilderForm storeId={storeId} scope="STORE" />}
      </section>
    </div>
  );
}
