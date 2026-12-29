import { prisma } from "@/lib/db";

export type NotificationChannelType = "EMAIL" | "SMS" | "WHATSAPP";
export type NotificationEventType = "ORDER_CONFIRMED" | "ORDER_SHIPPED" | "ORDER_DELIVERED" | "ABANDONED_CART";

export interface NotificationChannel {
  readonly providerName: string;
  send(input: {
    to: string;
    subject?: string;
    body: string;
    dltTemplateId?: string | null;
  }): Promise<{ ok: boolean; error?: string }>;
}

export function renderNotificationTemplate(
  template: string,
  vars: Record<string, string | number | undefined>
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
    const val = vars[key];
    return val === undefined || val === null ? "" : String(val);
  });
}

export class MockNotificationChannel implements NotificationChannel {
  readonly providerName = "MOCK";
  async send(input: { to: string; subject?: string; body: string }): Promise<{ ok: boolean; error?: string }> {
    // A mock never reports success in production (rule 8, AC-NOT).
    if (process.env.NODE_ENV === "production") {
      return { ok: false, error: "No message provider is connected." };
    }
    console.info(`[NOTIFY:MOCK] to=${input.to} subject="${input.subject ?? ""}" body="${input.body.slice(0, 80)}"`);
    return { ok: true };
  }
}

export class Msg91NotificationChannel implements NotificationChannel {
  readonly providerName = "MSG91";
  constructor(private readonly authKey: string, private readonly senderId: string) {}

  async send(input: { to: string; body: string; dltTemplateId?: string | null }): Promise<{ ok: boolean; error?: string }> {
    if (!this.authKey || !input.dltTemplateId) {
      return { ok: false, error: "MSG91 authKey or DLT template ID missing." };
    }
    const res = await fetch("https://control.msg91.com/api/v5/flow/", {
      method: "POST",
      headers: { "Content-Type": "application/json", authkey: this.authKey },
      body: JSON.stringify({
        template_id: input.dltTemplateId,
        sender: this.senderId,
        recipients: [{ mobiles: input.to.replace(/^\+/, ""), message: input.body }],
      }),
    });
    return res.ok ? { ok: true } : { ok: false, error: `MSG91 HTTP ${res.status}` };
  }
}

export class WhatsAppCloudNotificationChannel implements NotificationChannel {
  readonly providerName = "WHATSAPP_CLOUD";
  constructor(private readonly accessToken: string, private readonly phoneNumberId: string) {}

  async send(input: { to: string; body: string }): Promise<{ ok: boolean; error?: string }> {
    if (!this.accessToken || !this.phoneNumberId) {
      return { ok: false, error: "WhatsApp Cloud API credentials missing." };
    }
    const res = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(this.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: input.to.replace(/\D/g, ""),
        type: "text",
        text: { body: input.body },
      }),
    });
    return res.ok ? { ok: true } : { ok: false, error: `WhatsApp HTTP ${res.status}` };
  }
}

export const DEFAULT_NOTIFICATION_BODIES: Record<NotificationEventType, { subject: string; body: string }> = {
  ORDER_CONFIRMED: {
    subject: "Order {{orderNumber}} confirmed",
    body: "Hi {{customerName}}, your order {{orderNumber}} for {{total}} is confirmed!",
  },
  ORDER_SHIPPED: {
    subject: "Order {{orderNumber}} shipped",
    body: "Hi {{customerName}}, your order {{orderNumber}} has shipped. Tracking: {{trackingNumber}}.",
  },
  ORDER_DELIVERED: {
    subject: "Order {{orderNumber}} delivered",
    body: "Hi {{customerName}}, your order {{orderNumber}} has been delivered. Thank you for shopping!",
  },
  ABANDONED_CART: {
    subject: "You left items in your cart",
    body: "Hi {{customerName}}, complete your order before items sell out!",
  },
};

export async function dispatchStoreNotification(input: {
  storeId: string;
  orderId?: string;
  eventType: NotificationEventType;
  email?: string | null;
  phone?: string | null;
  vars: Record<string, string | number | undefined>;
  isMarketing?: boolean;
}): Promise<{ sentCount: number; skippedCount: number }> {
  const setting = await prisma.notificationSetting.findUnique({
    where: { storeId_eventType: { storeId: input.storeId, eventType: input.eventType } },
  });

  const emailOn = setting ? setting.emailEnabled : true;
  const smsOn = setting ? setting.smsEnabled : false;
  const waOn = setting ? setting.whatsappEnabled : false;

  const templates = await prisma.notificationTemplate.findMany({
    where: { storeId: input.storeId, eventType: input.eventType },
  });

  let sentCount = 0;
  let skippedCount = 0;

  const defaults = DEFAULT_NOTIFICATION_BODIES[input.eventType];
  const mockChannel = new MockNotificationChannel();

  if (emailOn && input.email) {
    if (input.isMarketing) {
      const sub = await prisma.newsletterSubscriber.findUnique({
        where: { storeId_email: { storeId: input.storeId, email: input.email.toLowerCase() } },
      });
      if (sub?.unsubscribedAt) {
        await prisma.notificationLog.create({
          data: {
            storeId: input.storeId,
            orderId: input.orderId,
            eventType: input.eventType,
            channel: "EMAIL",
            recipient: input.email,
            status: "SKIPPED_UNSUBSCRIBED",
            provider: "MOCK",
          },
        });
        skippedCount += 1;
        return { sentCount, skippedCount };
      }
    }

    const tpl = templates.find((t) => t.channel === "EMAIL");
    const subject = renderNotificationTemplate(tpl?.subject || defaults.subject, input.vars);
    const body = renderNotificationTemplate(tpl?.body || defaults.body, input.vars);
    const res = await mockChannel.send({ to: input.email, subject, body });
    await prisma.notificationLog.create({
      data: {
        storeId: input.storeId,
        orderId: input.orderId,
        eventType: input.eventType,
        channel: "EMAIL",
        recipient: input.email,
        status: res.ok ? "SENT" : "FAILED",
        provider: mockChannel.providerName,
        sentAt: res.ok ? new Date() : null, errorMessage: res.error ?? null,
      },
    });
    if (res.ok) sentCount += 1;
  }

  if (smsOn && input.phone) {
    const tpl = templates.find((t) => t.channel === "SMS");
    const body = renderNotificationTemplate(tpl?.body || defaults.body, input.vars);
    const res = await mockChannel.send({ to: input.phone, body });
    await prisma.notificationLog.create({
      data: {
        storeId: input.storeId,
        orderId: input.orderId,
        eventType: input.eventType,
        channel: "SMS",
        recipient: input.phone,
        status: res.ok ? "SENT" : "FAILED",
        provider: mockChannel.providerName,
        sentAt: res.ok ? new Date() : null, errorMessage: res.error ?? null,
      },
    });
    if (res.ok) sentCount += 1;
  }

  if (waOn && input.phone) {
    const tpl = templates.find((t) => t.channel === "WHATSAPP");
    const body = renderNotificationTemplate(tpl?.body || defaults.body, input.vars);
    const res = await mockChannel.send({ to: input.phone, body });
    await prisma.notificationLog.create({
      data: {
        storeId: input.storeId,
        orderId: input.orderId,
        eventType: input.eventType,
        channel: "WHATSAPP",
        recipient: input.phone,
        status: res.ok ? "SENT" : "FAILED",
        provider: mockChannel.providerName,
        sentAt: res.ok ? new Date() : null, errorMessage: res.error ?? null,
      },
    });
    if (res.ok) sentCount += 1;
  }

  return { sentCount, skippedCount };
}
