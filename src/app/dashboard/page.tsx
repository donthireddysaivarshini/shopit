import Link from "next/link";
import { storefrontHostLabel } from "@/lib/storefront-url";
import { getUserStoreMemberships } from "@/lib/dal";
import { getRoleLabel, type StoreRoleType } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { fadeUpIn, liftCard } from "@/lib/design-tokens";
import clsx from "clsx";

export default async function DashboardHomePage() {
  const { memberships } = await getUserStoreMemberships();

  return (
    <div>
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-3xl font-extrabold text-neutral-900">Your stores</h1>
        <Link href="/dashboard/stores/new">
          <Button>+ New store</Button>
        </Link>
      </div>

      {memberships.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-12 text-center">
          <p className="text-neutral-500">You haven&apos;t created or joined a store yet.</p>
          <Link href="/dashboard/stores/new" className="mt-4 inline-block">
            <Button>Create your first store</Button>
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {memberships.map(({ store, role }, i) => (
            <Link
              key={store.id}
              href={`/dashboard/stores/${store.id}`}
              className={clsx(
                "rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift",
                liftCard,
                fadeUpIn
              )}
              style={{ animationDelay: `${i * 50}ms` }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-neutral-900">{store.name}</h2>
                  <p className="text-sm text-neutral-500">{storefrontHostLabel(store.subdomain)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
                    {getRoleLabel(role as StoreRoleType)}
                  </span>
                  <StatusBadge status={store.status} />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
