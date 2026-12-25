import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import {
  NotificationsManager,
  type NotificationSettingRow,
} from "@/components/dashboard/notifications-manager";
import type { NotificationEventType } from "@/lib/notifications/channels";

const EVENTS: Array<{ eventType: NotificationEventType; label: string }> = [
  { eventType: "ORDER_CONFIRMED", label: "Order confirmed" },
  { eventType: "ORDER_SHIPPED", label: "Order shipped" },
  { eventType: "ORDER_DELIVERED", label: "Order delivered" },
  { eventType: "ABANDONED_CART", label: "Abandoned cart recovery" },
];

export default async function NotificationsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage notifications" />;
  }

  const [rows, logs] = await Promise.all([
    prisma.notificationSetting.findMany({ where: { storeId } }),
    prisma.notificationLog.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const byType = new Map(rows.map((r) => [r.eventType, r]));

  const settings: NotificationSettingRow[] = EVENTS.map((e) => {
    const existing = byType.get(e.eventType);
    return {
      eventType: e.eventType,
      label: e.label,
      emailEnabled: existing?.emailEnabled ?? true,
      smsEnabled: existing?.smsEnabled ?? false,
      whatsappEnabled: existing?.whatsappEnabled ?? false,
    };
  });

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Notifications</h1>
        <p className="mt-1 text-sm text-neutral-500">Configure Email, SMS (MSG91/DLT), and WhatsApp alerts.</p>
      </div>
      <NotificationsManager
        storeId={storeId}
        settings={settings}
        logs={logs.map((l) => ({
          id: l.id,
          eventType: l.eventType,
          channel: l.channel,
          recipient: l.recipient,
          status: l.status,
          createdAt: l.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
