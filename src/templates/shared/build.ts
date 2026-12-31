import { PAGE_TEMPLATES, type AnySectionDef, type DesignKey, type SectionInstance, type SectionList, type SettingsGroup, type StoredSettings, type TemplateManifest, type ThemeDocument } from "../core/define";
import { defaultSettings, newSection } from "../core/document";
import { GLOBALS } from "./globals";
import * as sections from "./sections";

type GroupId = (typeof GLOBALS)[number]["id"];
/** First values that differ from the shared ones, by group and setting. */
export type Look = Partial<Record<GroupId, StoredSettings>>;

export const list = (entries: [string, SectionInstance][]): SectionList => ({ order: entries.map(([id]) => id), sections: Object.fromEntries(entries) });
export const section = (def: Parameters<typeof newSection>[0], settings?: StoredSettings): SectionInstance => newSection(def, settings);
/** Blocks of a section with their first settings. */
export function withBlocks(instance: SectionInstance, def: AnySectionDef, blocks: { type: string; settings?: StoredSettings }[]): SectionInstance {
  const entries = blocks.map(({ type, settings }, i) => {
    const block = def.blocks.find((b: { type: string }) => b.type === type)!;
    return [`${type}-${i + 1}`, { type, settings: { ...defaultSettings(block.settings), ...settings } }] as const;
  });
  return { ...instance, blocks: Object.fromEntries(entries), blockOrder: entries.map(([id]) => id) };
}

function globalsOf(look: Look): readonly SettingsGroup[] {
  return GLOBALS.map((group) => ({
    ...group,
    settings: group.settings.map((def) => {
      const own = look[group.id]?.[def.id];
      return own === undefined ? def : { ...def, default: own };
    }),
  })) as readonly SettingsGroup[];
}

const MAIN = {
  collection: "collection_main", product: "product_main", search: "search_main", cart: "cart_main", page: "page_main", policy: "policy_main", notFound: "not_found_main",
} as const;

/**
 * One template: the shared engine with its own first look, own sections and own first pages. A section
 * with the type of a shared one replaces it.
 */
export function createTemplate(input: {
  key: DesignKey; name: string; look?: Look; sections?: Record<string, AnySectionDef>;
  /** Shared sections this template does not offer. */
  without?: string[];
  home: (defs: Record<string, AnySectionDef>) => [string, SectionInstance][];
  /** Sections before and after the main part of a page. */
  pages?: (defs: Record<string, AnySectionDef>) => Partial<Record<keyof typeof MAIN, { main?: StoredSettings; before?: [string, SectionInstance][]; after?: [string, SectionInstance][] }>>;
  header?: StoredSettings;
  announcement?: StoredSettings;
  footer?: (defs: Record<string, AnySectionDef>) => SectionInstance;
}): TemplateManifest {
  const defs: Record<string, AnySectionDef> = Object.fromEntries(
    [...Object.values(sections as unknown as Record<string, AnySectionDef>).filter((d) => !input.without?.includes(d.type)), ...Object.values(input.sections ?? {})].map((d) => [d.type, d])
  );
  const globals = globalsOf(input.look ?? {});
  const preset = (): ThemeDocument => {
    const pages = input.pages?.(defs) ?? {};
    const page = (key: keyof typeof MAIN) => {
      const { main, before = [], after = [] } = pages[key] ?? {};
      return list([...before, ["main", section(defs[MAIN[key]], main)], ...after]);
    };
    return {
      schemaVersion: 1,
      settings: Object.fromEntries(globals.map((g) => [g.id, defaultSettings(g.settings)])),
      groups: {
        header: list([["announcement", section(defs.announcement_bar, input.announcement)], ["header", section(defs.header, input.header)]]),
        footer: list([["footer", input.footer?.(defs) ?? section(defs.footer)]]),
      },
      templates: Object.fromEntries(PAGE_TEMPLATES.map((key) => [key, key === "home" ? list(input.home(defs)) : page(key)])) as ThemeDocument["templates"],
    };
  };
  return { key: input.key, name: input.name, schemaVersion: 1, globals, sections: defs, migrations: [], preset };
}
