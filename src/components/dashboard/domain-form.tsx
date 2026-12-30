"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { removeDomainByIdAction, setCustomDomainAction, setPrimaryDomainAction, verifyDomainByIdAction, type FormState } from "@/lib/actions/domain-actions";

export type DomainRow = {
  id: string; hostname: string; isPrimary: boolean; state: "waiting" | "securing" | "live" | "broken" | "given-up"; registrar: string | null; checked: string | null;
  records: { type: string; name: string; value: string; ok: boolean | null }[]; found: string[]; hints: string[];
};
const STATE = { waiting: "Waiting for your DNS records", securing: "Connected, making it secure", live: "Live", broken: "Not working", "given-up": "Not found within 7 days" };

export function DomainForm({ storeId, domains }: { storeId: string; domains: DomainRow[] }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(setCustomDomainAction.bind(null, storeId), { error: null } as FormState);
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const run = (work: () => Promise<FormState>) => start(async () => {
    setProblem((await work()).error);
    router.refresh();
  });
  return (
    <div className="space-y-6 text-sm">
      {domains.map((d) => (
        <section key={d.id} aria-label={d.hostname} className="space-y-3 rounded-xl border border-neutral-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{d.hostname}{d.isPrimary && d.state === "live" && <span className="ml-2 rounded-full border border-neutral-300 px-2 py-0.5 text-xs font-normal">Main address</span>}</h3>
            <span className="text-xs">{STATE[d.state]}</span>
          </div>
          {d.state === "broken" && <p role="alert">This domain no longer leads to your shop. Your shop stays open on its Shopit address. Please check these records:</p>}
          {d.state === "securing" && <p>The certificate is being made. This takes a few minutes; you can close this page.</p>}
          {["waiting", "broken", "given-up"].includes(d.state) && (
            <>
              <p>Add these records where you bought the domain{d.registrar && ` (${d.registrar})`}:</p>
              <div className="overflow-x-auto"><table className="w-full text-left text-xs">
                <thead><tr>{["Type", "Name", "Value", ""].map((h, i) => <th key={i} scope="col" className="py-1 pr-4">{h || <span className="sr-only">State</span>}</th>)}</tr></thead>
                <tbody>{d.records.map((r) => <tr key={r.type} className="border-t border-neutral-200"><td className="py-2 pr-4">{r.type}</td><td className="pr-4 font-mono">{r.name}</td><td className="pr-4 font-mono break-all">{r.value}</td><td className="whitespace-nowrap">{r.ok === true ? "Found" : r.ok === false ? "Not found yet" : ""}</td></tr>)}</tbody>
              </table></div>
              {d.found.length > 0 && !d.records[0].ok && <p className="text-xs">The domain leads somewhere else now: {d.found.join(", ")}</p>}
              {d.hints.map((h) => <p key={h} className="text-xs">{h}</p>)}
              <p className="text-xs text-neutral-600">Do not change nameservers or MX records, or your email may stop. We look again by ourselves; it can take some hours.{d.checked && ` Last look: ${d.checked}.`}</p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {d.state !== "live" && <Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => verifyDomainByIdAction(storeId, d.id))}>{busy ? "Please wait..." : "Check again"}</Button>}
            {d.state === "live" && !d.isPrimary && <Button type="button" variant="ghost" disabled={busy} onClick={() => run(() => setPrimaryDomainAction(storeId, d.id))}>Make it the main address</Button>}
            <Button type="button" variant="ghost" disabled={busy} onClick={() => (removing === d.id ? run(() => removeDomainByIdAction(storeId, d.id)) : setRemoving(d.id))}>{removing === d.id ? "Yes, remove it" : "Remove"}</Button>
          </div>
        </section>
      ))}
      {domains.some((d) => d.state === "live" && !d.isPrimary) && <p className="text-xs text-neutral-600">When you change the main address, customers have to sign in again.</p>}
      {problem && <p role="alert">{problem}</p>}
      <form action={formAction} className="space-y-3">
        <Label htmlFor="domain">Connect a domain you own</Label>
        <div className="flex gap-2"><Input id="domain" name="domain" placeholder="brand.com" required /><Button type="submit" disabled={pending} className="shrink-0">{pending ? "Please wait..." : "Add domain"}</Button></div>
        {state.error && <p role="alert">{state.error}</p>}
      </form>
    </div>
  );
}
