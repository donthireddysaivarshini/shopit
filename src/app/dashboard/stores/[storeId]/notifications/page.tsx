import { AccessDenied } from "@/components/dashboard/access-denied";
import { NotificationsManager } from "@/components/dashboard/notifications-manager";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { isPlatformEmailConfigured } from "@/lib/email/provider";
import { isStoreEmail, STORE_EMAILS, storeEmail, type StoreEmailType } from "@/lib/notifications/events";
import { readNotificationSettings } from "@/lib/store-settings";

export default async function NotificationsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "SETTINGS_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage notifications" />;
  const [store, off, own, logs] = await Promise.all([
    prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true, settings: true, profile: { select: { supportEmail: true } }, owner: { select: { email: true } } } }),
    prisma.notificationSetting.findMany({ where: { storeId, emailEnabled: false } }),
    prisma.notificationTemplate.findMany({ where: { storeId, channel: "EMAIL" } }),
    prisma.notificationLog.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Notifications</h1>
        <p className="mt-1 text-sm text-neutral-600">Emails to your customers and to you. Your store name is the sender.</p>
      </div>
      {!isPlatformEmailConfigured() && <p role="alert" className="rounded-xl border-2 border-neutral-900 p-4 text-sm">Emails are not being sent: no email service is connected to Shopit yet.</p>}
      <NotificationsManager
        storeId={storeId}
        sender={{ ...readNotificationSettings(store.settings), defaults: { senderName: store.name, replyTo: store.profile?.supportEmail ?? "none", alertEmail: store.owner.email ?? "" } }}
        emails={(Object.keys(STORE_EMAILS) as StoreEmailType[]).map((type) => {
          const { label, audience, optional, subject, body } = storeEmail(type);
          const text = own.find((t) => t.eventType === type);
          return { type, label, audience, optional: optional === true, enabled: !off.some((o) => o.eventType === type), subject: text?.subject ?? subject, body: text?.body ?? body, isOwn: Boolean(text) };
        })}
        logs={logs.map((l) => ({
          id: l.id, label: isStoreEmail(l.eventType) ? storeEmail(l.eventType).label : l.eventType.toLowerCase().replace(/_/g, " "), recipient: l.recipient, status: l.status, note: l.errorMessage, canRepeat: isStoreEmail(l.eventType) && !["QUEUED", "SENDING"].includes(l.status),
          at: l.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }),
        }))}
      />
    </div>
  );
}
