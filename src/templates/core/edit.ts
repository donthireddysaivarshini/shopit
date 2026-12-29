import type { AnySectionDef, BlockDef, BlockInstance, PlaceKey, SectionInstance, SectionList, TemplateManifest, ThemeDocument } from "./define";
import { defaultSettings, MAX_SECTIONS_PER_PAGE, newSection, placeList } from "./document";

/**
 * Changes of the design editor. Every function returns a new document and leaves the old one as it is,
 * so undo is only a matter of keeping it. Browser code.
 */
function withList(doc: ThemeDocument, place: PlaceKey, change: (list: SectionList) => SectionList): ThemeDocument {
  const next = change(placeList(doc, place));
  return place === "header" || place === "footer" ? { ...doc, groups: { ...doc.groups, [place]: next } } : { ...doc, templates: { ...doc.templates, [place]: next } };
}
const withSection = (doc: ThemeDocument, place: PlaceKey, id: string, change: (s: SectionInstance) => SectionInstance) =>
  withList(doc, place, (list) => (list.sections[id] ? { ...list, sections: { ...list.sections, [id]: change(list.sections[id]) } } : list));

function freeId(base: string, taken: Record<string, unknown>): string {
  const clean = base.replace(/_/g, "-").slice(0, 30);
  let n = 1;
  while (Object.hasOwn(taken, `${clean}-${n}`)) n++;
  return `${clean}-${n}`;
}
function moved<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Sections a merchant can still add to this page. */
export function addableSections(manifest: TemplateManifest, doc: ThemeDocument, place: PlaceKey): AnySectionDef[] {
  const list = placeList(doc, place);
  if (list.order.length >= MAX_SECTIONS_PER_PAGE) return [];
  const count = (type: string) => list.order.filter((id) => list.sections[id].type === type).length;
  return Object.values(manifest.sections).filter((def) => !def.required && def.allowedIn.includes(place) && count(def.type) < def.max);
}

export function addSection(manifest: TemplateManifest, doc: ThemeDocument, place: PlaceKey, type: string): { doc: ThemeDocument; id: string } | null {
  const def = addableSections(manifest, doc, place).find((d) => d.type === type);
  if (!def) return null;
  const id = freeId(type, placeList(doc, place).sections);
  return { id, doc: withList(doc, place, (list) => ({ order: [...list.order, id], sections: { ...list.sections, [id]: newSection(def) } })) };
}

export function removeSection(manifest: TemplateManifest, doc: ThemeDocument, place: PlaceKey, id: string): ThemeDocument {
  if (manifest.sections[placeList(doc, place).sections[id]?.type]?.required) return doc;
  return withList(doc, place, (list) => ({ order: list.order.filter((x) => x !== id), sections: Object.fromEntries(Object.entries(list.sections).filter(([key]) => key !== id)) }));
}

export const moveSection = (doc: ThemeDocument, place: PlaceKey, from: number, to: number) => withList(doc, place, (list) => ({ ...list, order: moved(list.order, from, to) }));

const hide = <T extends { disabled?: boolean }>(item: T, hidden: boolean): T => {
  const { disabled: _was, ...rest } = item;
  void _was;
  return (hidden ? { ...rest, disabled: true } : rest) as T;
};
export function toggleSection(manifest: TemplateManifest, doc: ThemeDocument, place: PlaceKey, id: string): ThemeDocument {
  return withSection(doc, place, id, (s) => (manifest.sections[s.type].required ? s : hide(s, !s.disabled)));
}

export const setSetting = (doc: ThemeDocument, place: PlaceKey, id: string, blockId: string | null, setting: string, value: unknown) =>
  withSection(doc, place, id, (s) =>
    blockId === null
      ? { ...s, settings: { ...s.settings, [setting]: value } }
      : { ...s, blocks: { ...s.blocks, [blockId]: { ...s.blocks![blockId], settings: { ...s.blocks![blockId].settings, [setting]: value } } } }
  );

export const setGlobal = (doc: ThemeDocument, group: string, setting: string, value: unknown): ThemeDocument => ({
  ...doc,
  settings: { ...doc.settings, [group]: { ...doc.settings[group], [setting]: value } },
});

export function addableBlocks(def: AnySectionDef, section: SectionInstance): BlockDef[] {
  const count = (type: string) => Object.values(section.blocks ?? {}).filter((b) => b.type === type).length;
  return (def.blocks as BlockDef[]).filter((b) => count(b.type) < b.max);
}

export function addBlock(manifest: TemplateManifest, doc: ThemeDocument, place: PlaceKey, id: string, type: string): { doc: ThemeDocument; blockId: string } | null {
  const section = placeList(doc, place).sections[id];
  const def = section && addableBlocks(manifest.sections[section.type], section).find((b) => b.type === type);
  if (!def) return null;
  const blockId = freeId(type, section.blocks ?? {});
  const block: BlockInstance = { type, settings: defaultSettings(def.settings) };
  return { blockId, doc: withSection(doc, place, id, (s) => ({ ...s, blockOrder: [...(s.blockOrder ?? []), blockId], blocks: { ...s.blocks, [blockId]: block } })) };
}

export const removeBlock = (doc: ThemeDocument, place: PlaceKey, id: string, blockId: string) =>
  withSection(doc, place, id, (s) => ({ ...s, blockOrder: (s.blockOrder ?? []).filter((x) => x !== blockId), blocks: Object.fromEntries(Object.entries(s.blocks ?? {}).filter(([key]) => key !== blockId)) }));
export const moveBlock = (doc: ThemeDocument, place: PlaceKey, id: string, from: number, to: number) => withSection(doc, place, id, (s) => ({ ...s, blockOrder: moved(s.blockOrder ?? [], from, to) }));
export const toggleBlock = (doc: ThemeDocument, place: PlaceKey, id: string, blockId: string) => withSection(doc, place, id, (s) => ({ ...s, blocks: { ...s.blocks, [blockId]: hide(s.blocks![blockId], !s.blocks![blockId].disabled) } }));

/** Back to the values a new section starts with. */
export const resetSection = (manifest: TemplateManifest, doc: ThemeDocument, place: PlaceKey, id: string) => withSection(doc, place, id, (s) => newSection(manifest.sections[s.type]));

// ---------- Undo ----------

export type History = { past: ThemeDocument[]; present: ThemeDocument; future: ThemeDocument[]; /** What the last change was about. */ topic: string | null };
const MAX_STEPS = 100;

export const startHistory = (present: ThemeDocument): History => ({ past: [], present, future: [], topic: null });
/** Typing in one field is one step, not one step for each letter. */
export function change(history: History, next: ThemeDocument, topic: string | null = null): History {
  if (next === history.present) return history;
  const same = topic !== null && topic === history.topic && history.past.length > 0;
  return { past: same ? history.past : [...history.past, history.present].slice(-MAX_STEPS), present: next, future: [], topic };
}
export const undo = (h: History): History => (h.past.length === 0 ? h : { past: h.past.slice(0, -1), present: h.past.at(-1)!, future: [h.present, ...h.future], topic: null });
export const redo = (h: History): History => (h.future.length === 0 ? h : { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), topic: null });
