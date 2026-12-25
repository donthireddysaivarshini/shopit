"use client";

import { useActionState } from "react";
import { updateStoreCustomFieldsAction, type FormState } from "@/lib/actions/store-actions";
import { DynamicCustomFields } from "@/components/dashboard/dynamic-custom-fields";
import { Button } from "@/components/ui/button";
import type { CustomFieldDefinition } from "@/generated/prisma/client";

const initialState: FormState = { error: null };

export function StoreCustomFieldsForm({
  storeId,
  definitions,
  values,
}: {
  storeId: string;
  definitions: CustomFieldDefinition[];
  values: unknown;
}) {
  const boundAction = updateStoreCustomFieldsAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);

  if (definitions.length === 0) {
    return (
      <p className="text-sm text-neutral-500">
        No store-level custom fields defined yet. Add some from the{" "}
        <a href={`/dashboard/stores/${storeId}/custom-fields`} className="font-medium text-brand-700 underline">
          Custom fields
        </a>{" "}
        page.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <DynamicCustomFields definitions={definitions} values={values} />
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save"}
      </Button>
    </form>
  );
}
