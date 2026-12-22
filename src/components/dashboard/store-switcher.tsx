"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";
import { getRoleLabel, type StoreRoleType } from "@/lib/rbac";

export type StoreSwitcherOption = {
  storeId: string;
  storeName: string;
  role: StoreRoleType;
};

export function StoreSwitcher({
  currentStoreId,
  options,
}: {
  currentStoreId: string;
  options: StoreSwitcherOption[];
}) {
  const router = useRouter();

  if (options.length <= 1) return null;

  return (
    <div className="mb-3">
      <label htmlFor="store-switcher" className="sr-only">
        Switch store
      </label>
      <Select
        id="store-switcher"
        value={currentStoreId}
        onChange={(e) => {
          router.push(`/dashboard/stores/${e.target.value}`);
        }}
        className="py-1.5 text-xs font-semibold"
      >
        {options.map((opt) => (
          <option key={opt.storeId} value={opt.storeId}>
            {opt.storeName} ({getRoleLabel(opt.role)})
          </option>
        ))}
      </Select>
    </div>
  );
}
