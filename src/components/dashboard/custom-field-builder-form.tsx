"use client";

import { useActionState, useState } from "react";
import { createCustomFieldDefinitionAction, type FormState } from "@/lib/actions/custom-field-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };

const FIELD_TYPES = [
  { value: "TEXT", label: "Text" },
  { value: "TEXTAREA", label: "Long text" },
  { value: "NUMBER", label: "Number" },
  { value: "BOOLEAN", label: "Yes / No" },
  { value: "SELECT", label: "Dropdown" },
  { value: "COLOR_SWATCH", label: "Color swatch" },
] as const;

export function CustomFieldBuilderForm({ storeId, scope, groups = [], categories = [] }: { storeId: string; scope: "PRODUCT" | "STORE"; groups?: string[]; categories?: { id: string; name: string }[] }) {
  const boundAction = createCustomFieldDefinitionAction.bind(null, storeId, scope);
  const [state, formAction, pending] = useActionState(boundAction, initialState);
  const [fieldType, setFieldType] = useState<(typeof FIELD_TYPES)[number]["value"]>("TEXT");
  const needsOptions = fieldType === "SELECT" || fieldType === "COLOR_SWATCH";

  return (
    <form action={formAction} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${scope}-label`}>Field label</Label>
          <Input id={`${scope}-label`} name="label" placeholder="Size" required />
        </div>
        <div>
          <Label htmlFor={`${scope}-fieldType`}>Type</Label>
          <select
            id={`${scope}-fieldType`}
            name="fieldType"
            value={fieldType}
            onChange={(e) => setFieldType(e.target.value as typeof fieldType)}
            className="w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          >
            {FIELD_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {needsOptions && (
        <div>
          <Label htmlFor={`${scope}-options`}>
            Options {fieldType === "COLOR_SWATCH" ? "(hex colors, one per line)" : "(one per line)"}
          </Label>
          <textarea
            id={`${scope}-options`}
            name="options"
            rows={3}
            placeholder={fieldType === "COLOR_SWATCH" ? "#111827\n#ef4444" : "Small\nMedium\nLarge"}
            className="w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </div>
      )}

      {scope === "PRODUCT" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="groupName">Group in the specifications (optional)</Label>
              <Input id="groupName" name="groupName" maxLength={60} list="field-groups" placeholder="Display" />
              <datalist id="field-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
            </div>
            {(fieldType === "NUMBER" || fieldType === "TEXT") && <div><Label htmlFor="unit">Unit (optional)</Label><Input id="unit" name="unit" maxLength={12} placeholder="GB, cm, hours" /></div>}
          </div>
          {categories.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Only for these categories (none: for all products)</legend>
              <div className="flex flex-wrap gap-x-5">{categories.map((c) => <label key={c.id} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" name="categoryIds" value={c.id} /> {c.name}</label>)}</div>
            </fieldset>
          )}
          <label className="flex items-center gap-2 text-sm text-neutral-700"><input type="checkbox" name="isHighlight" /> Important: show it on product cards and next to the price</label>
        </>
      )}

      <label className="flex items-center gap-2 text-sm text-neutral-700">
        <input type="checkbox" name="required" />
        Required
      </label>

      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Adding..." : "Add field"}
      </Button>
    </form>
  );
}
