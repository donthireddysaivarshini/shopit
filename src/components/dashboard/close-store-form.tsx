"use client";

import { useActionState } from "react";
import { cancelStoreDeletionAction, requestStoreDeletionAction, type FormState } from "@/lib/actions/store-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };

export function CloseStoreForm({ storeId, storeName, closedAt }: { storeId: string; storeName: string; closedAt: string | null }) {
  const [state, formAction, pending] = useActionState(requestStoreDeletionAction.bind(null, storeId), initialState);

  if (closedAt) {
    const purgeOn = new Date(new Date(closedAt).getTime() + 30 * 24 * 60 * 60 * 1000);
    return (
      <form action={cancelStoreDeletionAction.bind(null, storeId)} className="space-y-3 text-sm text-neutral-700">
        <p>
          This store is closed. Its data is kept until{" "}
          <strong>{purgeOn.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })}</strong>.
        </p>
        <Button type="submit" variant="secondary">
          Reopen store
        </Button>
      </form>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <p className="text-sm text-neutral-600">
        Shoppers can no longer open the store. Its data is kept for 30 days, and you can reopen it until then.
      </p>
      <div>
        <Label htmlFor="confirmName">Type the store name: {storeName}</Label>
        <Input id="confirmName" name="confirmName" required autoComplete="off" />
      </div>
      <div>
        <Label htmlFor="closePassword">Your password</Label>
        <Input id="closePassword" name="password" type="password" required autoComplete="current-password" />
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-neutral-900">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Closing..." : "Close store"}
      </Button>
    </form>
  );
}
