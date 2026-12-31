import type { Prisma } from "@/generated/prisma/client";

/**
 * Ready-made fields for what a shop sells: a phone needs other details than a laptop or a dish. They become
 * ordinary custom fields of the store, so the merchant can change, add and delete them. Choices from a list
 * are filters in the shop. No brand is named here.
 */
type FieldType = "TEXT" | "TEXTAREA" | "NUMBER" | "BOOLEAN" | "SELECT";
type Spec = { key: string; label: string; type: FieldType; group?: string; unit?: string; options?: string[]; top?: true };
const f = (key: string, label: string, type: FieldType, group?: string, more: Partial<Spec> = {}): Spec => ({ key, label, type, group, ...more });

const YEARS = ["6 months", "1 year", "2 years", "3 years", "No warranty"];
const WATER = ["None", "Splash proof", "Water resistant", "Waterproof"];
const display = f("display_size", "Display", "NUMBER", "Display", { unit: "inch", top: true });
const processor = f("processor", "Processor", "TEXT", "Performance");
const system = f("operating_system", "Operating system", "TEXT", "Performance");
const water = f("water_protection", "Protection against water", "SELECT", "Build", { options: WATER });
const playtime = f("playtime", "Battery life", "NUMBER", "Battery", { unit: "hours", top: true });
const bluetooth = f("bluetooth", "Bluetooth", "TEXT", "Connections");

export const SPEC_SETS = {
  product: { label: "Warranty and what is in the box", fields: [
    f("model_number", "Model number", "TEXT", "General"), f("warranty", "Warranty", "SELECT", "Warranty and box", { options: YEARS, top: true }),
    f("warranty_details", "What the warranty covers", "TEXTAREA", "Warranty and box"), f("in_the_box", "In the box", "TEXTAREA", "Warranty and box"),
  ] },
  phone: { label: "Phones and tablets", fields: [
    display, f("resolution", "Resolution", "TEXT", "Display"), processor, f("ram", "Memory", "SELECT", "Performance", { options: ["4 GB", "6 GB", "8 GB", "12 GB", "16 GB", "32 GB"], top: true }), system,
    f("rear_camera", "Main camera", "TEXT", "Camera", { top: true }), f("front_camera", "Front camera", "TEXT", "Camera"),
    f("battery_capacity", "Battery", "NUMBER", "Battery", { unit: "mAh" }), f("network", "Network", "SELECT", "Connections", { options: ["4G", "5G", "Wi-Fi only"] }), water,
  ] },
  laptop: { label: "Laptops and computers", fields: [
    display, f("resolution", "Resolution", "TEXT", "Display"), processor, f("ram", "Memory", "SELECT", "Performance", { options: ["4 GB", "6 GB", "8 GB", "12 GB", "16 GB", "32 GB"], top: true }),
    f("storage", "Storage", "SELECT", "Performance", { options: ["128 GB", "256 GB", "512 GB", "1 TB", "2 TB"], top: true }), f("graphics", "Graphics", "TEXT", "Performance"), system,
    playtime, f("weight", "Weight", "TEXT", "Build"), f("ports", "Ports", "TEXTAREA", "Connections"),
  ] },
  audio: { label: "Headphones and speakers", fields: [
    f("audio_type", "Type", "SELECT", "Sound", { options: ["Over-ear", "On-ear", "In-ear", "True wireless", "Speaker"], top: true }), f("noise_cancelling", "Noise cancelling", "BOOLEAN", "Sound"),
    f("connection", "Connection", "SELECT", "Connections", { options: ["Wireless", "Cable", "Wireless and cable"], top: true }), bluetooth, playtime, water,
  ] },
  wearable: { label: "Watches and bands", fields: [
    display, f("heart_rate", "Heart rate", "BOOLEAN", "Health"), f("gps", "GPS", "BOOLEAN", "Connections"), playtime, f("strap", "Strap", "TEXT", "Build"), water,
  ] },
  camera: { label: "Cameras", fields: [
    f("megapixels", "Resolution of photos", "NUMBER", "Camera", { unit: "MP", top: true }), f("sensor", "Sensor", "TEXT", "Camera"), f("video", "Video", "TEXT", "Camera", { top: true }), f("lens", "Lens", "TEXT", "Camera"), f("weight", "Weight", "TEXT", "Build"),
  ] },
  accessory: { label: "Accessories and parts", fields: [
    f("fits", "Fits", "TEXT", "General", { top: true }), f("connection", "Connection", "SELECT", "Connections", { options: ["Wireless", "Cable", "Wireless and cable"], top: true }), f("material", "Material", "TEXT", "Build"),
  ] },
  dish: { label: "Dishes: diet, allergens, spice", fields: [
    f("dietary", "Diet", "SELECT", undefined, { options: ["Veg", "Non-veg", "Egg", "Vegan"] }), f("spice", "Spice", "SELECT", undefined, { options: ["Mild", "Medium", "Hot"] }),
    f("allergens", "Allergens", "TEXT"), f("serves", "Serves", "TEXT"), f("calories", "Energy", "NUMBER", undefined, { unit: "kcal" }),
  ] },
  home: { label: "Things for the home", fields: [f("material", "Material", "TEXT"), f("dimensions", "Size", "TEXT"), f("care_instructions", "Care", "TEXTAREA"), f("weight", "Weight", "TEXT")] },
  street: { label: "Streetwear and sport", fields: [f("material", "Material", "TEXT"), f("fit", "Fit", "SELECT", undefined, { options: ["Slim", "Regular", "Relaxed", "Oversized"] }), f("care_instructions", "Care", "TEXTAREA")] },
  fashion: { label: "Clothes", fields: [f("fabric", "Fabric", "TEXT"), f("care_instructions", "Care instructions", "TEXTAREA")] },
} satisfies Record<string, { label: string; fields: Spec[] }>;

export type SpecSetKey = keyof typeof SPEC_SETS;
export const SPEC_SET_KEYS = Object.keys(SPEC_SETS) as [SpecSetKey, ...SpecSetKey[]];

/** Fields every new store of a template starts with. */
export const FIRST_SPEC_SET: Record<string, SpecSetKey> = { fashion: "fashion", classic: "home", minimal: "home", bold: "street", food: "dish", electronics: "product" };

/** Adds a set. `categoryId` null: for all products. Returns how many fields are new. */
export async function addSpecSetTx(tx: Prisma.TransactionClient, storeId: string, set: SpecSetKey, categoryId: string | null): Promise<number> {
  const saved = await tx.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" } });
  let next = saved.reduce((max, d) => Math.max(max, d.sortOrder + 1), 0);
  const fields: Spec[] = SPEC_SETS[set].fields;
  for (const { key } of fields) {
    const known = saved.find((d) => d.key === key);
    // "For all products" already contains this category.
    if (known && known.categoryIds.length > 0 && !(categoryId && known.categoryIds.includes(categoryId))) {
      await tx.customFieldDefinition.update({ where: { id: known.id }, data: { categoryIds: categoryId ? [...known.categoryIds, categoryId] : [] } });
    }
  }
  const fresh = fields.filter((field) => !saved.some((d) => d.key === field.key));
  await tx.customFieldDefinition.createMany({
    data: fresh.map(({ key, label, type, group, unit, options, top }) => ({
      storeId, scope: "PRODUCT" as const, key, label, fieldType: type, options: options ?? [], groupName: group ?? null, unit: unit ?? null, isHighlight: top ?? false, categoryIds: categoryId ? [categoryId] : [], sortOrder: next++,
    })),
  });
  return fresh.length;
}
