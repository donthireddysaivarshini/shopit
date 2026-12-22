import type { CustomFieldDefinition } from "@/generated/prisma/client";
import { parseCustomFieldValues } from "@/lib/custom-fields";

export function ProductSpecs({
  definitions,
  values,
  className,
}: {
  definitions: CustomFieldDefinition[];
  values: unknown;
  className?: string;
}) {
  const current = parseCustomFieldValues(values);
  const entries = definitions
    .map((def) => ({ def, value: current[def.key] }))
    .filter(({ value }) => value !== undefined && value !== "" && value !== false);

  if (entries.length === 0) return null;

  return (
    <dl className={className ?? "mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm"}>
      {entries.map(({ def, value }) => (
        <div key={def.id} className="contents">
          <dt className="opacity-60">{def.label}</dt>
          <dd className="font-medium">
            {def.fieldType === "BOOLEAN" ? "Yes" : def.fieldType === "COLOR_SWATCH" ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-full ring-1 ring-black/10" style={{ background: String(value) }} />
                {String(value)}
              </span>
            ) : (
              String(value)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
