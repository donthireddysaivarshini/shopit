import type { ProductCardData, ResolvedLink, ResolvedSettings, SettingDef } from "./settings";

export const PAGE_TEMPLATES = ["home", "collection", "product", "search", "cart", "page", "policy", "notFound"] as const;
export type PageTemplateKey = (typeof PAGE_TEMPLATES)[number];
export const GROUPS = ["header", "footer"] as const;
export type GroupKey = (typeof GROUPS)[number];
export type PlaceKey = PageTemplateKey | GroupKey;

export type BlockDef = { type: string; name: string; max: number; settings: readonly SettingDef[] };

/** Products a section shows besides those it refers to directly. */
export type ProductQuery =
  | { source: "collection"; collection: string; limit: number }
  | { source: "newest" | "best_selling" | "on_sale"; limit: number }
  | { source: "manual"; productIds: readonly string[]; limit: number };

export type StoredSettings = Record<string, unknown>;

export type SectionDef<S extends readonly SettingDef[] = readonly SettingDef[], B extends readonly BlockDef[] = readonly BlockDef[]> = {
  type: string;
  name: string;
  /** Where a merchant may add it. */
  allowedIn: readonly PlaceKey[];
  /** How many per page. */
  max: number;
  /** Belongs to its page: cannot be removed or added twice. */
  required?: boolean;
  settings: S;
  blocks: B;
  /** Blocks a new section starts with. */
  startWith?: readonly { type: B[number]["type"]; settings?: StoredSettings }[];
  products?: (settings: StoredSettings) => ProductQuery | null;
  /** Nothing to show: hidden from shoppers, a placeholder in the editor. */
  isEmpty?: (section: ResolvedSection<S, B>) => boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a list of sections, each with its own settings type
export type AnySectionDef = SectionDef<any, any>;

export type ResolvedBlock<B extends readonly BlockDef[] = readonly BlockDef[]> = {
  [K in B[number] as K["type"]]: { id: string; type: K["type"]; settings: ResolvedSettings<K["settings"]> };
}[B[number]["type"]];

export type ResolvedSection<S extends readonly SettingDef[] = readonly SettingDef[], B extends readonly BlockDef[] = readonly BlockDef[]> = {
  id: string;
  type: string;
  settings: ResolvedSettings<S>;
  blocks: ResolvedBlock<B>[];
  products: ProductCardData[];
  /** The page that lists all products of the section's source. */
  sourceLink: ResolvedLink | null;
};

/** What the React component of a section receives. */
export type SectionOf<D> = D extends SectionDef<infer S, infer B> ? ResolvedSection<S, B> : never;

export function defineSection<const S extends readonly SettingDef[], const B extends readonly BlockDef[] = readonly []>(
  def: Omit<SectionDef<S, B>, "blocks" | "max"> & { blocks?: B; max?: number }
): SectionDef<S, B> {
  return { max: 25, ...def, blocks: def.blocks ?? ([] as unknown as B) };
}

export type SettingsGroup = { id: string; label: string; settings: readonly SettingDef[] };

export type Migration = { from: number; up: (document: Record<string, unknown>) => Record<string, unknown> };

export type TemplateManifest = {
  key: string;
  name: string;
  schemaVersion: number;
  globals: readonly SettingsGroup[];
  sections: Readonly<Record<string, AnySectionDef>>;
  migrations: readonly Migration[];
  preset: () => ThemeDocument;
};

// ---------- The saved document (THEME_CUSTOMIZATION_ARCHITECTURE §5) ----------

export type BlockInstance = { type: string; disabled?: boolean; settings: StoredSettings };
export type SectionInstance = {
  type: string;
  disabled?: boolean;
  settings: StoredSettings;
  blockOrder?: string[];
  blocks?: Record<string, BlockInstance>;
};
export type SectionList = { order: string[]; sections: Record<string, SectionInstance> };
export type ThemeDocument = {
  schemaVersion: number;
  settings: Record<string, StoredSettings>;
  groups: Record<GroupKey, SectionList>;
  templates: Record<PageTemplateKey, SectionList>;
};
