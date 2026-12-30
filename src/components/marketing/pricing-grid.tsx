"use client";

import { useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/money";

export type PricingPlanCard = {
  id: string;
  key: string;
  name: string;
  priceInPaise: number;
  yearlyPriceInPaise?: number | null;
  features: string[];
  entitlements?: {
    maxProducts?: number | null;
    maxStaff?: number | null;
    customDomain?: boolean;
    whatsappNotifications?: boolean;
  } | null;
};

const PLAN_AUDIENCE: Record<string, string> = {
  starter: "For new sellers launching their first online shop",
  growth: "For growing brands ready for their own website name",
  pro: "For established businesses with larger teams and catalogs",
};

function formatRupeesNumber(paise: number): string {
  const rupees = Math.round(paise / 100);
  return rupees.toLocaleString("en-IN");
}

export function PricingGrid({ plans, taxNote }: { plans: PricingPlanCard[]; taxNote: string }) {
  const [annual, setAnnual] = useState(false);

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-center gap-3">
        <span className={clsx("text-sm transition-colors", !annual ? "font-medium text-black" : "text-neutral-500")}>
          Pay monthly
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={annual}
          aria-label="Toggle annual billing"
          onClick={() => setAnnual((v) => !v)}
          className={clsx(
            "relative inline-flex h-7 w-12 items-center rounded-full border transition-colors duration-200",
            annual ? "border-black bg-black" : "border-neutral-300 bg-neutral-200"
          )}
        >
          <span
            className={clsx(
              "inline-block h-5 w-5 transform rounded-full bg-white shadow-lift transition-transform duration-200",
              annual ? "translate-x-6" : "translate-x-1"
            )}
          />
        </button>
        <span className={clsx("text-sm transition-colors", annual ? "font-medium text-black" : "text-neutral-500")}>
          Pay yearly{" "}
          <span className="ml-1.5 inline-block rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-black">
            Save ~20%
          </span>
        </span>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan, i) => {
          const isPopular = plan.key === "growth" || (plans.length > 1 && i === 1);
          const yearlyTotal = plan.yearlyPriceInPaise ?? Math.round(plan.priceInPaise * 12 * 0.8);
          const monthlyEquivalent = annual ? Math.round(yearlyTotal / 12) : plan.priceInPaise;
          const audience = PLAN_AUDIENCE[plan.key] ?? "For online businesses across India";

          const limits: string[] = [];
          if (plan.entitlements?.maxProducts !== undefined) {
            limits.push(
              plan.entitlements.maxProducts === null
                ? "Unlimited products"
                : `Up to ${plan.entitlements.maxProducts} products`
            );
          }
          if (plan.entitlements?.maxStaff !== undefined) {
            limits.push(
              plan.entitlements.maxStaff === null
                ? "Unlimited staff accounts"
                : plan.entitlements.maxStaff === 1
                  ? "1 owner account"
                  : `Up to ${plan.entitlements.maxStaff} staff accounts`
            );
          }

          return (
            <div
              key={plan.id}
              className={clsx(
                "relative flex flex-col justify-between rounded-xl p-7 transition-all duration-300",
                isPopular
                  ? "border border-black bg-black text-white shadow-pop"
                  : "border border-neutral-200 bg-white text-neutral-950 hover:border-neutral-400"
              )}
            >
              {isPopular && (
                <span className="absolute -top-3 right-6 rounded-full border border-black bg-white px-3 py-0.5 text-[11px] font-medium uppercase tracking-wider text-black">
                  Recommended
                </span>
              )}

              <div>
                {/* 1. Plan Name + 2. Audience */}
                <div className="border-b pb-5" style={{ borderColor: isPopular ? "#27272a" : "#f4f4f5" }}>
                  <h3 className="text-lg font-medium tracking-tight">{plan.name}</h3>
                  <p className={clsx("mt-1.5 min-h-[2.5rem] text-xs leading-relaxed", isPopular ? "text-neutral-400" : "text-neutral-500")}>
                    {audience}
                  </p>
                </div>

                {/* 3. Currency + 4. Price + 5. Period + 6. Supporting Info */}
                <div className="py-6 border-b" style={{ borderColor: isPopular ? "#27272a" : "#f4f4f5" }}>
                  <div className="flex items-baseline gap-1.5">
                    <span className={clsx("text-lg font-normal", isPopular ? "text-neutral-400" : "text-neutral-500")}>
                      ₹
                    </span>
                    <span className="text-4xl font-light tracking-[-0.03em] tabular-nums">
                      {formatRupeesNumber(monthlyEquivalent)}
                    </span>
                    <span className={clsx("text-xs font-normal", isPopular ? "text-neutral-400" : "text-neutral-500")}>
                      / month
                    </span>
                  </div>
                  <p className={clsx("mt-2 text-xs", isPopular ? "text-neutral-400" : "text-neutral-500")}>
                    {annual ? `Billed ${formatPaise(yearlyTotal)} once a year` : "Billed monthly · Cancel anytime"}
                  </p>
                  <p className={clsx("mt-1 text-[11px]", isPopular ? "text-neutral-500" : "text-neutral-400")}>
                    {taxNote} · Starts with a 14-day free trial
                  </p>
                </div>

                {/* 7. Key Limits + Feature List */}
                <div className="pt-5">
                  {limits.length > 0 && (
                    <div className="mb-4 flex flex-wrap gap-1.5">
                      {limits.map((lim) => (
                        <span
                          key={lim}
                          className={clsx(
                            "rounded-md px-2 py-0.5 text-[11px] font-medium",
                            isPopular ? "bg-neutral-900 text-neutral-200 border border-neutral-800" : "bg-neutral-100 text-neutral-800"
                          )}
                        >
                          {lim}
                        </span>
                      ))}
                    </div>
                  )}
                  <ul className={clsx("space-y-2.5 text-sm", isPopular ? "text-neutral-200" : "text-neutral-700")}>
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <span className={clsx("mt-0.5 text-xs", isPopular ? "text-white" : "text-black")}>✓</span>
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 8. CTA */}
              <Link href="/signup" className="mt-8 block">
                <Button
                  variant={isPopular ? "inverted" : "primary"}
                  className="w-full py-2.5 text-sm font-medium"
                >
                  Start 14-day free trial ↗
                </Button>
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
