"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { saveAnalyticsIntegrationAction, updatePrivacySettingsAction, type TrackingState } from "@/lib/actions/tracking-actions";
import { SECRETS, TRACKERS, type TrackerKey } from "@/lib/tracking/providers";

type SavedService = { id: string; isEnabled: boolean; hasSecret: boolean; problem: string | null };
type Saved = Partial<Record<TrackerKey, SavedService>>;

function Service({ storeId, provider, saved, canEdit }: { storeId: string; provider: TrackerKey; saved?: SavedService; canEdit: boolean }) {
  const { name, field, example, help } = TRACKERS[provider];
  const router = useRouter();
  const [id, setId] = useState(saved?.id ?? "");
  const [on, setOn] = useState(saved?.isEnabled ?? true);
  const [secret, setSecret] = useState("");
  const [removeSecret, setRemoveSecret] = useState(false);
  const forServer = SECRETS[provider];
  const [state, setState] = useState<TrackingState | null>(null);
  const [pending, start] = useTransition();
  return (
    <form aria-label={name} className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5 text-sm" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        setState(await saveAnalyticsIntegrationAction(storeId, { provider, id, isEnabled: on, secret, removeSecret }));
        setSecret("");
        setRemoveSecret(false);
        router.refresh();
      });
    }}>
      <div className="flex items-center justify-between gap-3"><h3 className="text-base font-bold">{name}</h3><span className="text-xs text-neutral-600">{saved ? (saved.isEnabled ? "Connected" : "Switched off") : "Not connected"}</span></div>
      <div><Label htmlFor={`id-${provider}`}>{field}</Label><Input id={`id-${provider}`} value={id} disabled={!canEdit} onChange={(e) => setId(e.target.value)} placeholder={example} maxLength={500} /></div>
      <p className="text-xs text-neutral-600">{help}</p>
      {forServer && canEdit && (
        <div className="space-y-2">
          <Label htmlFor={`secret-${provider}`}>{forServer.field}</Label>
          <Input id={`secret-${provider}`} type="password" autoComplete="off" value={secret} maxLength={500} onChange={(e) => setSecret(e.target.value)} placeholder={saved?.hasSecret ? "Saved. Leave empty to keep it." : ""} />
          <p className="text-xs text-neutral-600">{forServer.help}</p>
          {saved?.hasSecret && <label className="flex items-center gap-2"><input type="checkbox" checked={removeSecret} onChange={(e) => setRemoveSecret(e.target.checked)} /> Remove the saved key</label>}
        </div>
      )}
      {saved?.problem && <p role="alert" className="font-medium">{saved.problem}</p>}
      {canEdit && <div className="flex flex-wrap items-center gap-5"><label className="flex items-center gap-2"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Use in my shop</label><Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save"}</Button></div>}
      {state && <p role={state.error ? "alert" : "status"}>{state.error ?? state.success}</p>}
    </form>
  );
}

export function TrackingPanel({ storeId, saved, askFirst, canEdit }: { storeId: string; saved: Saved; askFirst: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [ask, setAsk] = useState(askFirst);
  const [state, setState] = useState<TrackingState | null>(null);
  const [pending, start] = useTransition();
  return (
    <section id="marketing" className="space-y-4">
      <div><h2 className="text-lg font-bold">Visitors and advertising</h2><p className="text-sm text-neutral-600">Paste an id, never code. These services are never loaded at checkout or in customer accounts. Leave a field empty and save to disconnect it.</p></div>
      <form className="space-y-3 rounded-xl border border-neutral-200 bg-white p-5 text-sm" onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setState(await updatePrivacySettingsAction(storeId, ask));
          router.refresh();
        });
      }}>
        <label className="flex items-center gap-2"><input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} /> Ask shoppers before these services are used (recommended)</label>
        <p className="text-xs text-neutral-600">India&apos;s data protection law asks for consent. Please ask a lawyer before you switch this off.</p>
        <Button type="submit" disabled={pending}>Save choice</Button>
        {state && <p role={state.error ? "alert" : "status"}>{state.error ?? state.success}</p>}
      </form>
      {(Object.keys(TRACKERS) as TrackerKey[]).map((k) => <Service key={`${k}-${saved[k]?.id ?? ""}`} storeId={storeId} provider={k} saved={saved[k]} canEdit={canEdit} />)}
    </section>
  );
}
