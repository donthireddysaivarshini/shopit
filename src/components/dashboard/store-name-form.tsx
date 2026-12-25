"use client";

import { useActionState } from "react";
import { updateStoreNameAction, type FormState } from "@/lib/actions/store-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };

export function StoreNameForm({ storeId, name }: { storeId: string; name: string }) {
  const boundAction = updateStoreNameAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  return (
    <form action={formAction} className="flex items-end gap-3">
      <div className="flex-1">
        <Label htmlFor="name">Store name</Label>
        <Input id="name" name="name" defaultValue={name} required />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save"}
      </Button>
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
    </form>
  );
}
