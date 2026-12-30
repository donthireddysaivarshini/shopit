"use client";

import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { updateStorePreferencesAction } from "@/lib/actions/store-actions";

export function SearchTextsForm({ storeId, title, description, storeName }: { storeId: string; title: string; description: string; storeName: string }) {
  const { state, pending, onSubmit } = useKeptForm(updateStorePreferencesAction.bind(null, storeId), { error: null });
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-xs text-neutral-600">What Google shows for your home page. Leave a field empty to use your store name and the words of your first slide.</p>
      <div><Label htmlFor="seoTitle">Title</Label><Input id="seoTitle" name="seoTitle" maxLength={70} defaultValue={title} placeholder={storeName} /></div>
      <div><Label htmlFor="seoDescription">Description</Label><Textarea id="seoDescription" name="seoDescription" rows={3} maxLength={320} defaultValue={description} /></div>
      {state.error && <p role="alert" className="text-sm">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save search texts"}</Button>
    </form>
  );
}
