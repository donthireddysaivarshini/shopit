"use client";

import { useActionState, useState, useTransition } from "react";
import { saveShippingIntegrationAction, type CourierFormState, testShippingIntegrationAction } from "@/lib/actions/shipping-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type ShippingIntegrationItem = {
  provider: "DELHIVERY" | "SHIPROCKET" | "SELF_SHIP" | "MOCK";
  title: string;
  description: string;
  isEnabled: boolean;
  isTestMode: boolean;
  credentialMask: string;
  pickups: string[];
  pickupLocation: string;
  webhookUrl: string | null;
  lastWebhookAt: string | null;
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
  const [state, formAction, saving] = useActionState(saveShippingIntegrationAction.bind(null, storeId, item.provider), { error: null, success: null } as CourierFormState);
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

      {item.provider === "SHIPROCKET" && (
        <details className="mt-4 rounded-lg border border-neutral-200 p-3 text-sm" open={!item.webhookUrl}>
          <summary className="cursor-pointer font-semibold">How to connect Shiprocket</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-neutral-700">
            <li>In Shiprocket open Settings, API and make an API user. Its email must be another one than your login.</li>
            <li>Enter its email and password here and save. We check them at once.</li>
            <li>We then show an address and a key. In Shiprocket open Settings, API, Webhooks and add both, the key as x-api-key. Tracking works without this step too, only slower.</li>
            <li>Shiprocket takes the price of each parcel from your Shiprocket wallet, so keep money in it.</li>
          </ol>
        </details>
      )}
      {state.webhook && (
        <dl role="status" className="mt-4 space-y-1 rounded-lg border-2 border-neutral-900 p-3 text-sm">
          <dt className="font-semibold">Copy this now. We show the key only once.</dt>
          <dd className="font-mono text-xs break-all">Address: {state.webhook.url}</dd>
          <dd className="font-mono text-xs break-all">x-api-key: {state.webhook.key}</dd>
        </dl>
      )}
      {item.webhookUrl && !state.webhook && <p className="mt-4 text-xs break-all text-neutral-600">Address for messages: <code>{item.webhookUrl}</code>. {item.lastWebhookAt ? `Last message: ${item.lastWebhookAt}.` : "No message has arrived yet."}</p>}

      <form action={formAction} className="mt-4 space-y-3">
        <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
          <input type="checkbox" name="isEnabled" defaultChecked={item.isEnabled} disabled={!canEdit} className="h-4 w-4" />
          Enable {item.title}
        </label>

        {item.provider === "SHIPROCKET" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`sr-email-${storeId}`}>API User Email</Label>
              <Input id={`sr-email-${storeId}`} name="email" type="email" disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`sr-pass-${storeId}`}>API Password</Label>
              <Input id={`sr-pass-${storeId}`} name="password" type="password" disabled={!canEdit} placeholder={item.credentialMask ? "Leave blank to keep" : ""} />
            </div>
            {item.pickups.length > 0 && (
              <div className="sm:col-span-2">
                <Label htmlFor={`sr-pick-${storeId}`}>Parcels are collected at</Label>
                <select id={`sr-pick-${storeId}`} name="pickupLocation" defaultValue={item.pickupLocation} disabled={!canEdit} className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm">
                  {!item.pickupLocation && <option value="">Main address in Shiprocket</option>}
                  {item.pickups.map((name) => <option key={name}>{name}</option>)}
                </select>
              </div>
            )}
            {item.webhookUrl && canEdit && <label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" name="renewWebhook" /> Make a new key for messages when saving. The old one stops working at once.</label>}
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
