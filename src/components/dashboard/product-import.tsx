"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { importProductsCsvAction, startProductImportAction } from "@/lib/actions/catalog-actions";

export function ImportUploadForm({ storeId }: { storeId: string }) {
  const { state, pending, onSubmit } = useKeptForm(importProductsCsvAction.bind(null, storeId), { error: null });
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <Label htmlFor="csv-file">CSV file (up to 5 MB)</Label>
        <input id="csv-file" name="file" type="file" accept=".csv,text/csv" required className="block text-sm" />
      </div>
      {state.error && <p role="alert" className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Checking..." : "Check the file"}
      </Button>
    </form>
  );
}

export function StartImportButton({ storeId, jobId, label }: { storeId: string; jobId: string; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Button type="button" disabled={pending} onClick={() => start(async () => setError((await startProductImportAction(storeId, jobId)).error))}>
        {pending ? "Starting..." : label}
      </Button>
      {error && <p role="alert" className="text-sm text-neutral-900">{error}</p>}
    </div>
  );
}

/** Loads the page again every two seconds while an import is running. */
export function RefreshWhileRunning() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
