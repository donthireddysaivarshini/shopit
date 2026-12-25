"use client";

import { useActionState } from "react";
import { createCategoryAction, type FormState } from "@/lib/actions/category-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };

export function CategoryForm({ storeId }: { storeId: string }) {
  const boundAction = createCategoryAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  return (
    <form action={formAction} className="flex items-end gap-3">
      <div className="flex-1">
        <Label htmlFor="name">Category name</Label>
        <Input id="name" name="name" placeholder="Light Roasts" required />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Adding..." : "Add category"}
      </Button>
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
    </form>
  );
}
