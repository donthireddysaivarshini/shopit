import { Fragment } from "react";
import type { CustomFieldDefinition } from "@/generated/prisma/client";
import { fieldFormName, parseCustomFieldValues, type CustomFieldValues } from "@/lib/custom-fields";
import { Input, Label } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function DynamicCustomFields({
  definitions,
  values,
}: {
  definitions: CustomFieldDefinition[];
  values?: unknown;
}) {
  if (definitions.length === 0) return null;
  const current: CustomFieldValues = parseCustomFieldValues(values);

  return (
    <div className="space-y-4">
      {definitions.map((def, i) => {
        const heading = def.groupName && def.groupName !== definitions[i - 1]?.groupName ? <p className="border-t border-neutral-200 pt-4 text-sm font-semibold">{def.groupName}</p> : null;
        const name = fieldFormName(def.key);
        const currentValue = current[def.key];
        const unit = def.unit ? ` (${def.unit})` : "";

        const field = (() => {
        if (def.fieldType === "BOOLEAN") {
          return (
            <label key={def.id} className="flex items-center gap-2 text-sm text-neutral-700">
              <input type="checkbox" name={name} defaultChecked={Boolean(currentValue)} />
              {def.label}
              {def.required && <span className="text-neutral-900">*</span>}
            </label>
          );
        }

        if (def.fieldType === "SELECT") {
          return (
            <div key={def.id}>
              <Label htmlFor={name}>
                {def.label}
                {def.required && <span className="text-neutral-900"> *</span>}
              </Label>
              <select
                id={name}
                name={name}
                defaultValue={typeof currentValue === "string" ? currentValue : ""}
                required={def.required}
                className="w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              >
                <option value="">Select…</option>
                {def.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        if (def.fieldType === "TEXTAREA") {
          return (
            <div key={def.id}>
              <Label htmlFor={name}>
                {def.label}
                {def.required && <span className="text-neutral-900"> *</span>}
              </Label>
              <Textarea id={name} name={name} rows={3} maxLength={2000} required={def.required} defaultValue={typeof currentValue === "string" ? currentValue : ""} />
            </div>
          );
        }

        if (def.fieldType === "COLOR_SWATCH") {
          return (
            <div key={def.id}>
              <Label htmlFor={name}>
                {def.label}
                {def.required && <span className="text-neutral-900"> *</span>}
              </Label>
              <div className="flex flex-wrap gap-2">
                {def.options.map((option) => (
                  <label key={option} className="flex cursor-pointer flex-col items-center gap-1">
                    <input
                      type="radio"
                      name={name}
                      value={option}
                      defaultChecked={currentValue === option}
                      required={def.required}
                      className="peer sr-only"
                    />
                    <span
                      className="h-7 w-7 rounded-full ring-2 ring-neutral-200 peer-checked:ring-brand-600 peer-checked:ring-offset-2"
                      style={{ background: option }}
                      title={option}
                    />
                  </label>
                ))}
              </div>
            </div>
          );
        }

        return (
          <div key={def.id}>
            <Label htmlFor={name}>
              {def.label}{unit}
              {def.required && <span className="text-neutral-900"> *</span>}
            </Label>
            <Input
              id={name}
              name={name}
              type={def.fieldType === "NUMBER" ? "number" : "text"}
              step={def.fieldType === "NUMBER" ? "any" : undefined}
              defaultValue={currentValue !== undefined ? String(currentValue) : ""}
              required={def.required}
            />
          </div>
        );
        })();
        return <Fragment key={def.id}>{heading}{field}</Fragment>;
      })}
    </div>
  );
}
