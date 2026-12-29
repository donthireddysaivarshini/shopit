"use client";

import { useState } from "react";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateStorePreferencesAction } from "@/lib/actions/store-actions";

export function MaintenanceForm({ storeId, on, message }: { storeId: string; on: boolean; message: string }) {
  const { state, pending, onSubmit } = useKeptForm(updateStorePreferencesAction.bind(null, storeId), { error: null });
  const [closed, setClosed] = useState(on);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
        Close the store for a short time
        <input type="hidden" name="maintenanceMode" value={closed ? "on" : "off"} />
      </label>
      <p className="text-xs text-neutral-500">Shoppers see your message instead of the store and cannot order. Your team can still open the preview.</p>
      <div>
        <Label htmlFor="maintenance-message">Message for shoppers</Label>
        <Textarea id="maintenance-message" name="maintenanceMessage" rows={2} maxLength={300} defaultValue={message} placeholder="We are back on Monday." />
      </div>
      {state.error && <p role="alert" className="text-sm">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save"}</Button>
    </form>
  );
}
