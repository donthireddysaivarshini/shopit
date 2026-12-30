"use client";

import { useState, type ReactNode } from "react";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { updateStoreProfileAction } from "@/lib/actions/store-actions";
import { DELIVERY_STATES } from "@/lib/gstin";
import { BUSINESS_CATEGORIES } from "@/lib/onboarding";

export type SellerDetails = {
  storeName: string; businessCategory: string; businessLegalName: string; addressLine: string; city: string; pincode: string; stateCode: string; gstRegistered: "" | "yes" | "no"; gstin: string;
  supportEmail: string; supportPhone: string; whatsappNumber: string; supportHours: string; grievanceOfficerName: string; grievanceOfficerContact: string;
};

/** The same form in the settings and in the first step of the setup, so both always show the same facts. */
export function SellerDetailsForm({ storeId, values: v, next }: { storeId: string; values: SellerDetails; next?: ReactNode }) {
  const { state, pending, onSubmit } = useKeptForm(updateStoreProfileAction.bind(null, storeId), { error: null });
  const [registered, setRegistered] = useState(v.gstRegistered);
  const field = (name: keyof SellerDetails, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} defaultValue={v[name]} {...more} />
    </div>
  );
  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {field("storeName", "Store name", { required: true, maxLength: 80 })}
        <div>
          <Label htmlFor="businessCategory">What you sell</Label>
          <Select id="businessCategory" name="businessCategory" defaultValue={v.businessCategory}>{BUSINESS_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
        </div>
      </div>
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold">Seller</legend>
        <p className="text-xs text-neutral-600">Shoppers see this in your shop and on invoices. Indian law asks online shops to show it.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("businessLegalName", "Legal name (your own name if you have no company)", { maxLength: 120 })}
          {field("addressLine", "Address", { maxLength: 200, placeholder: "12, 100 Feet Road, Indiranagar" })}
          {field("city", "City", { maxLength: 80 })}
          {field("pincode", "Pincode", { maxLength: 6, inputMode: "numeric" })}
          <div>
            <Label htmlFor="stateCode">State</Label>
            <Select id="stateCode" name="stateCode" defaultValue={v.stateCode}><option value="">Choose...</option>{DELIVERY_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</Select>
          </div>
          <div>
            <Label htmlFor="gstRegistered">Do you have a GST number?</Label>
            <Select id="gstRegistered" name="gstRegistered" value={registered} onChange={(e) => setRegistered(e.target.value as SellerDetails["gstRegistered"])}><option value="">Choose...</option><option value="yes">Yes</option><option value="no">No, I am not registered</option></Select>
          </div>
          {registered === "yes" && field("gstin", "GST number (GSTIN)", { required: true, maxLength: 15, placeholder: "29AAACP1234A1Z5", className: "uppercase" })}
        </div>
      </fieldset>
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold">Contact for customers</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("supportEmail", "Email", { type: "email" })}
          {field("supportPhone", "Phone", { type: "tel", placeholder: "9876543210" })}
          {field("whatsappNumber", "WhatsApp (optional)", { type: "tel", placeholder: "9876543210" })}
          {field("supportHours", "Hours (optional)", { maxLength: 120, placeholder: "Monday to Saturday, 10 am to 6 pm" })}
          {field("grievanceOfficerName", "Who answers complaints", { maxLength: 120 })}
          {field("grievanceOfficerContact", "Their email or phone", { maxLength: 200 })}
        </div>
      </fieldset>
      {state.error && <p role="alert" className="text-sm">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3"><Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save store details"}</Button>{next}</div>
    </form>
  );
}
