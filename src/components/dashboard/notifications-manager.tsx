"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { previewNotificationAction, resendNotificationAction, resetNotificationTemplateAction, saveNotificationTemplateAction, sendTestNotificationAction, updateNotificationSettingAction, updateSenderAction, type NotificationResult } from "@/lib/actions/notification-actions";
import { VARIABLES } from "@/lib/notifications/events";

type Sender = { senderName: string; replyTo: string; alertEmail: string };
type EmailRow = { type: string; label: string; audience: "CUSTOMER" | "MERCHANT"; optional: boolean; enabled: boolean; subject: string; body: string; isOwn: boolean };
type LogRow = { id: string; label: string; recipient: string; status: string; note: string | null; canRepeat: boolean; at: string };
type Run = (work: () => Promise<NotificationResult>, done?: string) => void;

const STATUS_WORDS: Record<string, string> = { QUEUED: "Waiting", SENDING: "Being sent", SENT: "Sent", DELIVERED: "Arrived", BOUNCED: "Came back", COMPLAINED: "Reported as spam", FAILED: "Not sent", SKIPPED: "Left out", SKIPPED_UNSUBSCRIBED: "Left out" };

function EmailEditor({ storeId, email, pending, run }: { storeId: string; email: EmailRow; pending: boolean; run: Run }) {
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const [shown, setShown] = useState<{ subject: string; html: string } | null>(null);
  const id = `text-${email.type}`;
  return (
    <div className="mt-4 space-y-3">
      {email.audience === "CUSTOMER" && (
        <>
          <div><Label htmlFor={`${id}-s`}>Subject</Label><Input id={`${id}-s`} value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} /></div>
          <div><Label htmlFor={`${id}-b`}>Text</Label><textarea id={`${id}-b`} rows={6} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" /></div>
          <p className="text-xs text-neutral-600">Placeholders: {Object.entries(VARIABLES).map(([name, label]) => `{{${name}}} ${label}`).join(", ")}. An empty line starts a new paragraph.</p>
        </>
      )}
      <p className="flex flex-wrap gap-2">
        {email.audience === "CUSTOMER" && <Button type="button" disabled={pending} onClick={() => run(() => saveNotificationTemplateAction(storeId, email.type, { subject, body }))}>Save text</Button>}
        <Button type="button" variant="secondary" disabled={pending} onClick={() => run(async () => {
          const result = await previewNotificationAction(storeId, email.type, { subject, body });
          setShown(result.html ? { subject: result.subject ?? "", html: result.html } : null);
          return result;
        }, "")}>Preview</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => sendTestNotificationAction(storeId, email.type))}>Send me a test</Button>
        {email.isOwn && <Button type="button" variant="secondary" disabled={pending} onClick={() => confirm("Bring back the first text?") && run(() => resetNotificationTemplateAction(storeId, email.type))}>Restore first text</Button>}
      </p>
      {shown && <figure><figcaption className="mb-2 text-sm">Subject: <strong>{shown.subject}</strong></figcaption><iframe title={`Preview: ${email.label}`} sandbox="" srcDoc={shown.html} className="h-96 w-full rounded-lg border border-neutral-300 bg-white" /></figure>}
    </div>
  );
}

export function NotificationsManager({ storeId, sender, emails, logs }: { storeId: string; sender: Sender & { defaults: Sender }; emails: EmailRow[]; logs: LogRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [answer, setAnswer] = useState<NotificationResult | null>(null);
  const run: Run = (work, done = "Saved.") => start(async () => {
    const result = await work();
    setAnswer({ ...result, message: result.message ?? done });
    router.refresh();
  });
  const box = "rounded-xl border border-neutral-200 bg-white p-6";
  return (
    <div className="space-y-8">
      {answer && (answer.error || answer.message) && <p role={answer.error ? "alert" : "status"} className="sticky top-2 z-10 rounded-lg border-2 border-neutral-900 bg-white px-4 py-2 text-sm font-medium">{answer.error ?? answer.message}</p>}

      <section className={box}>
        <h2 className="mb-4 text-lg font-bold">Sender</h2>
        <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget)) as Sender;
          run(() => updateSenderAction(storeId, data));
        }}>
          {([["senderName", "Name customers see", "text"], ["replyTo", "Answers go to", "email"], ["alertEmail", "Your alerts go to", "email"]] as const).map(([name, label, type]) => (
            <div key={name}><Label htmlFor={`sender-${name}`}>{label}</Label><Input id={`sender-${name}`} name={name} type={type} defaultValue={sender[name]} /><p className="mt-1 text-xs text-neutral-600">Empty: {sender.defaults[name]}</p></div>
          ))}
          <div className="sm:col-span-3"><Button type="submit" disabled={pending}>Save sender</Button></div>
        </form>
      </section>

      {(["CUSTOMER", "MERCHANT"] as const).map((audience) => (
        <section key={audience} className={box}>
          <h2 className="mb-2 text-lg font-bold">{audience === "CUSTOMER" ? "To your customers" : "To you"}</h2>
          <ul className="divide-y divide-neutral-200">
            {emails.filter((e) => e.audience === audience).map((email) => (
              <li key={email.type} className="py-3 text-sm">
                {email.optional
                  ? <label className="mb-1 flex items-center gap-2 font-semibold"><input type="checkbox" checked={email.enabled} disabled={pending} onChange={(e) => run(() => updateNotificationSettingAction(storeId, email.type, e.target.checked))} /> {email.label}</label>
                  : <p className="mb-1 font-semibold">{email.label} <span className="font-normal text-neutral-600">(always sent)</span></p>}
                <details><summary className="cursor-pointer text-neutral-700 underline">{audience === "CUSTOMER" ? "Text and preview" : "Preview"}{email.isOwn && ", your own text"}</summary><EmailEditor key={`${email.type}-${email.isOwn}`} storeId={storeId} email={email} pending={pending} run={run} /></details>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <section className={box}>
        <h2 className="mb-4 text-lg font-bold">Last 50 emails</h2>
        {logs.length === 0 ? <p className="text-sm">No emails yet.</p> : (
          <ul className="divide-y divide-neutral-200 text-sm">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span className="min-w-0 break-words"><strong>{l.label}</strong> to {l.recipient}<span className="block text-neutral-600">{l.at}{l.note && `. ${l.note}`}</span></span>
                <span className="flex items-center gap-4">{STATUS_WORDS[l.status] ?? l.status}{l.canRepeat && <button type="button" disabled={pending} className="underline disabled:opacity-50" onClick={() => run(() => resendNotificationAction(storeId, l.id))}>Send again</button>}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
