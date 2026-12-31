"use client";

import clsx from "clsx";
import { choiceRule, MAX_NOTE, toggleChoice, type ChoiceGroup } from "@/lib/catalog/choices";
import { formatPaise } from "@/lib/money";

/** Crust, toppings, milk: all on one page, with the price of each extra beside it. */
export function ChoiceFields({ groups, chosen, problem, onChange }: { groups: ChoiceGroup[]; chosen: string[]; problem: { groupId: string | null; text: string } | null; onChange: (next: string[]) => void }) {
  return groups.map((group) => {
    const count = group.options.filter((o) => chosen.includes(o.id)).length;
    const one = group.max === 1 && group.min === 1;
    const wrong = problem?.groupId === group.id;
    return (
      <fieldset key={group.id} data-group={group.id} aria-describedby={wrong ? `problem-${group.id}` : undefined} className={clsx("rounded-(--r-corner) border", wrong ? "border-(--c-sale)" : "border-(--c-border)")}>
        <legend className="sr-only">{group.name}, {choiceRule(group)}</legend>
        <p aria-hidden className="flex items-baseline justify-between gap-4 border-b border-(--c-border) bg-(--c-surface) px-4 py-2.5"><span className="font-semibold">{group.name}</span><span className="text-xs text-(--c-muted)">{choiceRule(group)}</span></p>
        <ul className="divide-y divide-(--c-border)">
          {group.options.map((o) => {
            const checked = chosen.includes(o.id);
            const full = !checked && group.max > 1 && count >= group.max;
            return (
              <li key={o.id}>
                <label className={clsx("flex min-h-12 items-center gap-3 px-4 py-2", !o.isAvailable || full ? "opacity-50" : "cursor-pointer")}>
                  <input type={one ? "radio" : "checkbox"} name={`choice-${group.id}`} checked={checked} disabled={!o.isAvailable || full} onChange={() => onChange(toggleChoice(group, chosen, o.id))} className="h-4.5 w-4.5 accent-(--c-primary)" />
                  <span className="flex-1">{o.name}{!o.isAvailable && " (not today)"}</span>
                  {o.priceInPaise > 0 && <span className="text-[0.93em] tabular-nums">+ {formatPaise(o.priceInPaise)}</span>}
                </label>
              </li>
            );
          })}
        </ul>
        {wrong && <p id={`problem-${group.id}`} role="alert" className="px-4 py-2 text-xs text-(--c-sale)">{problem.text}</p>}
      </fieldset>
    );
  });
}

export function NoteField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <div>
      <label htmlFor="line-note" className="mb-1.5 block text-xs font-medium">A wish for the kitchen (optional)</label>
      <input id="line-note" value={value} maxLength={MAX_NOTE} onChange={(e) => onChange(e.target.value)} placeholder="For example: no onions, less spicy" className="min-h-11 w-full rounded-(--r-corner) border border-(--c-border) bg-transparent px-3 text-sm" />
    </div>
  );
}
