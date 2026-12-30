import { requireUser } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { loadDemoUrls } from "@/lib/demo-links";
import { inTemplateOrder } from "@/lib/demo-stores";
import { storeRootDomainWithPort } from "@/lib/hosts";
import { CreateStoreForm } from "@/components/dashboard/create-store-form";

export default async function NewStorePage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  await requireUser();
  const { template } = await searchParams;
  const [templates, demoUrls] = await Promise.all([prisma.template.findMany({ where: { isEnabled: true }, orderBy: { createdAt: "asc" } }), loadDemoUrls()]);

  return (
    <div className="max-w-4xl">
      <h1 className="mb-6 text-2xl font-semibold text-neutral-900">Create a new store</h1>
      <div className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <CreateStoreForm templates={inTemplateOrder(templates)} demoUrls={demoUrls} initialTemplateKey={template} storeRootDomain={storeRootDomainWithPort()} />
      </div>
    </div>
  );
}
