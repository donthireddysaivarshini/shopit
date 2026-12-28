import { requireUser } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { storeRootDomainWithPort } from "@/lib/hosts";
import { CreateStoreForm } from "@/components/dashboard/create-store-form";

export default async function NewStorePage() {
  await requireUser();
  const templates = await prisma.template.findMany({ orderBy: { createdAt: "asc" } });

  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold text-neutral-900">Create a new store</h1>
      <div className="rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        <CreateStoreForm templates={templates} storeRootDomain={storeRootDomainWithPort()} />
      </div>
    </div>
  );
}
