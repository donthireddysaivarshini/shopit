import { z } from "zod";
import type { ProductCardStyle } from "@/generated/prisma/client";
import { parseStoreTheme, themeSchema, type StoreTheme } from "@/lib/theme";

/**
 * The unpublished look of the templates without sections. Everything their form changes waits in
 * Store.draftTheme until it is published; the preview lays it over the live store.
 */
const CARD_STYLES = ["MINIMAL", "IMAGE_FOCUSED", "QUICK_ADD", "DETAILED"] as const satisfies readonly ProductCardStyle[];
const extrasSchema = z.object({
  productCardStyle: z.enum(CARD_STYLES),
  announcementEnabled: z.boolean(),
  announcementText: z.string().max(140).nullable(),
  announcementLink: z.string().max(500).nullable(),
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().max(250).nullable(),
});
export type SimpleExtras = z.infer<typeof extrasSchema>;
export const isCardStyle = (value: string): value is SimpleExtras["productCardStyle"] => (CARD_STYLES as readonly string[]).includes(value);

/** Also reads drafts from before the other fields were kept with the colours. */
export function readSimpleDraft(store: SimpleExtras & { theme: unknown; draftTheme: unknown }): { theme: StoreTheme; extras: SimpleExtras } {
  const { productCardStyle, announcementEnabled, announcementText, announcementLink, maintenanceMode, maintenanceMessage } = store;
  const live = { productCardStyle, announcementEnabled, announcementText, announcementLink, maintenanceMode, maintenanceMessage };
  const theme = themeSchema.safeParse(store.draftTheme);
  const extras = extrasSchema.safeParse(store.draftTheme);
  return { theme: theme.success ? theme.data : parseStoreTheme(store.theme), extras: extras.success ? extras.data : live };
}
