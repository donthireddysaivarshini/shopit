"use client";

import { useActionState, useState, useTransition } from "react";
import {
  savePaymentIntegrationAction,
  testPaymentIntegrationAction,
  type IntegrationFormState,
} from "@/lib/actions/integration-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type IntegrationCardData = {
  provider: "RAZORPAY" | "PHONEPE" | "CASHFREE" | "COD" | "MOCK";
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
  webhookUrl: string;
};

const initialState: IntegrationFormState = { error: null, success: null };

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
  const [copied, setCopied] = useState(false);

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-neutral-900">{item.title}</h2>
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

      {item.provider !== "COD" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs">
          <span className="font-semibold text-neutral-500">Webhook URL:</span>
          <code className="flex-1 truncate font-mono text-neutral-800">{item.webhookUrl}</code>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(item.webhookUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="font-semibold text-brand-700 hover:underline"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}

      <form action={formAction} className="mt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-5 text-sm">
          <label className="flex items-center gap-2 font-medium text-neutral-700">
            <input
              type="checkbox"
              name="isEnabled"
              defaultChecked={item.isEnabled}
              disabled={!canEdit}
              className="h-4 w-4 rounded border-neutral-300"
            />
            Enable {item.title}
          </label>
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
            <div>
              <Label htmlFor={`rzp-wh-${storeId}`}>Webhook Secret</Label>
              <Input id={`rzp-wh-${storeId}`} name="webhookSecret" type="password" placeholder="Optional" disabled={!canEdit} />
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
            <div>
              <Label htmlFor={`pp-whu-${storeId}`}>Webhook Username</Label>
              <Input id={`pp-whu-${storeId}`} name="webhookUsername" placeholder="Optional" disabled={!canEdit} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor={`pp-whp-${storeId}`}>Webhook Password</Label>
              <Input id={`pp-whp-${storeId}`} name="webhookPassword" type="password" placeholder="Optional" disabled={!canEdit} />
            </div>
          </div>
        )}

        {item.provider === "CASHFREE" && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor={`cf-app-${storeId}`}>App ID</Label>
              <Input id={`cf-app-${storeId}`} name="appId" placeholder="TEST..." disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`cf-sec-${storeId}`}>Secret Key</Label>
              <Input id={`cf-sec-${storeId}`} name="secretKey" type="password" placeholder="Leave blank to keep" disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor={`cf-wh-${storeId}`}>Webhook Secret</Label>
              <Input id={`cf-wh-${storeId}`} name="webhookSecret" type="password" placeholder="Optional" disabled={!canEdit} />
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
          {canEdit && (
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : `Save ${item.title}`}
            </Button>
          )}
          {canEdit && item.provider !== "COD" && (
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
        </div>

        {state.error && <p className="text-xs font-medium text-neutral-900">{state.error}</p>}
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
    </div>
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
