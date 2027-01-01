import { formatPaise } from "@/lib/money";

export type PolicyTemplateInput = {
  storeName: string;
  businessLegalName?: string | null;
  supportEmail: string;
  supportPhone?: string | null;
  cityState?: string | null;
  returns?: { enabled: boolean; windowDays: number; exchangeEnabled: boolean; exchangeWindowDays?: number; problemDays?: number; conditions?: string };
  shipping?: { flatInPaise: number; freeFromInPaise: number };
  grievance?: string | null;
};

/** The five policies of every store. Payment companies ask for them before live payments. */
export const POLICY_TYPES = [
  { type: "SHIPPING", slug: "shipping-policy", name: "Shipping" },
  { type: "RETURNS_REFUNDS", slug: "refund-policy", name: "Returns and refunds" },
  { type: "CANCELLATION", slug: "cancellation-policy", name: "Cancellation" },
  { type: "PRIVACY", slug: "privacy-policy", name: "Privacy" },
  { type: "TERMS", slug: "terms-of-service", name: "Terms" },
] as const;
export type PolicyType = (typeof POLICY_TYPES)[number]["type"];

export type GeneratedPolicy = {
  slug: (typeof POLICY_TYPES)[number]["slug"];
  type: PolicyType;
  title: string;
  contentMd: string;
};

export function generateDefaultPolicies(input: PolicyTemplateInput): GeneratedPolicy[] {
  const entity = input.businessLegalName?.trim() || input.storeName;
  const contactLine = [
    `Email: ${input.supportEmail}`,
    input.supportPhone ? `Phone/WhatsApp: ${input.supportPhone}` : null,
    input.cityState ? `Location: ${input.cityState}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  const { flatInPaise = 0, freeFromInPaise = 0 } = input.shipping ?? {};
  const charge = flatInPaise === 0 ? "The charge for your delivery is shown at checkout before you pay." : `${formatPaise(flatInPaise)} per order${freeFromInPaise > 0 ? `, free from ${formatPaise(freeFromInPaise)}` : ""}. The final charge is shown at checkout before you pay.`;
  const { enabled: takesReturns, windowDays, exchangeEnabled, exchangeWindowDays = windowDays, problemDays = 2, conditions = "" } = input.returns ?? { enabled: true, windowDays: 7, exchangeEnabled: false };
  const reportWithin = problemDays === 2 ? "48 hours" : problemDays === 1 ? "1 day" : `${problemDays} days`;

  return [
    {
      slug: "refund-policy",
      type: "RETURNS_REFUNDS",
      title: "Returns & Refund Policy",
      contentMd: `At ${input.storeName} (operated by ${entity}), customer satisfaction is our priority.\n\n1. Returns: ${takesReturns ? `Unused items in their original packaging can be returned within ${windowDays} days of delivery. Products whose page says that they cannot be returned are excluded.` : "We do not take back items because of a change of mind."}${exchangeEnabled ? ` Exchanges: you can ask for another size or colour within ${exchangeWindowDays} days of delivery.` : ""}${conditions ? ` Conditions: ${conditions}` : ""}\n2. Damaged or wrong items: Report it from your order, with photos, within ${reportWithin} of delivery. This is also possible when we do not take returns. We look at every report and answer you.\n3. How to ask: Open your order in your account or from your order email, or write to ${input.supportEmail}.\n4. Refunds: After we have received and checked the item, prepaid orders are refunded to the original payment method. For cash on delivery we contact you to arrange the refund.\n5. Exceptions: Perishable goods, opened personal care items and made-to-order products cannot be returned unless they are defective.\n\nContact Us: ${contactLine}`,
    },
    {
      slug: "shipping-policy",
      type: "SHIPPING",
      title: "Shipping Policy",
      contentMd: `${input.storeName} dispatches orders across India through verified courier partners.\n\n1. Processing Time: In-stock orders are packed and dispatched within 1–2 business days.\n2. Delivery Timeline: Metro cities typically receive orders in 3–5 business days; other serviceable pincodes take 5–8 business days.\n3. Tracking: Once shipped, we send you the tracking number by email.\n4. Delivery charge: ${charge}\n\nShipping Support: ${contactLine}`,
    },
    {
      slug: "cancellation-policy",
      type: "CANCELLATION",
      title: "Cancellation Policy",
      contentMd: `You can cancel an order at ${input.storeName} until it has been handed to the courier.\n\n1. How to cancel: Write to ${input.supportEmail} with your order number.\n2. After dispatch: An order on its way cannot be cancelled. You can refuse the parcel or return it under our returns policy.\n3. Refund: For a cancelled order that was paid online, the full amount goes back to the original payment method.\n4. Cancellation by us: If an item is not available, we cancel the order, tell you, and return the amount paid.\n\nContact Us: ${contactLine}`,
    },
    {
      slug: "privacy-policy",
      type: "PRIVACY",
      title: "Privacy Policy",
      contentMd: `${entity} ("${input.storeName}") respects your privacy and handles personal data in accordance with applicable Indian data protection laws.\n\n1. Information We Collect: Name, email address, phone number, delivery address, and order details required to fulfill purchases.\n2. Payment Security: All online payments are processed securely by PCI-DSS compliant Indian payment gateways. We never store your card or UPI PIN details.\n3. Sharing: We share only necessary delivery details with our shipping and payment partners to complete your order.\n4. Data Deletion: To request access or deletion of your order contact data, email ${input.supportEmail}.\n\nGrievance Contact: ${input.grievance ?? contactLine}`,
    },
    {
      slug: "terms-of-service",
      type: "TERMS",
      title: "Terms of Service",
      contentMd: `Welcome to ${input.storeName}, operated by ${entity}.\n\n1. Pricing & GST: All prices are listed in Indian Rupees (INR). Applicable GST is included or itemized at checkout.\n2. Orders & Cancellation: We reserve the right to cancel unfulfilled orders due to stock unavailability or payment verification failure, with immediate refund of prepaid amounts.\n3. Governing Law: These terms are governed by the laws of India.\n\nSupport: ${contactLine}`,
    },
  ];
}
