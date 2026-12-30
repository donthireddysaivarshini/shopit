"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { unpublishStoreAction } from "@/lib/actions/onboarding-actions";

export function UnpublishButton({ storeId }: { storeId: string }) {
  const router = useRouter();
  const [asked, setAsked] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3 text-sm">
      <p>Shoppers can no longer open the store and nobody can order. Your products, orders and customers stay.</p>
      {asked ? (
        <p className="flex gap-2">
          <Button type="button" disabled={pending} onClick={() => start(async () => {
            const result = await unpublishStoreAction(storeId);
            setAnswer(result.error ?? result.success);
            router.refresh();
          })}>{pending ? "Please wait..." : "Yes, take it offline"}</Button>
          <Button type="button" variant="ghost" onClick={() => setAsked(false)}>Keep it live</Button>
        </p>
      ) : <Button type="button" variant="ghost" onClick={() => setAsked(true)}>Take the store offline</Button>}
      {answer && <p role="status">{answer}</p>}
    </div>
  );
}
