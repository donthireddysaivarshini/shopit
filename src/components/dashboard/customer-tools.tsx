"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { anonymiseCustomerAction, updateCustomerAction, type CustomerResult } from "@/lib/actions/customer-actions";

function useRun() {
  const router = useRouter();
  const [answer, setAnswer] = useState<CustomerResult | null>(null);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<CustomerResult>) => start(async () => {
    setAnswer(await work());
    router.refresh();
  });
  return { run, pending, message: answer && <p role={answer.error ? "alert" : "status"}>{answer.error ?? answer.message}</p> };
}

export function CustomerNotes({ storeId, customerId, notes, tags, blocked, hasAccount }: { storeId: string; customerId: string; notes: string; tags: string[]; blocked: boolean; hasAccount: boolean }) {
  const { run, pending, message } = useRun();
  const [text, setText] = useState(notes);
  const [list, setList] = useState(tags.join(", "));
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      run(() => updateCustomerAction(storeId, customerId, { notes: text, tags: list.split(",").map((t) => t.trim()).filter(Boolean) }));
    }}>
      <div><Label htmlFor="notes">Note</Label><Textarea id="notes" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div><Label htmlFor="tags">Tags, separated by commas</Label><Input id="tags" value={list} onChange={(e) => setList(e.target.value)} placeholder="Wholesale, Bride" /></div>
      <p className="text-xs text-neutral-600">The customer never sees notes and tags.</p>
      <p className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Please wait..." : "Save"}</Button>
        {hasAccount && <Button type="button" variant="ghost" disabled={pending} onClick={() => run(() => updateCustomerAction(storeId, customerId, { status: blocked ? "ACTIVE" : "BLOCKED" }))}>{blocked ? "Allow signing in again" : "Block from signing in"}</Button>}
      </p>
      {message}
    </form>
  );
}

export function AnonymiseCustomer({ storeId, customerId }: { storeId: string; customerId: string }) {
  const { run, pending, message } = useRun();
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-3">
      <p>For customers who ask you to delete their data. Name, contact, addresses, notes and wishlist are removed and cannot be brought back. Orders and invoices stay, because tax law asks for them.</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> The customer asked for it</label>
      <Button type="button" variant="danger" disabled={pending || !sure} onClick={() => run(() => anonymiseCustomerAction(storeId, customerId, sure))}>Remove personal details</Button>
      {message}
    </div>
  );
}
