"use client";

import { useActionState, useState, useTransition } from "react";
import clsx from "clsx";
import {
  cancelSubscriptionAction,
  subscribeToPlanAction,
  type BillingActionState,
} from "@/lib/actions/billing-actions";
import { formatPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";

export type BillingPlanRow = {
  id: string;
  key: string;
  name: string;
  priceInPaise: number;
  yearlyPriceInPaise: number;
  features: string[];
};

export type BillingInvoiceRow = {
  id: string;
  invoiceNumber: string;
  planKey: string;
  billingCycle: string;
  subtotalInPaise: number;
  discountInPaise: number;
  gstInPaise: number;
  totalInPaise: number;
  status: string;
  issuedAt: string;
};

const initialState: BillingActionState = { error: null };

export function BillingConsole({
  storeId,
  plans,
  subscription,
  usage,
  invoices,
}: {
  storeId: string;
  plans: BillingPlanRow[];
  subscription: {
    planId: string;
    planName: string;
    status: string;
    billingCycle: string;
    trialEndsAt: string | null;
    graceEndsAt: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  usage: {
    products: number;
    maxProducts: number;
    staff: number;
    maxStaff: number;
    customDomainAllowed: boolean;
  };
  invoices: BillingInvoiceRow[];
}) {
  const [cycle, setCycle] = useState<"MONTHLY" | "YEARLY">(
    subscription?.billingCycle === "YEARLY" ? "YEARLY" : "MONTHLY"
  );
  const [couponCode, setCouponCode] = useState("");
  const [state, formAction, pending] = useActionState(
    subscribeToPlanAction.bind(null, storeId),
    initialState
  );
  const [canceling, startCancel] = useTransition();

  return (
    <div className="space-y-8">
      {/* Status & Dunning Banner */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Current Subscription</p>
            <div className="mt-1 flex items-center gap-3">
              <h2 className="text-xl font-extrabold text-neutral-900">
                {subscription?.planName ?? "No active plan"}
              </h2>
              {subscription && <StatusBadge status={subscription.status} />}
            </div>
            {subscription?.status === "TRIALING" && subscription.trialEndsAt && (
              <p className="mt-1 text-sm text-brand-700">
                14-day free trial ends on{" "}
                <span className="font-semibold">
                  {new Date(subscription.trialEndsAt).toLocaleDateString("en-IN")}
                </span>
                . Upgrade anytime to avoid interruption.
              </p>
            )}
            {subscription?.status === "PAST_DUE" && subscription.graceEndsAt && (
              <p className="mt-2 rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2 text-sm font-medium text-neutral-900">
                Payment failed. Store remains live during your 7-day grace period until{" "}
                <strong>{new Date(subscription.graceEndsAt).toLocaleDateString("en-IN")}</strong>. Please renew now.
              </p>
            )}
            {subscription?.status === "EXPIRED" && (
              <p className="mt-2 rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2 text-sm font-semibold text-neutral-900">
                Subscription expired — storefront checkout is paused until you select a plan below.
              </p>
            )}
            {subscription?.cancelAtPeriodEnd && subscription.currentPeriodEnd && (
              <p className="mt-1 text-xs text-neutral-900">
                Cancellation scheduled for end of cycle ({new Date(subscription.currentPeriodEnd).toLocaleDateString("en-IN")}).
              </p>
            )}
          </div>

          {subscription &&
            (subscription.status === "ACTIVE" || subscription.status === "TRIALING") &&
            !subscription.cancelAtPeriodEnd && (
              <Button
                type="button"
                variant="ghost"
                disabled={canceling}
                onClick={() => startCancel(() => cancelSubscriptionAction(storeId))}
                className="text-neutral-900"
              >
                {canceling ? "Canceling..." : "Cancel at cycle end"}
              </Button>
            )}
        </div>

        <div className="mt-5 grid gap-3 border-t border-neutral-100 pt-4 text-xs text-neutral-600 sm:grid-cols-3">
          <div>
            Products used: <strong className="text-neutral-900">{usage.products}</strong> /{" "}
            {usage.maxProducts >= 100000 ? "Unlimited" : usage.maxProducts}
          </div>
          <div>
            Team seats used: <strong className="text-neutral-900">{usage.staff}</strong> / {usage.maxStaff}
          </div>
          <div>
            Custom domains:{" "}
            <strong className="text-neutral-900">{usage.customDomainAllowed ? "Unlocked" : "Growth/Pro only"}</strong>
          </div>
        </div>
      </div>

      {/* Controls: Cycle Toggle & Promo Coupon */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setCycle("MONTHLY")}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs font-semibold",
              cycle === "MONTHLY" ? "bg-neutral-900 text-white" : "text-neutral-600 hover:text-neutral-900"
            )}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setCycle("YEARLY")}
            className={clsx(
              "rounded-lg px-3 py-1.5 text-xs font-semibold",
              cycle === "YEARLY" ? "bg-neutral-900 text-white" : "text-neutral-600 hover:text-neutral-900"
            )}
          >
            Yearly (Save 20%)
          </button>
        </div>

        <div className="w-full sm:w-64">
          <Label htmlFor="billing-coupon">Promo coupon (optional, try LAUNCH20)</Label>
          <Input
            id="billing-coupon"
            placeholder="LAUNCH20"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
          />
        </div>
      </div>

      {state.error && (
        <div className="rounded-xl border border-neutral-300 bg-neutral-50 p-4 text-sm text-neutral-900">{state.error}</div>
      )}

      {/* Plans Grid */}
      <div className="grid gap-5 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent =
            subscription?.status === "ACTIVE" &&
            subscription.planId === plan.id &&
            subscription.billingCycle === cycle &&
            !subscription.cancelAtPeriodEnd;
          const displayPrice =
            cycle === "YEARLY" && plan.yearlyPriceInPaise > 0 ? plan.yearlyPriceInPaise : plan.priceInPaise;

          return (
            <div
              key={plan.id}
              className={clsx(
                "flex flex-col justify-between rounded-2xl border bg-white p-6 shadow-lift",
                isCurrent ? "border-black ring-1 ring-black" : "border-neutral-200"
              )}
            >
              <div>
                <h3 className="text-lg font-bold text-neutral-900">{plan.name}</h3>
                <p className="mt-2 text-3xl font-extrabold text-neutral-900">
                  {formatPaise(displayPrice)}
                  <span className="text-sm font-normal text-neutral-500">
                    /{cycle === "YEARLY" ? "yr" : "mo"}
                  </span>
                </p>
                <p className="mt-1 text-xs text-neutral-400">+ 18% GST</p>
                <ul className="mt-4 space-y-1.5 text-sm text-neutral-600">
                  {plan.features.map((f) => (
                    <li key={f}>✓ {f}</li>
                  ))}
                </ul>
              </div>

              {isCurrent ? (
                <p className="mt-6 text-center text-sm font-semibold text-neutral-900">Current active plan</p>
              ) : (
                <form action={formAction} className="mt-6">
                  <input type="hidden" name="planId" value={plan.id} />
                  <input type="hidden" name="billingCycle" value={cycle} />
                  <input type="hidden" name="couponCode" value={couponCode} />
                  <Button type="submit" disabled={pending} className="w-full">
                    {pending ? "Preparing checkout..." : `Select ${plan.name}`}
                  </Button>
                </form>
              )}
            </div>
          );
        })}
      </div>

      {/* GST Billing Invoices */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-neutral-900">Tax invoices (18% GST)</h2>
        {invoices.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-200 p-6 text-sm text-neutral-500">
            Invoices will appear here after your first subscription payment.
          </p>
        ) : (
          <TableContainer>
            <TableHead>
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Subtotal</th>
                <th className="px-4 py-3">GST (18%)</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </TableHead>
            <TableBody>
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-neutral-900">{inv.invoiceNumber}</td>
                  <td className="px-4 py-3 text-xs text-neutral-500">
                    {new Date(inv.issuedAt).toLocaleDateString("en-IN")}
                  </td>
                  <td className="px-4 py-3 uppercase text-xs font-semibold">{inv.planKey} ({inv.billingCycle})</td>
                  <td className="px-4 py-3">{formatPaise(inv.subtotalInPaise)}</td>
                  <td className="px-4 py-3">{formatPaise(inv.gstInPaise)}</td>
                  <td className="px-4 py-3 font-semibold">{formatPaise(inv.totalInPaise)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={inv.status} />
                  </td>
                </tr>
              ))}
            </TableBody>
          </TableContainer>
        )}
      </section>
    </div>
  );
}
