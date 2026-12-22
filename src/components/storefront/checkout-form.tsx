"use client";

import { useActionState } from "react";
import { checkoutAction, type CheckoutState } from "@/lib/actions/checkout-actions";
import { Input, Label } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

const initialState: CheckoutState = { error: null };

export function CheckoutForm({ storeId, subdomainParam }: { storeId: string; subdomainParam: string }) {
  const boundAction = checkoutAction.bind(null, storeId, subdomainParam);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  return (
    <form action={formAction} className="grid max-w-md gap-4">
      <div>
        <Label htmlFor="customerName">Full name</Label>
        <Input id="customerName" name="customerName" required className="bg-white text-neutral-900" />
      </div>
      <div>
        <Label htmlFor="customerEmail">Email</Label>
        <Input id="customerEmail" name="customerEmail" type="email" required className="bg-white text-neutral-900" />
      </div>
      <div>
        <Label htmlFor="customerPhone">Phone</Label>
        <Input id="customerPhone" name="customerPhone" type="tel" required className="bg-white text-neutral-900" />
      </div>
      <div>
        <Label htmlFor="addressLine">Address</Label>
        <Input id="addressLine" name="addressLine" required className="bg-white text-neutral-900" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="city">City</Label>
          <Input id="city" name="city" required className="bg-white text-neutral-900" />
        </div>
        <div>
          <Label htmlFor="pincode">Pincode</Label>
          <Input id="pincode" name="pincode" required className="bg-white text-neutral-900" />
        </div>
      </div>
      <div>
        <Label htmlFor="discountCode">Discount code (optional)</Label>
        <Input id="discountCode" name="discountCode" placeholder="WELCOME10" className="bg-white uppercase text-neutral-900" />
      </div>
      {state.error && <p className="text-sm text-red-500">{state.error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Redirecting to PhonePe..." : "Pay with PhonePe"}
      </Button>
    </form>
  );
}
