import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { CustomFieldBuilderForm } from "@/components/dashboard/custom-field-builder-form";
import { DeleteCustomFieldButton } from "@/components/dashboard/delete-custom-field-button";

export default async function CustomFieldsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view custom fields" />;
  }
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");

  const definitions = await prisma.customFieldDefinition.findMany({
    where: { storeId },
    orderBy: { createdAt: "asc" },
  });
  const productFields = definitions.filter((d) => d.scope === "PRODUCT");
  const storeFields = definitions.filter((d) => d.scope === "STORE");

  return (
    <div className="max-w-2xl space-y-10">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Custom fields</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Define typed attributes for your products (e.g. Size, Roast Level) or your store (e.g. Founded Year).
        </p>
      </div>

      <section>
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Product fields</h2>
        {productFields.length > 0 && (
          <ul className="mb-4 space-y-2">
            {productFields.map((def) => (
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
        {canWrite && <CustomFieldBuilderForm storeId={storeId} scope="PRODUCT" />}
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
