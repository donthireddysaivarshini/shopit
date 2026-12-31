import type { CustomFieldDefinition } from "@/generated/prisma/client";
import { parseCustomFieldValues, type CustomFieldValue } from "@/lib/custom-fields";

type Field = Pick<CustomFieldDefinition, "id" | "key" | "label" | "fieldType" | "groupName" | "unit" | "categoryIds" | "isHighlight">;

export const hasValue = (value: CustomFieldValue | undefined) => value !== undefined && value !== "" && value !== false;
export function specText(field: Pick<Field, "fieldType" | "unit">, value: CustomFieldValue): string {
  return field.fieldType === "BOOLEAN" ? "Yes" : [String(value), field.unit].filter(Boolean).join(" ");
}

export type SpecGroup = { name: string; rows: { label: string; value: string }[] };
/** Groups in the order the merchant gave the fields; fields without a group come first as "General". */
export function specGroups(definitions: Field[], values: unknown): SpecGroup[] {
  const current = parseCustomFieldValues(values);
  const groups = new Map<string, SpecGroup>();
  for (const field of definitions) {
    const value = current[field.key];
    if (!hasValue(value)) continue;
    const name = field.groupName || "General";
    const group = groups.get(name) ?? { name, rows: [] };
    groups.set(name, group);
    group.rows.push({ label: field.label, value: specText(field, value) });
  }
  return [...groups.values()];
}

/** One column, names on the left: the form people scan fastest. */
export function SpecSheet({ groups }: { groups: SpecGroup[] }) {
  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <table key={group.name} className="w-full max-w-3xl text-left text-[0.95em]">
          {(groups.length > 1 || group.name !== "General") && <caption className="pb-2 text-left font-semibold">{group.name}</caption>}
          <tbody>
            {group.rows.map((row) => (
              <tr key={row.label} className="border-t border-(--c-border)">
                <th scope="row" className="w-2/5 py-2.5 pr-4 align-top font-normal text-(--c-muted)">{row.label}</th>
                <td className="py-2.5 align-top whitespace-pre-line">{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

export function Highlights({ rows }: { rows: { label: string; value: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-(--c-border) py-4 text-[0.95em]">
      {rows.map((r) => <div key={r.label}><dt className="text-xs text-(--c-muted)">{r.label}</dt><dd className="font-medium">{r.value}</dd></div>)}
    </dl>
  );
}
