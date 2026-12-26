"use client";

import { useActionState, useState } from "react";
import { checkoutAction, type CheckoutState } from "@/lib/actions/checkout-actions";
import type { CheckoutPaymentOption } from "@/lib/payments/integrations";
import { formatPaise } from "@/lib/money";
import { Input, Label } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export type SavedCheckoutAddress = {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  addressLine: string;
  city: string;
  pincode: string;
  isDefault: boolean;
};

const initialState: CheckoutState = { error: null };

export function CheckoutForm({
  storeId,
  subdomainParam,
  initialCoupon = "",
  initialCustomer = null,
  savedAddresses = [],
  paymentOptions = [],
  subtotalInPaise = 0,
  freeShippingThresholdInPaise = 99900,
  flatShippingInPaise = 0,
}: {
  storeId: string;
  subdomainParam: string;
  initialCoupon?: string;
  initialCustomer?: { name: string; email: string; phone: string } | null;
  savedAddresses?: SavedCheckoutAddress[];
  paymentOptions?: CheckoutPaymentOption[];
  subtotalInPaise?: number;
  freeShippingThresholdInPaise?: number;
  flatShippingInPaise?: number;
}) {
  const firstEligible =
    paymentOptions.find((o) => o.provider !== "COD" || o.codEligible !== false) ?? paymentOptions[0];
  const defaultAddress = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? null;

  const [selectedAddressId, setSelectedAddressId] = useState<string>(defaultAddress?.id ?? "");
  const [customerName, setCustomerName] = useState(defaultAddress?.recipientName ?? initialCustomer?.name ?? "");
  const [customerEmail, setCustomerEmail] = useState(initialCustomer?.email ?? "");
  const [customerPhone, setCustomerPhone] = useState(defaultAddress?.phone ?? initialCustomer?.phone ?? "");
  const [addressLine, setAddressLine] = useState(defaultAddress?.addressLine ?? "");
  const [city, setCity] = useState(defaultAddress?.city ?? "");
  const [pincode, setPincode] = useState(defaultAddress?.pincode ?? "");
  const [discountCode, setDiscountCode] = useState(initialCoupon);
  const [paymentMethod, setPaymentMethod] = useState(firstEligible?.provider ?? "");

  const boundAction = checkoutAction.bind(null, storeId, subdomainParam);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  const selectedOption = paymentOptions.find((o) => o.provider === paymentMethod) ?? firstEligible;
  const shippingInPaise =
    freeShippingThresholdInPaise <= 0 || subtotalInPaise >= freeShippingThresholdInPaise ? 0 : flatShippingInPaise;
  const codFeeInPaise = paymentMethod === "COD" ? selectedOption?.codFeeInPaise ?? 0 : 0;
  const estimatedTotal = subtotalInPaise + shippingInPaise + codFeeInPaise;

  const submitLabel =
    paymentMethod === "COD"
      ? "Place COD order"
      : selectedOption?.label ?? "Pay with PhonePe";

  function applySavedAddress(addr: SavedCheckoutAddress) {
    setSelectedAddressId(addr.id);
    setCustomerName(addr.recipientName);
    setCustomerPhone(addr.phone);
    setAddressLine(addr.addressLine);
    setCity(addr.city);
    setPincode(addr.pincode);
  }

  return (
    <form action={formAction} className="grid max-w-lg gap-4">
      <input type="hidden" name="paymentMethod" value={paymentMethod} />

      {savedAddresses.length > 0 && (
        <div className="space-y-2 rounded-xl border border-current/15 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide opacity-70">Saved addresses</p>
          <div className="space-y-2">
            {savedAddresses.map((addr) => (
              <button
                key={addr.id}
                type="button"
                onClick={() => applySavedAddress(addr)}
                className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition ${
                  selectedAddressId === addr.id
                    ? "border-brand-600 bg-brand-50 text-neutral-900"
                    : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400"
                }`}
              >
                <span className="font-semibold">{addr.label}</span> — {addr.recipientName}, {addr.addressLine},{" "}
                {addr.city} ({addr.pincode})
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <Label htmlFor="customerName">Full name</Label>
        <Input
          id="customerName"
          name="customerName"
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          required
          className="bg-white text-neutral-900"
        />
      </div>
      <div>
        <Label htmlFor="customerEmail">Email</Label>
        <Input
          id="customerEmail"
          name="customerEmail"
          type="email"
          value={customerEmail}
          onChange={(e) => setCustomerEmail(e.target.value)}
          required
          className="bg-white text-neutral-900"
        />
      </div>
      <div>
        <Label htmlFor="customerPhone">Phone</Label>
        <Input
          id="customerPhone"
          name="customerPhone"
          type="tel"
          value={customerPhone}
          onChange={(e) => setCustomerPhone(e.target.value)}
          required
          className="bg-white text-neutral-900"
        />
      </div>
      <div>
        <Label htmlFor="addressLine">Address</Label>
        <Input
          id="addressLine"
          name="addressLine"
          value={addressLine}
          onChange={(e) => setAddressLine(e.target.value)}
          required
          className="bg-white text-neutral-900"
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="city">City</Label>
          <Input
            id="city"
            name="city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            required
            className="bg-white text-neutral-900"
          />
        </div>
        <div>
          <Label htmlFor="pincode">Pincode</Label>
          <Input
            id="pincode"
            name="pincode"
            value={pincode}
            onChange={(e) => setPincode(e.target.value)}
            required
            className="bg-white text-neutral-900"
          />
        </div>
      </div>
      <div>
        <Label htmlFor="discountCode">Discount code (optional)</Label>
        <Input
          id="discountCode"
          name="discountCode"
          value={discountCode}
          onChange={(e) => setDiscountCode(e.target.value.toUpperCase())}
          placeholder="WELCOME10"
          className="bg-white uppercase text-neutral-900"
        />
      </div>

      {paymentOptions.length > 1 && (
        <fieldset className="space-y-2 rounded-xl border border-current/15 p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide opacity-70">Payment method</legend>
          {paymentOptions.map((opt) => {
            const disabled = opt.provider === "COD" && opt.codEligible === false;
            return (
              <label
                key={opt.provider}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm transition ${
                  paymentMethod === opt.provider
                    ? "border-brand-600 bg-brand-50 text-neutral-900"
                    : "border-neutral-200 bg-white text-neutral-800"
                } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
              >
                <input
                  type="radio"
                  name="paymentMethodRadio"
                  value={opt.provider}
                  checked={paymentMethod === opt.provider}
                  disabled={disabled}
                  onChange={() => setPaymentMethod(opt.provider)}
                  className="mt-1"
                />
                <span>
                  <span className="block font-semibold">{opt.label}</span>
                  <span className="block text-xs text-neutral-500">{opt.description}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}

      {subtotalInPaise > 0 && (
        <div className="space-y-1 rounded-xl border border-current/15 p-3 text-sm">
          <div className="flex justify-between">
            <span className="opacity-70">Subtotal</span>
            <span>{formatPaise(subtotalInPaise)}</span>
          </div>
          <div className="flex justify-between">
            <span className="opacity-70">Shipping</span>
            <span>{shippingInPaise === 0 ? "Free" : formatPaise(shippingInPaise)}</span>
          </div>
          {codFeeInPaise > 0 && (
            <div className="flex justify-between">
              <span className="opacity-70">COD fee</span>
              <span>{formatPaise(codFeeInPaise)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-current/10 pt-1.5 font-semibold">
            <span>Total</span>
            <span>{formatPaise(estimatedTotal)}</span>
          </div>
        </div>
      )}

      {paymentOptions.length === 0 && (
        <p className="rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs font-medium text-neutral-800">
          Payments are not configured for this store yet.
        </p>
      )}

      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending || paymentOptions.length === 0} className="w-full">
        {pending ? "Processing..." : submitLabel}
      </Button>
    </form>
  );
}
