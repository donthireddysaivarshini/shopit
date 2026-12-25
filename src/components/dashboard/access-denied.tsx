import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getRoleLabel, type StoreRoleType } from "@/lib/rbac";

export function AccessDenied({
  storeId,
  role,
  requiredPermissionLabel,
}: {
  storeId: string;
  role: StoreRoleType;
  requiredPermissionLabel: string;
}) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-neutral-300 bg-white p-8 text-center shadow-lift">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-neutral-50 text-neutral-900">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h1 className="text-xl font-bold text-neutral-900">Access denied (403)</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Your role (<span className="font-semibold">{getRoleLabel(role)}</span>) does not have permission to{" "}
        {requiredPermissionLabel}. Ask the store owner to update your access if needed.
      </p>
      <Link href={`/dashboard/stores/${storeId}`} className="mt-5 inline-block">
        <Button variant="secondary">Back to store overview</Button>
      </Link>
    </div>
  );
}
