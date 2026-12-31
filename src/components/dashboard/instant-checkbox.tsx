"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition, type ReactNode } from "react";

/** A box that is saved by itself: it shows the new state at once, and the old one again when saving failed. */
export function InstantCheckbox({ checked, disabled = false, className, save, onError, children }: {
  checked: boolean; disabled?: boolean; className?: string; save: (next: boolean) => Promise<{ error: string | null }>; onError: (message: string | null) => void; children: ReactNode;
}) {
  const router = useRouter();
  const [shown, setShown] = useOptimistic(checked);
  const [pending, start] = useTransition();
  return (
    <label className={className}>
      <input type="checkbox" className="h-4 w-4" checked={shown} disabled={disabled} aria-busy={pending} onChange={(e) => {
        const next = e.target.checked;
        start(async () => {
          setShown(next);
          const { error } = await save(next).catch(() => ({ error: "Not saved. Check your connection and try again." }));
          onError(error);
          router.refresh();
        });
      }} />
      {children}
    </label>
  );
}
