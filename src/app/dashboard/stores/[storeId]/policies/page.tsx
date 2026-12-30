import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { POLICY_TYPES } from "@/lib/policy-templates";

export default async function PoliciesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "SETTINGS_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage policies" />;
  const saved = await prisma.policyPage.findMany({ where: { storeId } });
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-neutral-900">Policies</h1>
        <p className="mt-1 text-sm text-neutral-500">Shoppers and payment companies expect all five. The standard texts are a starting point, not legal advice.</p>
      </div>
      <ul className="space-y-2">
        {POLICY_TYPES.map(({ type, slug, name }) => {
          const policy = saved.find((p) => p.slug === slug);
          return (
            <li key={type} className="flex items-center gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm">
              <span className="flex-1">
                <span className="font-semibold">{name}</span>
                <span className="block text-xs text-neutral-500">{!policy ? "Not written yet" : `${policy.isPublished ? "Published" : "Draft"}, ${policy.isCustomised ? "your own text" : "standard text"}`}</span>
              </span>
              <Link href={`/dashboard/stores/${storeId}/policies/${type.toLowerCase()}`} aria-label={`Edit ${name}`} className="text-xs underline">{policy ? "Edit" : "Write"}</Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
