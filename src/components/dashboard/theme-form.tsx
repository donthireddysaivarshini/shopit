"use client";

import { useActionState } from "react";
import { updateThemeAction, type FormState } from "@/lib/actions/store-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import type { StoreTheme } from "@/lib/theme";

const initialState: FormState = { error: null };

export function ThemeForm({ storeId, theme }: { storeId: string; theme: StoreTheme }) {
  const boundAction = updateThemeAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label htmlFor="primaryColor">Primary color</Label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              name="primaryColor"
              defaultValue={theme.primaryColor}
              className="h-9 w-10 rounded border border-neutral-300"
            />
          </div>
        </div>
        <div>
          <Label htmlFor="secondaryColor">Secondary color</Label>
          <input
            type="color"
            name="secondaryColor"
            defaultValue={theme.secondaryColor}
            className="h-9 w-10 rounded border border-neutral-300"
          />
        </div>
      </div>
      <div>
        <Label htmlFor="logoUrl">Logo URL (optional)</Label>
        <Input id="logoUrl" name="logoUrl" defaultValue={theme.logoUrl} placeholder="https://..." />
      </div>
      <div>
        <Label htmlFor="heroHeadline">Hero headline</Label>
        <Input id="heroHeadline" name="heroHeadline" defaultValue={theme.heroHeadline} maxLength={80} required />
      </div>
      <div>
        <Label htmlFor="heroSubtext">Hero subtext</Label>
        <Input id="heroSubtext" name="heroSubtext" defaultValue={theme.heroSubtext} maxLength={200} required />
      </div>
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save changes"}
      </Button>
    </form>
  );
}
