"use client";

import { useActionState, useTransition } from "react";
import {
  removeDomainByIdAction,
  setCustomDomainAction,
  setPrimaryDomainAction,
  verifyDomainByIdAction,
  type FormState,
} from "@/lib/actions/domain-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { StatusBadge } from "@/components/dashboard/status-badge";

const initialState: FormState = { error: null };

export type DomainRow = {
  id: string;
  hostname: string;
  isPrimary: boolean;
  status: string;
  verificationToken: string;
  registrarHint: string | null;
  sslStatus: string;
  hints: string[];
};

export function DomainForm({
  storeId,
  domains,
  edgeCname,
}: {
  storeId: string;
  edgeCname: string;
  domains: DomainRow[];
}) {
  const boundAction = setCustomDomainAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);
  const [busy, startTransition] = useTransition();

  return (
    <div className="space-y-6">
      {domains.map((dom) => (
        <div key={dom.id} className="rounded-xl border border-neutral-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <p className="font-semibold text-neutral-900">{dom.hostname}</p>
              {dom.isPrimary && (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                  Primary
                </span>
              )}
              {dom.registrarHint && (
                <span className="text-xs text-neutral-400">({dom.registrarHint})</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-neutral-500">SSL: {dom.sslStatus}</span>
              <StatusBadge status={dom.status} />
            </div>
          </div>

          {dom.status !== "VERIFIED" && (
            <div className="rounded-lg bg-neutral-50 p-3 text-xs text-neutral-600 space-y-1.5">
              <p className="font-semibold text-neutral-800">DNS setup records:</p>
              <p className="font-mono break-all">
                TXT&nbsp; _shopit-verify.{dom.hostname}&nbsp; &quot;{dom.verificationToken}&quot;
              </p>
              <p className="font-mono break-all">
                CNAME&nbsp; {dom.hostname}&nbsp; → {edgeCname}
              </p>
              {dom.hints.map((hint, idx) => (
                <p key={idx} className="text-neutral-900">
                  • {hint}
                </p>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => startTransition(() => verifyDomainByIdAction(storeId, dom.id))}
            >
              Verify DNS
            </Button>
            {dom.status === "VERIFIED" && !dom.isPrimary && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => startTransition(() => setPrimaryDomainAction(storeId, dom.id))}
              >
                Set as primary
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => startTransition(() => removeDomainByIdAction(storeId, dom.id))}
              className="text-neutral-900"
            >
              Remove
            </Button>
          </div>
        </div>
      ))}

      <form action={formAction} className="space-y-3">
        <Label htmlFor="domain">Link a custom domain (apex or www)</Label>
        <div className="flex gap-2">
          <Input id="domain" name="domain" placeholder="shop.example.com" required />
          <Button type="submit" disabled={pending} className="shrink-0">
            {pending ? "Linking..." : "Link domain"}
          </Button>
        </div>
        {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      </form>
    </div>
  );
}
