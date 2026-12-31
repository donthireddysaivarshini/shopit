"use client";

import { useActionState, useEffect, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { AdminState } from "@/lib/actions/admin-actions";

const Answer = ({ state }: { state: AdminState }) => (state.error || state.success ? <p role={state.error ? "alert" : "status"} className="text-sm break-words">{state.error ?? state.success}</p> : null);

/** A form of the admin area: says what happened, keeps the text after a refusal, and asks before serious things. */
export function AdminForm({ action, label, confirm, children, className = "space-y-3" }: { action: (prev: AdminState, form: FormData) => Promise<AdminState>; label: string; confirm?: string; children?: ReactNode; className?: string }) {
  const [state, send, busy] = useActionState(action, { error: null });
  const [, start] = useTransition();
  useEffect(() => {
    if (state.open) window.location.assign(state.open);
  }, [state.open]);
  return (
    <form className={className} onSubmit={(e) => {
      e.preventDefault();
      if (confirm && !window.confirm(confirm)) return;
      const data = new FormData(e.currentTarget);
      start(() => send(data));
    }}>
      {children}
      <Button type="submit" variant="secondary" disabled={busy} className="px-4 py-2 text-sm">{busy ? "Please wait..." : label}</Button>
      <Answer state={state} />
    </form>
  );
}

/** One click, one change. */
export function AdminButton({ action, label, confirm, name }: { action: () => Promise<AdminState>; label: string; confirm?: string; /** For screen readers, when the label alone does not say on what. */ name?: string }) {
  const [state, setState] = useState<AdminState>({ error: null });
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" aria-label={name ? `${label}: ${name}` : undefined} disabled={busy} className="min-h-9 text-sm font-medium underline disabled:opacity-50" onClick={() => (!confirm || window.confirm(confirm)) && start(async () => setState(await action()))}>{busy ? "Please wait..." : label}</button>
      <Answer state={state} />
    </span>
  );
}
