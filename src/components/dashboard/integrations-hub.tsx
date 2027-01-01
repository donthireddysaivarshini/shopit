"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  disconnectIntegrationAction,
  savePaymentIntegrationAction,
  setPaymentMethodEnabledAction,
  setDefaultIntegrationAction,
  testPaymentIntegrationAction,
  type IntegrationFormState,
} from "@/lib/actions/integration-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type IntegrationCardData = {
  provider: "RAZORPAY" | "PHONEPE" | "COD" | "MOCK";
  title: string;
  description: string;
  isEnabled: boolean;
  isTestMode: boolean;
  credentialMask: string;
  lastTestStatus: string | null;
  lastTestError: string | null;
  settings: {
    feeInPaise?: number;
    minOrderInPaise?: number;
    maxOrderInPaise?: number;
    requireOtp?: boolean;
  };
  webhookUrl: string | null;
  lastWebhookAt: string | null;
  isConnected: boolean;
  isDefault: boolean;
  hasError: boolean;
};

const initialState: IntegrationFormState = { error: null, success: null };

/** One sentence about what customers see. "Works" is said only after the provider has accepted the keys. */
function stateText(item: IntegrationCardData): string {
  if (item.provider === "COD" || item.provider === "MOCK") return item.isEnabled ? "On. Customers see it at checkout." : "Off. Customers do not see it.";
  if (!item.isConnected) return "Not set up.";
  if (!item.isEnabled) return "Off. Customers do not see it; your keys stay saved.";
  if (item.hasError) return "On, but the keys are refused, so customers do not see it.";
  return `${item.lastTestStatus === "OK" ? "On, and the keys were accepted." : "On. The keys are not checked yet."}${item.isTestMode ? " Test mode: no real money." : ""}`;
}

function IntegrationCard({
  storeId,
  item,
  canEdit,
}: {
  storeId: string;
  item: IntegrationCardData;
  canEdit: boolean;
}) {
  const [state, formAction, saving] = useActionState(
    savePaymentIntegrationAction.bind(null, storeId, item.provider),
    initialState
  );
  const [testing, startTesting] = useTransition();
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);

  const gateway = item.provider === "RAZORPAY" || item.provider === "PHONEPE";

  return (
    <section aria-label={item.title} className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-neutral-900">{item.title}</h2>
          </div>
          <p className="mt-1 text-sm text-neutral-600">{item.description}</p>
          <p className="mt-2 text-sm"><strong>{stateText(item)}</strong>{gateway && ` ${item.isConnected ? `Keys saved (${item.credentialMask}).` : "No keys yet."}`}</p>
        </div>
        <button
          type="button" role="switch" aria-checked={item.isEnabled} aria-label={`${item.title}: ${item.isEnabled ? "on" : "off"}`} disabled={!canEdit || testing || (gateway && !item.isConnected)}
          title={gateway && !item.isConnected ? "Enter the keys first" : undefined}
          className={`relative h-8 w-14 shrink-0 rounded-full border transition-colors disabled:opacity-40 ${item.isEnabled ? "border-black bg-black" : "border-neutral-400 bg-neutral-200"}`}
          onClick={() => startTesting(async () => {
            const result = await setPaymentMethodEnabledAction(storeId, item.provider, !item.isEnabled).catch(() => ({ error: "Not saved. Check your connection." }));
            setNote(result.error);
            router.refresh();
          })}
        >
          <span aria-hidden className={`absolute top-1 h-5.5 w-5.5 rounded-full bg-white shadow transition-[left] ${item.isEnabled ? "left-7" : "left-1"}`} />
        </button>
      </div>
      {note && <p role="alert" className="mt-3 text-sm font-medium">{note}</p>}

      {item.hasError && (
        <p role="alert" className="mt-4 rounded-lg border-2 border-neutral-900 p-3 text-sm">
          <strong>Customers do not see {item.title} now.</strong> {item.lastTestError} Enter working keys and save, or switch it off. Your keys stay saved either way.
        </p>
      )}
      {(item.provider === "RAZORPAY" || item.provider === "PHONEPE") && (
        <details className="mt-4 rounded-lg border border-neutral-200 p-3 text-sm" open={!item.isConnected}>
          <summary className="cursor-pointer font-semibold">How to connect {item.title}</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-neutral-700">
            {item.provider === "RAZORPAY" ? (
              <>
                <li>In your Razorpay dashboard open Account &amp; Settings, API Keys, and make a key. Start in test mode.</li>
                <li>Paste both values below and save. We check them at once.</li>
                <li>We then show a webhook address and a secret. In Razorpay open Webhooks, add them and choose the events payment.captured, payment.failed, order.paid, refund.processed and refund.failed.</li>
                <li>Under Payment Capture choose automatic capture. Otherwise payments wait and orders are not confirmed.</li>
              </>
            ) : (
              <>
                <li>In PhonePe Business open Developer Settings and copy the Client ID, Client Secret and Client Version.</li>
                <li>Paste them below and save. We check them at once.</li>
                <li>We then show a webhook address, a user name and a password. Add them in PhonePe and choose the order and refund events.</li>
              </>
            )}
            <li>Make one test order. Then switch to live mode with your live keys.</li>
          </ol>
        </details>
      )}
      {state.webhook && (
        <div role="status" className="mt-4 space-y-2 rounded-lg border-2 border-neutral-900 p-3 text-sm">
          <p className="font-semibold">Copy this now. We show the secret only once.</p>
          <dl className="space-y-1">
            {[{ label: "Webhook address", value: state.webhook.url }, ...state.webhook.fields].map((f) => (
              <div key={f.label}><dt className="text-xs text-neutral-600">{f.label}</dt><dd className="font-mono text-xs break-all">{f.value}</dd></div>
            ))}
          </dl>
        </div>
      )}
      {item.webhookUrl && !state.webhook && (
        <p className="mt-4 text-xs break-all text-neutral-600">
          Webhook address: <code>{item.webhookUrl}</code>. {item.lastWebhookAt ? `Last message: ${item.lastWebhookAt}.` : "No message has arrived yet."}
        </p>
      )}

      <form action={formAction} className="mt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-5 text-sm">
          {item.provider !== "COD" && item.provider !== "MOCK" && (
            <label className="flex items-center gap-2 text-neutral-600">
              <select
                name="isTestMode"
                defaultValue={item.isTestMode ? "true" : "false"}
                disabled={!canEdit}
                className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="true">Test / Sandbox mode</option>
                <option value="false">Live / Production mode</option>
              </select>
            </label>
          )}
        </div>

        {item.provider === "RAZORPAY" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor={`rzp-key-${storeId}`}>Key ID</Label>
              <Input id={`rzp-key-${storeId}`} name="keyId" placeholder="rzp_test_..." disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`rzp-sec-${storeId}`}>Key Secret</Label>
              <Input id={`rzp-sec-${storeId}`} name="keySecret" type="password" placeholder="Leave blank to keep" disabled={!canEdit} />
            </div>
          </div>
        )}

        {item.provider === "PHONEPE" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`pp-cid-${storeId}`}>Client ID</Label>
              <Input id={`pp-cid-${storeId}`} name="clientId" placeholder="PhonePe v2 Client ID" disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`pp-csec-${storeId}`}>Client Secret</Label>
              <Input id={`pp-csec-${storeId}`} name="clientSecret" type="password" placeholder="Leave blank to keep" disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`pp-cver-${storeId}`}>Client Version</Label>
              <Input id={`pp-cver-${storeId}`} name="clientVersion" defaultValue="1" disabled={!canEdit} />
            </div>
          </div>
        )}

        {item.provider === "COD" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor={`cod-fee-${storeId}`}>COD Fee (₹)</Label>
              <Input
                id={`cod-fee-${storeId}`}
                name="feeRupees"
                type="number"
                min="0"
                defaultValue={Math.round((item.settings.feeInPaise ?? 0) / 100)}
                disabled={!canEdit}
              />
            </div>
            <div>
              <Label htmlFor={`cod-min-${storeId}`}>Min order (₹)</Label>
              <Input
                id={`cod-min-${storeId}`}
                name="minOrderRupees"
                type="number"
                min="0"
                defaultValue={Math.round((item.settings.minOrderInPaise ?? 0) / 100)}
                disabled={!canEdit}
              />
            </div>
            <div>
              <Label htmlFor={`cod-max-${storeId}`}>Max order (₹, 0 = none)</Label>
              <Input
                id={`cod-max-${storeId}`}
                name="maxOrderRupees"
                type="number"
                min="0"
                defaultValue={Math.round((item.settings.maxOrderInPaise ?? 0) / 100)}
                disabled={!canEdit}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {canEdit && item.provider !== "MOCK" && (
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : `Save ${item.title}`}
            </Button>
          )}
          {canEdit && item.provider !== "COD" && item.provider !== "MOCK" && (
            <Button
              type="button"
              variant="secondary"
              disabled={testing}
              onClick={() => {
                startTesting(async () => {
                  const res = await testPaymentIntegrationAction(storeId, item.provider);
                  setTestResult(res);
                });
              }}
            >
              {testing ? "Testing..." : "Test connection"}
            </Button>
          )}
          {canEdit && item.isConnected && (item.provider === "RAZORPAY" || item.provider === "PHONEPE") && (
            <>
              {!item.isDefault && <button type="button" disabled={testing} className="text-xs underline" onClick={() => startTesting(async () => {
                setNote((await setDefaultIntegrationAction(storeId, item.provider)).error);
                router.refresh();
              })}>Offer this one first</button>}
              <button type="button" disabled={testing} className="text-xs underline" onClick={() => {
                if (!confirm(`Remove the keys of ${item.title}?`)) return;
                startTesting(async () => {
                  setNote((await disconnectIntegrationAction(storeId, item.provider)).error);
                  router.refresh();
                });
              }}>Disconnect</button>
            </>
          )}
        </div>

        {canEdit && item.isConnected && item.webhookUrl && item.provider !== "MOCK" && (
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="renewWebhook" /> Make a new webhook secret when saving. The old one stops working at once.</label>
        )}
        {state.error && <p role="alert" className="text-xs font-medium text-neutral-900">{state.error}</p>}
        {state.success && <p className="text-xs font-medium text-neutral-900">{state.success}</p>}
        {testResult && (
          <p className={`text-xs font-medium ${testResult.ok ? "text-neutral-900" : "text-neutral-900"}`}>
            {testResult.message}
          </p>
        )}
        {!testResult && item.lastTestStatus && (
          <p className={`text-xs ${item.lastTestStatus === "OK" ? "text-neutral-900" : "text-neutral-900"}`}>
            Last check: {item.lastTestStatus === "OK" ? "OK" : item.lastTestError || "Failed"}
          </p>
        )}
      </form>
    </section>
  );
}

export function IntegrationsHub({
  storeId,
  items,
  canEdit,
}: {
  storeId: string;
  items: IntegrationCardData[];
  canEdit: boolean;
}) {
  return (
    <div className="space-y-5">
      {!canEdit && (
        <div className="rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3 text-xs text-neutral-900">
          Read-only view: Only the store owner can modify API keys and payment gateway settings.
        </div>
      )}
      {items.map((item) => (
        <IntegrationCard key={item.provider} storeId={storeId} item={item} canEdit={canEdit} />
      ))}
    </div>
  );
}
