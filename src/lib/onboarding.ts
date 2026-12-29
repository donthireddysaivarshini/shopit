export const BUSINESS_CATEGORIES = [
  "Apparel & Fashion",
  "Food & Beverage",
  "Electronics & Gadgets",
  "Beauty & Personal Care",
  "Home & Living",
  "Handicrafts & Artisans",
  "Health & Wellness",
  "General Retail",
] as const;

export type SampleProductPreset = {
  name: string;
  description: string;
  priceInPaise: number;
  inventory: number;
  images: string[];
};

const SAMPLE_CATALOG_BY_CATEGORY: Record<string, SampleProductPreset[]> = {
  "Apparel & Fashion": [
    {
      name: "Handloom Cotton Kurta (Indigo)",
      description: "Breathable 100% handspun cotton kurta crafted for all-day Indian weather.",
      priceInPaise: 149900,
      inventory: 25,
      images: ["https://picsum.photos/seed/shopit-kurta/800/800"],
    },
    {
      name: "Classic Oversized Tee",
      description: "240 GSM combed cotton jersey with reinforced collar rib.",
      priceInPaise: 79900,
      inventory: 40,
      images: ["https://picsum.photos/seed/shopit-tee/800/800"],
    },
    {
      name: "Canvas Everyday Tote",
      description: "Heavyweight 16oz organic cotton tote with inner zip pocket.",
      priceInPaise: 59900,
      inventory: 30,
      images: ["https://picsum.photos/seed/shopit-tote/800/800"],
    },
  ],
  "Food & Beverage": [
    {
      name: "Coorg Estate Single-Origin Coffee (250g)",
      description: "Medium roast arabica beans with cocoa and toasted hazelnut notes.",
      priceInPaise: 49900,
      inventory: 35,
      images: ["https://picsum.photos/seed/shopit-coffee/800/800"],
    },
    {
      name: "Kashmiri Saffron Kahwa Mix",
      description: "Aromatic green tea blend with cardamom, almonds, and pure saffron strands.",
      priceInPaise: 64900,
      inventory: 20,
      images: ["https://picsum.photos/seed/shopit-tea/800/800"],
    },
    {
      name: "Raw Wildflower Honey (500g)",
      description: "Unprocessed Himalayan wildflower honey, lab-tested for purity.",
      priceInPaise: 39900,
      inventory: 30,
      images: ["https://picsum.photos/seed/shopit-honey/800/800"],
    },
  ],
  "Electronics & Gadgets": [
    {
      name: "65W GaN Fast Wall Charger",
      description: "Dual USB-C + USB-A PD charger compatible with laptops, tablets, and phones.",
      priceInPaise: 199900,
      inventory: 30,
      images: ["https://picsum.photos/seed/shopit-gan/800/800"],
    },
    {
      name: "Braided USB-C to USB-C Cable (1.5m)",
      description: "100W E-marker certified nylon-braided fast charging cable.",
      priceInPaise: 49900,
      inventory: 50,
      images: ["https://picsum.photos/seed/shopit-cable/800/800"],
    },
    {
      name: "Aluminum Foldable Laptop Stand",
      description: "Ergonomic 6-angle ventilated stand for 13–16 inch laptops.",
      priceInPaise: 129900,
      inventory: 20,
      images: ["https://picsum.photos/seed/shopit-stand/800/800"],
    },
  ],
};

const DEFAULT_SAMPLES: SampleProductPreset[] = [
  {
    name: "Signature Best-Seller Item",
    description: "Replace this sample product with your flagship item photo, description, and pricing.",
    priceInPaise: 99900,
    inventory: 25,
    images: ["https://picsum.photos/seed/shopit-sample-1/800/800"],
  },
  {
    name: "Everyday Starter Pack",
    description: "Popular bundle option ideal for new shoppers discovering your brand.",
    priceInPaise: 149900,
    inventory: 15,
    images: ["https://picsum.photos/seed/shopit-sample-2/800/800"],
  },
  {
    name: "Artisan Gift Box",
    description: "Curated gift-ready box crafted for festivals and special occasions.",
    priceInPaise: 199900,
    inventory: 10,
    images: ["https://picsum.photos/seed/shopit-sample-3/800/800"],
  },
];

export function getSampleProductsForCategory(category?: string | null): SampleProductPreset[] {
  if (!category) return DEFAULT_SAMPLES;
  return SAMPLE_CATALOG_BY_CATEGORY[category] ?? DEFAULT_SAMPLES;
}

export type ReadinessCheck = {
  id: string;
  label: string;
  passed: boolean;
  requiredForLaunch: boolean;
  step: number;
};

export function computeStoreReadiness(input: {
  ownerVerified: boolean;
  activeProductCount: number;
  policyCount: number;
  hasSupportContact: boolean;
  hasShippingConfigured: boolean;
  /** Null or missing: the seller has no GST number, so nothing is asked. */
  productsWithoutGst?: number | null;
}): {
  score: number;
  canGoLive: boolean;
  checks: ReadinessCheck[];
} {
  const checks: ReadinessCheck[] = [
    {
      id: "verified_owner",
      label: "Verify your email address or mobile number",
      passed: input.ownerVerified,
      requiredForLaunch: true,
      step: 1,
    },
    {
      id: "active_product",
      label: "Add at least 1 active product",
      passed: input.activeProductCount > 0,
      requiredForLaunch: true,
      step: 3,
    },
    {
      id: "policies",
      label: "Generate Refund, Privacy, Terms & Shipping policies",
      passed: input.policyCount >= 4,
      requiredForLaunch: false,
      step: 5,
    },
    {
      id: "support_contact",
      label: "Add customer support email or WhatsApp",
      passed: input.hasSupportContact,
      requiredForLaunch: false,
      step: 5,
    },
    {
      id: "shipping_setup",
      label: "Configure dispatch pincode & shipping rates",
      passed: input.hasShippingConfigured,
      requiredForLaunch: false,
      step: 6,
    },
    ...(input.productsWithoutGst == null
      ? []
      : [{
          id: "gst_rates",
          label: input.productsWithoutGst > 0 ? `Add HSN code and GST rate to ${input.productsWithoutGst} product(s); invoices need them` : "HSN code and GST rate of every product",
          passed: input.productsWithoutGst === 0, requiredForLaunch: false, step: 3,
        }]),
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);
  const canGoLive = checks.filter((c) => c.requiredForLaunch).every((c) => c.passed);

  return { score, canGoLive, checks };
}
