"use client";

import { useActionState, useState } from "react";
import { createManualOrderAction, type OrderFormState } from "@/lib/actions/order-actions";
import { DELIVERY_STATES } from "@/lib/gstin";
import { formatPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type ManualOrderProductOption = {
  id: string;
  name: string;
  priceInPaise: number;
  variants: Array<{ id: string; label: string; priceInPaise: number }>;
};

const initialState: OrderFormState = { error: null };

export function ManualOrderForm({
  storeId,
  products,
}: {
  storeId: string;
  products: ManualOrderProductOption[];
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [state, formAction, pending] = useActionState(createManualOrderAction.bind(null, storeId), initialState);

  const selectedProduct = products.find((p) => p.id === productId);

  return (
    <form action={formAction} className="grid max-w-xl gap-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Label htmlFor="manual-product">Product</Label>
        <select
          id="manual-product"
          name="productId"
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          required
          className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        >
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({formatPaise(p.priceInPaise)})
            </option>
          ))}
        </select>
      </div>

      {selectedProduct && selectedProduct.variants.length > 0 && (
        <div className="sm:col-span-2">
          <Label htmlFor="manual-variant">Variant</Label>
          <select
            id="manual-variant"
            name="variantId"
            className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
          >
            {selectedProduct.variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} ({formatPaise(v.priceInPaise)})
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <Label htmlFor="manual-qty">Quantity</Label>
        <Input id="manual-qty" name="quantity" type="number" min="1" max="99" defaultValue="1" required />
      </div>
      <div>
        <Label htmlFor="manual-source">Order source</Label>
        <select
          id="manual-source"
          name="source"
          className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        >
          <option value="WHATSAPP">WhatsApp</option>
          <option value="MANUAL">Phone / Manual</option>
        </select>
      </div>

      <div>
        <Label htmlFor="manual-pay-method">Payment method</Label>
        <select
          id="manual-pay-method"
          name="paymentMethod"
          className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        >
          <option value="COD">COD</option>
          <option value="MANUAL">Manual / UPI</option>
        </select>
      </div>
      <div>
        <Label htmlFor="manual-pay-status">Payment status</Label>
        <select
          id="manual-pay-status"
          name="paymentStatus"
          className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        >
          <option value="PENDING">Pending</option>
          <option value="PAID">Paid</option>
        </select>
      </div>

      <div>
        <Label htmlFor="manual-name">Customer name</Label>
        <Input id="manual-name" name="customerName" required />
      </div>
      <div>
        <Label htmlFor="manual-phone">Phone</Label>
        <Input id="manual-phone" name="customerPhone" type="tel" required />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="manual-email">Email</Label>
        <Input id="manual-email" name="customerEmail" type="email" required />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="manual-address">Address line</Label>
        <Input id="manual-address" name="addressLine" required />
      </div>
      <div>
        <Label htmlFor="manual-city">City</Label>
        <Input id="manual-city" name="city" required />
      </div>
      <div>
        <Label htmlFor="manual-pincode">Pincode</Label>
        <Input id="manual-pincode" name="pincode" pattern="[0-9]{6}" maxLength={6} required />
      </div>
      <div>
        <Label htmlFor="manual-state">State</Label>
        <select id="manual-state" name="state" required defaultValue="" className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900">
          <option value="" disabled>Choose...</option>
          {DELIVERY_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
        </select>
      </div>
      <div>
        <Label htmlFor="manual-shipping">Delivery charge (₹)</Label>
        <Input id="manual-shipping" name="shippingRupees" type="number" min="0" step="0.01" defaultValue="0" />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="manual-notes">Notes (optional)</Label>
        <Input id="manual-notes" name="notes" placeholder="Ordered via WhatsApp chat" />
      </div>

      {state.error && <p className="sm:col-span-2 text-sm text-neutral-900">{state.error}</p>}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending || products.length === 0} className="w-full">
          {pending ? "Creating order..." : "Create manual order"}
        </Button>
      </div>
    </form>
  );
}
