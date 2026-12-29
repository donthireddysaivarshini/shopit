"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { deleteCollectionAction } from "@/lib/actions/collection-actions";

export function DeleteCollectionButton({ storeId, collectionId, name, usedIn }: { storeId: string; collectionId: string; name: string; usedIn: string[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" aria-label={`Delete ${name}`} className="text-xs underline" onClick={() => setOpen(true)}>
        Delete
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Delete "${name}"?`}>
        <div className="space-y-4 text-sm text-neutral-700">
          <p>The products stay in your store.{usedIn.length > 0 && ` It is used in: ${usedIn.join(", ")}. That part will no longer be shown.`}</p>
          {error && <p role="alert">{error}</p>}
          <Button type="button" disabled={pending} onClick={() => start(async () => setError((await deleteCollectionAction(storeId, collectionId)).error))}>
            Delete collection
          </Button>
        </div>
      </Modal>
    </>
  );
}
