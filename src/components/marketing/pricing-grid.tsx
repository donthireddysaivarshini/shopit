"use client";

import { useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/money";
import { liftCard } from "@/lib/design-tokens";

export type PricingPlanCard = {
  id: string;
  key: string;
  name: string;
  priceInPaise: number;
  features: string[];
};

export function PricingGrid({ plans }: { plans: PricingPlanCard[] }) {
  const [annual, setAnnual] = useState(false);

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-center gap-3">
        <span className={clsx("text-sm font-medium", !annual ? "text-neutral-900" : "text-neutral-500")}>
          Monthly
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={annual}
          aria-label="Toggle annual billing"
          onClick={() => setAnnual((v) => !v)}
          className={clsx(
            "relative inline-flex h-7 w-12 items-center rounded-full transition-colors",
            annual ? "bg-brand-600" : "bg-neutral-300"
          )}
        >
          <span
            className={clsx(
              "inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform",
              annual ? "translate-x-6" : "translate-x-1"
            )}
          />
        </button>
        <span className={clsx("text-sm font-medium", annual ? "text-neutral-900" : "text-neutral-500")}>
          Annual <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">Save 20%</span>
        </span>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan, i) => {
          const isPopular = i === plans.length - 1 || plan.key === "growth";
          const displayPaise = annual ? Math.round(plan.priceInPaise * 0.8) : plan.priceInPaise;

          return (
            <div
              key={plan.id}
              className={clsx(
                "relative flex flex-col justify-between rounded-2xl p-6",
                liftCard,
                isPopular
                  ? "bg-linear-to-br from-neutral-900 to-neutral-800 text-white shadow-pop"
                  : "border border-neutral-200 bg-white"
              )}
            >
              {isPopular && (
                <span className="absolute -top-3 right-6 rounded-full bg-linear-to-br from-brand-600 to-accent-500 px-3 py-1 text-xs font-bold text-white shadow-lift">
                  Most popular
                </span>
              )}
              <div>
                <h3 className="text-lg font-bold">{plan.name}</h3>
                <p className="mt-2 text-3xl font-extrabold">
                  {formatPaise(displayPaise)}
                  <span className={clsx("text-sm font-normal", isPopular ? "text-white/60" : "text-neutral-500")}>
                    /mo{annual ? " billed yearly" : ""}
                  </span>
                </p>
                <p className={clsx("mt-1 text-xs", isPopular ? "text-white/60" : "text-neutral-400")}>
                  + 18% GST · 14-day free trial included
                </p>
                <ul className={clsx("mt-5 space-y-2 text-sm", isPopular ? "text-white/85" : "text-neutral-600")}>
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <span className={isPopular ? "text-accent-500" : "text-brand-600"}>✓</span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link href="/signup" className="mt-6 block">
                <Button variant={isPopular ? "primary" : "secondary"} className="w-full">
                  Start free trial
                </Button>
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
