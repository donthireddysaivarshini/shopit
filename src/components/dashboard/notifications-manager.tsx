"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendTestNotificationAction, updateNotificationSettingAction } from "@/lib/actions/notification-actions";
import type { NotificationEventType } from "@/lib/notifications/channels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type NotificationSettingRow = {
  eventType: NotificationEventType;
  label: string;
  emailEnabled: boolean;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
};

export type NotificationLogRow = {
  id: string;
  eventType: string;
  channel: string;
  recipient: string;
  status: string;
  createdAt: string;
};

export function NotificationsManager({
  storeId,
  settings,
  logs,
}: {
  storeId: string;
  settings: NotificationSettingRow[];
  logs: NotificationLogRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [testEmail, setTestEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="space-y-8">
      {msg && <p className="rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-medium">{msg}</p>}

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Event channels</h2>
        <div className="space-y-3">
          {settings.map((s) => (
            <div key={s.eventType} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 p-4 text-sm">
              <span className="font-semibold text-neutral-900">{s.label}</span>
              <div className="flex flex-wrap items-center gap-4">
                {(["emailEnabled", "smsEnabled", "whatsappEnabled"] as const).map((key) => (
                  <label key={key} className="flex items-center gap-1.5 text-xs font-medium text-neutral-700">
                    <input
                      type="checkbox"
                      checked={s[key]}
                      disabled={pending}
                      onChange={(e) => {
                        const next = {
                          emailEnabled: s.emailEnabled,
                          smsEnabled: s.smsEnabled,
                          whatsappEnabled: s.whatsappEnabled,
                          [key]: e.target.checked,
                        };
                        startTransition(async () => {
                          await updateNotificationSettingAction(storeId, s.eventType, next);
                          setMsg(`Updated ${s.label}.`);
                          router.refresh();
                        });
                      }}
                    />
                    {key === "emailEnabled" ? "Email" : key === "smsEnabled" ? "SMS" : "WhatsApp"}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 flex max-w-md gap-2">
          <Input
            type="email"
            placeholder="test@example.com"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={pending || !testEmail.trim()}
            onClick={() =>
              startTransition(async () => {
                const res = await sendTestNotificationAction(storeId, "ORDER_CONFIRMED", testEmail);
                setMsg(`Sent ${res.sentCount} test notification(s).`);
                router.refresh();
              })
            }
          >
            Send test email
          </Button>
        </div>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Recent notification logs</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-neutral-500">No notifications sent yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {logs.map((l) => (
              <div key={l.id} className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2">
                <span>
                  <span className="font-semibold">{l.eventType}</span> ({l.channel}) → {l.recipient}
                </span>
                <span className="font-semibold text-neutral-700">{l.status}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
