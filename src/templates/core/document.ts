import { z } from "zod";
import {
  GROUPS,
  PAGE_TEMPLATES,
  type BlockDef,
  type BlockInstance,
  type PlaceKey,
  type AnySectionDef,
  type SectionInstance,
  type SectionList,
  type StoredSettings,
  type TemplateManifest,
  type ThemeDocument,
} from "./define";
import { isBlank, settingSchema, type SettingDef } from "./settings";

export const MAX_DOCUMENT_BYTES = 256 * 1024;
export const MAX_SECTIONS_PER_PAGE = 25;

/** Where a problem is, so the editor can lead the merchant to it. */
export type ThemeProblem = { place: PlaceKey | "settings"; sectionId?: string; blockId?: string; settingId?: string; message: string };

const instanceId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const blockShape = z.object({ type: z.string().max(60), disabled: z.boolean().optional(), settings: z.record(z.string(), z.unknown()).default({}) });
const sectionShape = blockShape.extend({ blockOrder: z.array(instanceId).optional(), blocks: z.record(instanceId, blockShape).optional() });
const listShape = z.object({ order: z.array(instanceId), sections: z.record(instanceId, sectionShape) });
const documentShape = z.object({
  schemaVersion: z.number().int().min(1),
  settings: z.record(z.string(), z.record(z.string(), z.unknown())),
  groups: z.object({ header: listShape, footer: listShape }),
  templates: z.object(Object.fromEntries(PAGE_TEMPLATES.map((key) => [key, listShape]))),
});

export function defaultSettings(defs: readonly SettingDef[]): StoredSettings {
  return Object.fromEntries(defs.map((def) => [def.id, structuredClone(def.default)]));
}

/** Known settings only; a value that is wrong or missing becomes the default. */
function tolerantSettings(defs: readonly SettingDef[], stored: unknown): StoredSettings {
  const raw = stored && typeof stored === "object" ? (stored as StoredSettings) : {};
  return Object.fromEntries(
    defs.map((def) => {
      const parsed = settingSchema(def).safeParse(raw[def.id]);
      return [def.id, parsed.success ? parsed.data : structuredClone(def.default)];
    })
  );
}

export function placeList(document: ThemeDocument, place: PlaceKey): SectionList {
  return place === "header" || place === "footer" ? document.groups[place] : document.templates[place];
}

const requiredTypes = (manifest: TemplateManifest, place: PlaceKey): AnySectionDef[] =>
  Object.values(manifest.sections).filter((def) => def.required && def.allowedIn.includes(place));

export function newSection(def: AnySectionDef, settings: StoredSettings = {}): SectionInstance {
  const blocks = (def.startWith ?? []).map((start: { type: string; settings?: StoredSettings }, i: number): [string, BlockInstance] => {
    const block = def.blocks.find((b: BlockDef) => b.type === start.type)!;
    return [`${start.type}-${i + 1}`, { type: start.type, settings: { ...defaultSettings(block.settings), ...start.settings } }];
  });
  return {
    type: def.type,
    settings: { ...defaultSettings(def.settings), ...settings },
    ...(def.blocks.length > 0 ? { blockOrder: blocks.map(([id]) => id), blocks: Object.fromEntries(blocks) } : {}),
  };
}

/** Brings a saved document to the version of the code. Each step runs on a copy. */
export function migrateDocument(manifest: TemplateManifest, stored: unknown): Record<string, unknown> {
  let document = structuredClone((stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>);
  let version = Number(document.schemaVersion) || 1;
  while (version < manifest.schemaVersion) {
    const step = manifest.migrations.find((m) => m.from === version);
    if (!step) throw new Error(`Template "${manifest.key}" has no migration from version ${version}.`);
    document = step.up(document);
    version++;
  }
  return { ...document, schemaVersion: manifest.schemaVersion };
}

/**
 * Reads any stored document for rendering. It never fails: wrong values become defaults, unknown
 * sections are left out and a missing required section is put back, so no saved mistake can take a
 * shop offline.
 */
export function readDocument(manifest: TemplateManifest, stored: unknown): ThemeDocument {
  const raw = migrateDocument(manifest, stored);
  const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
  const names = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string"))] : []);

  const readList = (value: unknown, place: PlaceKey): SectionList => {
    const stored = record(value);
    const sections: Record<string, SectionInstance> = {};
    const counts = new Map<string, number>();
    for (const id of names(stored.order).slice(0, MAX_SECTIONS_PER_PAGE)) {
      const section = record(record(stored.sections)[id]);
      const type = String(section.type);
      const def: AnySectionDef | undefined = Object.hasOwn(manifest.sections, type) ? manifest.sections[type] : undefined;
      const count = counts.get(String(section.type)) ?? 0;
      if (!def || !def.allowedIn.includes(place) || count >= def.max) continue;
      counts.set(def.type, count + 1);
      const used = new Map<string, number>();
      const blocks: Record<string, BlockInstance> = {};
      for (const blockId of names(section.blockOrder)) {
        const block = record(record(section.blocks)[blockId]);
        const blockDef = def.blocks.find((b: BlockDef) => b.type === block.type);
        const usedCount = used.get(String(block.type)) ?? 0;
        if (!blockDef || usedCount >= blockDef.max) continue;
        used.set(blockDef.type, usedCount + 1);
        blocks[blockId] = { type: blockDef.type, ...(block.disabled === true ? { disabled: true } : {}), settings: tolerantSettings(blockDef.settings, block.settings) };
      }
      sections[id] = {
        type: def.type,
        ...(section.disabled === true && !def.required ? { disabled: true } : {}),
        settings: tolerantSettings(def.settings, section.settings),
        ...(def.blocks.length > 0 ? { blockOrder: Object.keys(blocks), blocks } : {}),
      };
    }
    const order = Object.keys(sections);
    for (const def of requiredTypes(manifest, place)) {
      if (counts.has(def.type)) continue;
      sections[def.type] = newSection(def);
      if (place === "header" || place === "footer") order.push(def.type);
      else order.unshift(def.type);
    }
    return { order, sections };
  };

  const [settings, groups, templates] = [record(raw.settings), record(raw.groups), record(raw.templates)];
  return {
    schemaVersion: manifest.schemaVersion,
    settings: Object.fromEntries(manifest.globals.map((group) => [group.id, tolerantSettings(group.settings, settings[group.id])])),
    groups: { header: readList(groups.header, "header"), footer: readList(groups.footer, "footer") },
    templates: Object.fromEntries(PAGE_TEMPLATES.map((key) => [key, readList(templates[key], key)])) as ThemeDocument["templates"],
  };
}

/**
 * The strict check on save. Every problem is named; the returned document holds only values that
 * passed. With `publishing`, required settings must have a value too.
 */
export function checkDocument(
  manifest: TemplateManifest,
  input: unknown,
  { publishing = false } = {}
): { document: ThemeDocument; problems: [] } | { document: null; problems: ThemeProblem[] } {
  const problems: ThemeProblem[] = [];
  if (new TextEncoder().encode(JSON.stringify(input ?? null)).length > MAX_DOCUMENT_BYTES) {
    return { document: null, problems: [{ place: "settings", message: "The store design is too large. Remove some sections or text." }] };
  }
  const shape = documentShape.safeParse(input);
  if (!shape.success) {
    const issue = shape.error.issues[0];
    return { document: null, problems: [{ place: "settings", message: `The store design has a wrong form at "${issue.path.join(".")}".` }] };
  }
  if (shape.data.schemaVersion !== manifest.schemaVersion) {
    return { document: null, problems: [{ place: "settings", message: "The editor is out of date. Reload the page." }] };
  }
  const document = shape.data as unknown as ThemeDocument;

  const check = (defs: readonly SettingDef[], stored: StoredSettings, at: Omit<ThemeProblem, "message" | "settingId">, visible: boolean): StoredSettings =>
    Object.fromEntries(
      defs.map((def) => {
        const value = stored[def.id] === undefined ? structuredClone(def.default) : stored[def.id];
        const parsed = settingSchema(def).safeParse(value);
        if (!parsed.success) problems.push({ ...at, settingId: def.id, message: `${def.label}: ${parsed.error.issues[0].message}` });
        else if (publishing && visible && def.required && isBlank(parsed.data)) problems.push({ ...at, settingId: def.id, message: `${def.label} is missing.` });
        return [def.id, parsed.data];
      })
    );

  const settings = Object.fromEntries(manifest.globals.map((g) => [g.id, check(g.settings, document.settings[g.id] ?? {}, { place: "settings" }, true)]));

  const checkList = (list: SectionList, place: PlaceKey): SectionList => {
    const sections: Record<string, SectionInstance> = {};
    if (list.order.length > MAX_SECTIONS_PER_PAGE) problems.push({ place, message: `A page can have at most ${MAX_SECTIONS_PER_PAGE} sections.` });
    if (new Set(list.order).size !== list.order.length || list.order.some((id) => !Object.hasOwn(list.sections, id))) {
      problems.push({ place, message: "The order of the sections does not match the sections." });
      return list;
    }
    const counts = new Map<string, number>();
    for (const sectionId of list.order) {
      const section = list.sections[sectionId];
      const at = { place, sectionId };
      const def: AnySectionDef | undefined = Object.hasOwn(manifest.sections, section.type) ? manifest.sections[section.type] : undefined;
      if (!def || !def.allowedIn.includes(place)) {
        problems.push({ ...at, message: `The section "${def?.name ?? section.type}" cannot be used here.` });
        continue;
      }
      counts.set(def.type, (counts.get(def.type) ?? 0) + 1);
      if (counts.get(def.type) === def.max + 1) problems.push({ ...at, message: `"${def.name}" can be used ${def.max} time${def.max === 1 ? "" : "s"} on a page.` });
      if (def.required && section.disabled) problems.push({ ...at, message: `"${def.name}" cannot be hidden.` });

      const blocks: Record<string, BlockInstance> = {};
      const order = section.blockOrder ?? [];
      if (new Set(order).size !== order.length || order.some((id) => !Object.hasOwn(section.blocks ?? {}, id))) {
        problems.push({ ...at, message: "The order of the items does not match the items." });
        continue;
      }
      for (const blockDef of def.blocks) {
        if (order.filter((id) => section.blocks![id].type === blockDef.type).length > blockDef.max) {
          problems.push({ ...at, message: `"${def.name}" can have at most ${blockDef.max} × ${blockDef.name}.` });
        }
      }
      for (const blockId of order) {
        const block = section.blocks![blockId];
        const blockDef = def.blocks.find((b: BlockDef) => b.type === block.type);
        if (!blockDef) {
          problems.push({ ...at, blockId, message: `"${def.name}" has no item of the type "${block.type}".` });
          continue;
        }
        blocks[blockId] = {
          type: block.type,
          ...(block.disabled ? { disabled: true } : {}),
          settings: check(blockDef.settings, block.settings, { ...at, blockId }, !section.disabled && !block.disabled),
        };
      }
      sections[sectionId] = {
        type: def.type,
        ...(section.disabled ? { disabled: true } : {}),
        settings: check(def.settings, section.settings, at, !section.disabled),
        ...(def.blocks.length > 0 ? { blockOrder: order, blocks } : {}),
      };
    }
    for (const def of requiredTypes(manifest, place)) {
      if (!counts.has(def.type)) problems.push({ place, message: `"${def.name}" is missing and cannot be removed.` });
    }
    return { order: list.order, sections };
  };

  const checked: ThemeDocument = {
    schemaVersion: manifest.schemaVersion,
    settings,
    groups: Object.fromEntries(GROUPS.map((key) => [key, checkList(document.groups[key], key)])) as ThemeDocument["groups"],
    templates: Object.fromEntries(PAGE_TEMPLATES.map((key) => [key, checkList(document.templates[key], key)])) as ThemeDocument["templates"],
  };
  return problems.length > 0 ? { document: null, problems } : { document: checked, problems: [] };
}
