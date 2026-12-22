"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import type { ProductVariant } from "@/generated/prisma/client";
import { formatPaise } from "@/lib/money";
import { AddToCartForm } from "@/components/storefront/add-to-cart-form";

function getVariantOptionMap(variant: ProductVariant): Record<string, string> {
  if (
    variant.optionValues &&
    typeof variant.optionValues === "object" &&
    !Array.isArray(variant.optionValues) &&
    Object.keys(variant.optionValues as Record<string, unknown>).length > 0
  ) {
    return variant.optionValues as Record<string, string>;
  }
  return { [variant.optionName]: variant.optionValue };
}

export function VariantSelector({
  storeId,
  subdomainParam,
  productId,
  basePriceInPaise,
  variants,
}: {
  storeId: string;
  subdomainParam: string;
  productId: string;
  basePriceInPaise: number;
  variants: ProductVariant[];
}) {
  const axes = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const v of variants) {
      const ov = getVariantOptionMap(v);
      for (const [k, val] of Object.entries(ov)) {
        const list = map.get(k) ?? [];
        if (!list.includes(val)) list.push(val);
        map.set(k, list);
      }
    }
    return Array.from(map.entries()).map(([name, values]) => ({ name, values }));
  }, [variants]);

  const [selectedId, setSelectedId] = useState<string>(variants[0]?.id ?? "");

  const isMatrix = axes.length > 1;
  const currentMap = useMemo(() => {
    const found = variants.find((v) => v.id === selectedId) ?? variants[0];
    return found ? getVariantOptionMap(found) : {};
  }, [variants, selectedId]);

  function selectAxisValue(axisName: string, val: string) {
    const desired = { ...currentMap, [axisName]: val };
    const exactMatch = variants.find((v) => {
      const ov = getVariantOptionMap(v);
      return axes.every((a) => ov[a.name] === desired[a.name]);
    });
    if (exactMatch) {
      setSelectedId(exactMatch.id);
      return;
    }
    const partialMatch = variants.find((v) => getVariantOptionMap(v)[axisName] === val);
    if (partialMatch) setSelectedId(partialMatch.id);
  }

  const selected = variants.find((v) => v.id === selectedId) ?? variants[0];
  const priceInPaise =
    selected?.priceInPaise !== null && selected?.priceInPaise !== undefined
      ? selected.priceInPaise
      : basePriceInPaise + (selected?.priceAdjustmentInPaise ?? 0);

  return (
    <div>
      <p className="text-xl font-semibold" style={{ color: "var(--store-primary)" }}>
        {formatPaise(priceInPaise)}
      </p>

      {isMatrix ? (
        <div className="mt-4 space-y-3">
          {axes.map((axis) => (
            <div key={axis.name}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide opacity-60">{axis.name}</p>
              <div className="flex flex-wrap gap-2">
                {axis.values.map((val) => {
                  const active = currentMap[axis.name] === val;
                  const matchingVariant = variants.find((v) => {
                    const ov = getVariantOptionMap(v);
                    return ov[axis.name] === val && v.inventory > 0;
                  });
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={!matchingVariant}
                      onClick={() => selectAxisValue(axis.name, val)}
                      className={clsx(
                        "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-all duration-(--duration-fast) ease-out disabled:cursor-not-allowed disabled:opacity-40",
                        active
                          ? "border-transparent text-white shadow-(--store-glow)"
                          : "border-neutral-300 text-neutral-700 hover:border-neutral-400"
                      )}
                      style={active ? { background: "var(--store-primary)" } : undefined}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {variants.map((variant) => (
            <button
              key={variant.id}
              type="button"
              disabled={variant.inventory <= 0}
              onClick={() => setSelectedId(variant.id)}
              className={clsx(
                "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-all duration-(--duration-fast) ease-out disabled:cursor-not-allowed disabled:opacity-40",
                selectedId === variant.id
                  ? "border-transparent text-white shadow-(--store-glow)"
                  : "border-neutral-300 text-neutral-700 hover:border-neutral-400"
              )}
              style={selectedId === variant.id ? { background: "var(--store-primary)" } : undefined}
            >
              {variant.optionName}: {variant.optionValue}
              {variant.inventory <= 0 && " (sold out)"}
            </button>
          ))}
        </div>
      )}

      <div className="mt-6">
        <AddToCartForm
          storeId={storeId}
          subdomainParam={subdomainParam}
          productId={productId}
          variantId={selected?.id}
          maxQuantity={selected?.inventory ?? 0}
        />
      </div>
    </div>
  );
}
