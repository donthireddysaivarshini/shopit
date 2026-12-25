"use client";

import { useActionState, useState, useTransition } from "react";
import { saveShippingIntegrationAction, testShippingIntegrationAction } from "@/lib/actions/shipping-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type ShippingIntegrationItem = {
  provider: "DELHIVERY" | "SHIPROCKET" | "SELF_SHIP" | "MOCK";
  title: string;
  description: string;
  isEnabled: boolean;
  isTestMode: boolean;
  credentialMask: string;
};

function ShippingCard({
  storeId,
  item,
  canEdit,
}: {
  storeId: string;
  item: ShippingIntegrationItem;
  canEdit: boolean;
}) {
  const [state, formAction, saving] = useActionState(saveShippingIntegrationAction.bind(null, storeId, item.provider), {
    error: null,
    success: null,
  });
  const [testing, startTesting] = useTransition();
  const [testMsg, setTestMsg] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-neutral-900">{item.title}</h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                item.isEnabled ? "bg-neutral-50 text-neutral-900" : "bg-neutral-100 text-neutral-500"
              }`}
            >
              {item.isEnabled ? "Enabled" : "Disabled"}
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500">{item.description}</p>
        </div>
        {item.credentialMask && (
          <span className="rounded-lg bg-neutral-100 px-2.5 py-1 font-mono text-xs text-neutral-600">
            {item.credentialMask}
          </span>
        )}
      </div>

      <form action={formAction} className="mt-4 space-y-3">
        <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
          <input type="checkbox" name="isEnabled" defaultChecked={item.isEnabled} disabled={!canEdit} className="h-4 w-4" />
          Enable {item.title}
        </label>

        {item.provider === "DELHIVERY" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`del-tok-${storeId}`}>API Token</Label>
              <Input id={`del-tok-${storeId}`} name="apiToken" type="password" placeholder="Leave blank to keep" disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`del-wh-${storeId}`}>Warehouse Name</Label>
              <Input id={`del-wh-${storeId}`} name="warehouseName" placeholder="Primary Warehouse" disabled={!canEdit} />
            </div>
          </div>
        )}

        {item.provider === "SHIPROCKET" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`sr-email-${storeId}`}>API User Email</Label>
              <Input id={`sr-email-${storeId}`} name="email" type="email" disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`sr-pass-${storeId}`}>API Password</Label>
              <Input id={`sr-pass-${storeId}`} name="password" type="password" disabled={!canEdit} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          {canEdit && (
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : `Save ${item.title}`}
            </Button>
          )}
          {canEdit && (
            <Button
              type="button"
              variant="secondary"
              disabled={testing}
              onClick={() =>
                startTesting(async () => {
                  const res = await testShippingIntegrationAction(storeId, item.provider);
                  setTestMsg(res);
                })
              }
            >
              {testing ? "Testing..." : "Test connection"}
            </Button>
          )}
        </div>
        {state.error && <p className="text-xs text-neutral-900">{state.error}</p>}
        {state.success && <p className="text-xs text-neutral-900">{state.success}</p>}
        {testMsg && <p className={`text-xs ${testMsg.ok ? "text-neutral-900" : "text-neutral-900"}`}>{testMsg.message}</p>}
      </form>
    </div>
  );
}

export function ShippingIntegrationsPanel({
  storeId,
  items,
  canEdit,
}: {
  storeId: string;
  items: ShippingIntegrationItem[];
  canEdit: boolean;
}) {
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold text-neutral-900">Shipping &amp; couriers</h2>
      {items.map((item) => (
        <ShippingCard key={item.provider} storeId={storeId} item={item} canEdit={canEdit} />
      ))}
    </div>
  );
}
