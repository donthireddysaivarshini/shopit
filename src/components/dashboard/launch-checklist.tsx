import Link from "next/link";
import type { StoreReadiness } from "@/lib/onboarding";

/** The one checklist for going live, on the overview and in the last step of the setup (AC-ONB-02). */
export function LaunchChecklist({ storeId, readiness, doneToo = true }: { storeId: string; readiness: StoreReadiness; doneToo?: boolean }) {
  const list = (title: string, required: boolean) => {
    const rows = readiness.checks.filter((c) => c.requiredForLaunch === required && (doneToo || !c.passed));
    if (rows.length === 0) return null;
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <ul className="space-y-2 text-sm">
          {rows.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-2.5">
              <span><span aria-hidden className="mr-2">{c.passed ? "✓" : "○"}</span><span className="sr-only">{c.passed ? "Done: " : "To do: "}</span>{c.label}{c.note && <span className="block text-xs text-neutral-600">{c.note}</span>}</span>
              {!c.passed && <Link href={c.id === "own_domain" ? `/dashboard/stores/${storeId}/settings#domains` : `/dashboard/stores/${storeId}/onboarding?step=${c.step}`} aria-label={`Do it: ${c.label}`} className="shrink-0 text-xs underline">Do it</Link>}
            </li>
          ))}
        </ul>
      </section>
    );
  };
  return <div className="space-y-5">{list("Needed to go live", true)}{list("Recommended", false)}</div>;
}
