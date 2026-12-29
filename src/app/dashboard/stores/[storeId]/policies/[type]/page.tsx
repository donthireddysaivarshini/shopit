import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { TextPageForm } from "@/components/dashboard/text-page-form";
import { updatePolicyPageAction } from "@/lib/actions/page-actions";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { generateDefaultPolicies, POLICY_TYPES } from "@/lib/policy-templates";

export default async function EditPolicyPage({ params }: { params: Promise<{ storeId: string; type: string }> }) {
  const { storeId, type } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage policies" />;
  const policyType = POLICY_TYPES.find((t) => t.type.toLowerCase() === type);
  if (!policyType) notFound();
  const [policy, profile] = await Promise.all([
    prisma.policyPage.findUnique({ where: { storeId_slug: { storeId, slug: policyType.slug } } }),
    prisma.storeProfile.findUnique({ where: { storeId } }),
  ]);
  const standard = profile?.supportEmail
    ? generateDefaultPolicies({ storeName: ctx.store.name, businessLegalName: profile.businessLegalName, supportEmail: profile.supportEmail, supportPhone: profile.supportPhone, cityState: profile.stateName }).find((p) => p.type === policyType.type)
    : undefined;
  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <Link href={`/dashboard/stores/${storeId}/policies`} className="text-xs underline">All policies</Link>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-900">{policyType.name}</h1>
      </div>
      <TextPageForm
        key={policy?.updatedAt.toISOString() ?? "new"}
        kind="policy"
        standardText={standard}
        action={updatePolicyPageAction.bind(null, storeId, policyType.type)}
        saved={{ title: policy?.title ?? `${policyType.name} policy`, contentMd: policy?.contentMd ?? "", published: policy?.isPublished ?? true, seoTitle: policy?.seoTitle ?? null, seoDescription: policy?.seoDescription ?? null, updatedAt: policy?.updatedAt.toISOString() ?? null }}
      />
    </div>
  );
}
