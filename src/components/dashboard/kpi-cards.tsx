export type Kpi = { label: string; value: string; now: number; before: number; note?: string };

/** Change against the period before; words, not only a sign or a colour. */
function change(now: number, before: number): string {
  if (before === 0) return now === 0 ? "Same as before" : "Nothing before";
  const percent = Math.round(((now - before) / before) * 100);
  return percent === 0 ? "Same as before" : `${Math.abs(percent)}% ${percent > 0 ? "more" : "less"} than before`;
}

export function KpiCards({ items }: { items: Kpi[] }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((k) => (
        <div key={k.label} className="rounded-xl border border-neutral-200 bg-white p-5">
          <dt className="text-sm text-neutral-600">{k.label}</dt>
          <dd className="mt-1 text-2xl font-bold text-neutral-900">{k.value}</dd>
          <dd className="mt-1 text-xs text-neutral-600">{k.note ?? change(k.now, k.before)}</dd>
        </div>
      ))}
    </dl>
  );
}
