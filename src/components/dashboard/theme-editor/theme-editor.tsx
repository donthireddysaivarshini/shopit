"use client";

import clsx from "clsx";
import { Eye, EyeOff, Monitor, Redo2, Smartphone, Tablet, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { createPreviewLinkAction, revokePreviewLinksAction } from "@/lib/actions/preview-actions";
import {
  changeStoreTemplateAction, deleteThemeVersionAction, discardThemeDraftAction, publishThemeAction, restoreThemeVersionAction, saveThemeDraftAction, saveThemeVersionAction,
} from "@/lib/actions/theme-actions";
import { previewPath } from "@/lib/preview";
import type { ThemeVersionInfo } from "@/lib/themes/store-themes";
import { contrastRatio } from "@/templates/core/colors";
import type { BlockDef, PageTemplateKey, PlaceKey, ThemeDocument } from "@/templates/core/define";
import { placeList, type ThemeProblem } from "@/templates/core/document";
import * as edit from "@/templates/core/edit";
import { isMessage, type ToEditor, type ToPreview } from "@/templates/core/preview-messages";
import type { SettingDef } from "@/templates/core/settings";
import { globalStyle } from "@/templates/fashion/css";
import type { FashionGlobals } from "@/templates/fashion/manifest";
import { getManifest } from "@/templates/registry";
import { SettingField, type EditorChoices, type FieldContext } from "./setting-field";

type Selected = { kind: "section"; place: PlaceKey; id: string; blockId: string | null } | { kind: "global"; group: string } | null;
type SaveState = "saved" | "waiting" | "saving" | "failed" | "conflict";
const AUTOSAVE_MS = 1000;

const PAGES: { key: PageTemplateKey; label: string }[] = [
  { key: "home", label: "Home page" }, { key: "collection", label: "Product lists" }, { key: "product", label: "Product page" }, { key: "search", label: "Search results" },
  { key: "cart", label: "Bag" }, { key: "page", label: "Pages" }, { key: "policy", label: "Policies" }, { key: "notFound", label: "Page not found" },
];
const VIEWS = [["desktop", "Computer", Monitor, "100%"], ["tablet", "Tablet", Tablet, "768px"], ["phone", "Phone", Smartphone, "390px"]] as const;

type HistoryAction = { type: "change"; next: ThemeDocument; topic: string | null } | { type: "undo" } | { type: "redo" } | { type: "load"; document: ThemeDocument };
function historyReducer(h: edit.History, a: HistoryAction): edit.History {
  if (a.type === "change") return edit.change(h, a.next, a.topic);
  if (a.type === "undo") return edit.undo(h);
  if (a.type === "redo") return edit.redo(h);
  return edit.startHistory(a.document);
}

const small = "rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

/** Pairs that must be readable; a warning, never a refusal (THEME_CUSTOMIZATION_ARCHITECTURE §7). */
function contrastWarnings(doc: ThemeDocument): string[] {
  const c = doc.settings.colors as Record<string, string>;
  return ([["text", "background", "Text on the page background"], ["primaryText", "primary", "Text on the main colour"], ["accentText", "accent", "Text on the accent"], ["mutedText", "background", "Quiet text on the page background"], ["mutedText", "surface", "Quiet text on the soft background"]] as const)
    .filter(([a, b]) => contrastRatio(c[a], c[b]) < 4.5)
    .map(([, , label]) => `${label} is hard to read. Choose colours that differ more.`);
}

export function ThemeEditor({
  storeId, templateKey, templates, document: savedDocument, revision: savedRevision, hasChanges, publishedAt, versions, choices, library: firstPhotos, samplePaths,
}: {
  storeId: string; templateKey: string; templates: { key: string; name: string }[]; document: ThemeDocument; revision: number; hasChanges: boolean; publishedAt: string | null;
  versions: ThemeVersionInfo[]; choices: EditorChoices; library: LibraryPhoto[]; samplePaths: Partial<Record<PageTemplateKey, string>>;
}) {
  const router = useRouter();
  const manifest = getManifest(templateKey)!;
  const [history, dispatch] = useReducer(historyReducer, savedDocument, edit.startHistory);
  const doc = history.present;
  const [page, setPage] = useState<PageTemplateKey>("home");
  const [selected, setSelected] = useState<Selected>(null);
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("desktop");
  const [showPreview, setShowPreview] = useState(false); // small screens show one side at a time
  const [save, setSave] = useState<SaveState>("saved");
  const [changed, setChanged] = useState(hasChanges);
  const [problems, setProblems] = useState<ThemeProblem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [panel, setPanel] = useState<"publish" | "versions" | "share" | "template" | null>(null);
  const [busy, setBusy] = useState(false);
  const [library, setLibrary] = useState(firstPhotos);
  const [adding, setAdding] = useState<PlaceKey | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  // What the server has, and what is on its way. Refs, because a save can end after the next change.
  const revision = useRef(savedRevision);
  const stored = useRef(savedDocument);
  const latest = useRef(doc);
  const running = useRef<Promise<boolean> | null>(null);

  const tell = useCallback((m: ToPreview) => frame.current?.contentWindow?.postMessage(m, window.location.origin), []);

  /** Saves the newest state; saves never overlap. True when the server has everything. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (running.current) await running.current;
    if (stored.current === latest.current) return true;
    const work = (async () => {
      const sending = latest.current;
      setSave("saving");
      const result = await saveThemeDraftAction(storeId, sending, revision.current).catch(() => null);
      if (result?.ok) {
        revision.current = result.revision;
        stored.current = sending;
        setSave(latest.current === sending ? "saved" : "waiting");
        setProblems([]);
        tell({ type: "design:refresh" });
        return true;
      }
      if (result && result.code === "CONFLICT") {
        setSave("conflict");
        return false;
      }
      setProblems(result?.problems ?? []);
      setMessage(result ? result.error : "Not saved. Check your connection.");
      setSave("failed");
      return false;
    })();
    running.current = work;
    const done = await work;
    if (running.current === work) running.current = null;
    return done;
  }, [storeId, tell]);

  useEffect(() => {
    latest.current = doc;
    // Colours, fonts and corners change at once in the preview, without asking the server (TC-05).
    tell({ type: "design:css", css: globalStyle(doc.settings as unknown as FashionGlobals) as Record<string, string> });
    if (doc === stored.current || save === "conflict") return;
    setSave("waiting");
    setChanged(true);
    const timer = setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // "save" is left out on purpose: its change must not plan another save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, flush, tell]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => stored.current !== latest.current && e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const findSection = useCallback((id: string): PlaceKey | null => (["header", page, "footer"] as PlaceKey[]).find((place) => placeList(latest.current, place).sections[id]) ?? null, [page]);
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !isMessage<ToEditor>(event, ["design:select", "design:ready"])) return;
      if (event.data.type === "design:ready") return tell({ type: "design:css", css: globalStyle(latest.current.settings as unknown as FashionGlobals) as Record<string, string> });
      const place = findSection(event.data.sectionId);
      if (place) setSelected({ kind: "section", place, id: event.data.sectionId, blockId: null });
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [findSection, tell]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // Inside a text field the browser's own undo is what people expect.
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z" || (e.target instanceof HTMLElement && e.target.matches("input, textarea, select"))) return;
      e.preventDefault();
      dispatch({ type: e.shiftKey ? "redo" : "undo" });
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  const set = (next: ThemeDocument, topic: string | null = null) => dispatch({ type: "change", next, topic });
  const load = (document: ThemeDocument, newRevision: number) => {
    stored.current = document;
    latest.current = document;
    revision.current = newRevision;
    setSelected(null);
    setProblems([]);
    setSave("saved");
    dispatch({ type: "load", document });
    tell({ type: "design:refresh" });
  };

  async function publish() {
    setBusy(true);
    setMessage(null);
    if (await flush()) {
      const result = await publishThemeAction(storeId).catch(() => null);
      if (result?.ok) {
        setChanged(false);
        setPanel(null);
        setMessage("Published. Shoppers see the new design now.");
        router.refresh();
      } else {
        setProblems(result?.problems ?? []);
        setMessage(result ? "Some things are missing before you can publish." : "Not published. Check your connection.");
        setPanel(null);
      }
    }
    setBusy(false);
  }
  async function act(work: () => Promise<{ ok: boolean; error?: string; revision?: number } & { document?: ThemeDocument }>, done: string) {
    setBusy(true);
    const result = await work().catch(() => null);
    setBusy(false);
    if (!result?.ok) return setMessage(result?.error ?? "This did not work. Check your connection.");
    if (result.document && result.revision !== undefined) load(result.document, result.revision);
    setMessage(done);
    router.refresh();
  }
  async function resolveConflict(keepMine: boolean) {
    if (!keepMine) {
      window.location.reload();
      stored.current = latest.current;
      return;
    }
    // The refusal names the state that is saved now; the next save then replaces exactly that state.
    const probe = await saveThemeDraftAction(storeId, latest.current, revision.current).catch(() => null);
    if (!probe) return setMessage("Not saved. Check your connection.");
    if (probe.revision !== undefined) revision.current = probe.revision;
    if (probe.ok) stored.current = latest.current;
    setSave(probe.ok ? "saved" : "waiting");
    await flush();
  }

  const context: FieldContext = useMemo(
    () => ({ storeId, library, choices, onUploaded: (photo) => setLibrary((prev) => (prev.some((p) => p.mediaId === photo.mediaId) ? prev : [photo, ...prev])) }),
    [storeId, library, choices]
  );
  const warnings = contrastWarnings(doc);
  const select = (s: Selected) => {
    setSelected(s);
    if (s?.kind === "section") tell({ type: "design:show", sectionId: s.id });
  };

  const sectionList = (place: PlaceKey, title: string) => {
    const list = placeList(doc, place);
    const free = edit.addableSections(manifest, doc, place);
    return (
      <section aria-label={title} className="space-y-1">
        <h2 className="px-2 pt-3 text-xs font-semibold text-neutral-500">{title}</h2>
        <ol>
          {list.order.map((id, i) => {
            const section = list.sections[id];
            const def = manifest.sections[section.type];
            const name = `${def.name}${section.settings.heading ? `: ${String(section.settings.heading).slice(0, 24)}` : ""}`;
            const active = selected?.kind === "section" && selected.id === id && selected.place === place;
            return (
              <li key={id} className={clsx("flex items-center gap-1 rounded-lg px-1", active && "bg-neutral-100")}>
                <button type="button" aria-current={active} onClick={() => select({ kind: "section", place, id, blockId: null })} className={clsx("min-h-10 flex-1 truncate px-1 text-left text-sm", section.disabled && "text-neutral-400 line-through")}>{name}</button>
                <button type="button" aria-label={`Move ${name} up`} disabled={i === 0} className="p-1.5 text-xs disabled:opacity-20" onClick={() => set(edit.moveSection(doc, place, i, i - 1))}>↑</button>
                <button type="button" aria-label={`Move ${name} down`} disabled={i === list.order.length - 1} className="p-1.5 text-xs disabled:opacity-20" onClick={() => set(edit.moveSection(doc, place, i, i + 1))}>↓</button>
                {def.required ? <span className="w-7" /> : (
                  <button type="button" aria-label={section.disabled ? `Show ${name}` : `Hide ${name}`} className="p-1.5" onClick={() => set(edit.toggleSection(manifest, doc, place, id))}>
                    {section.disabled ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        {free.length > 0 && <button type="button" className="min-h-9 px-2 text-sm underline" onClick={() => setAdding(place)}>+ Add section</button>}
      </section>
    );
  };

  const fields = (defs: readonly SettingDef[], values: Record<string, unknown>, key: string, onChange: (id: string, value: unknown) => void) => (
    <div className="space-y-4">{defs.map((def) => <SettingField key={`${key}.${def.id}`} def={def} value={values[def.id]} context={context} onChange={(v) => onChange(def.id, v)} />)}</div>
  );

  function settingsPanel() {
    if (selected?.kind === "global") {
      const group = manifest.globals.find((g) => g.id === selected.group)!;
      return (
        <div className="space-y-4">
          <h2 className="text-base font-bold">{group.label}</h2>
          {group.id === "colors" && warnings.map((w) => <p key={w} role="status" className="rounded-lg border border-neutral-900 p-2 text-xs">{w}</p>)}
          {fields(group.settings, doc.settings[group.id], group.id, (id, v) => set(edit.setGlobal(doc, group.id, id, v), `${group.id}.${id}`))}
        </div>
      );
    }
    const section = selected && placeList(doc, selected.place).sections[selected.id];
    if (!selected || !section) return <p className="text-sm text-neutral-500">Choose a section in the list or click on it in the preview.</p>;
    const { place, id, blockId } = selected;
    const def = manifest.sections[section.type];
    const block = blockId ? section.blocks?.[blockId] : undefined;
    if (blockId && block) {
      const blockDef = (def.blocks as BlockDef[]).find((b) => b.type === block.type)!;
      return (
        <div className="space-y-4">
          <button type="button" className="text-xs underline" onClick={() => select({ ...selected, blockId: null })}>Back to {def.name}</button>
          <h2 className="text-base font-bold">{blockDef.name}</h2>
          {fields(blockDef.settings, block.settings, `${id}.${blockId}`, (setting, v) => set(edit.setSetting(doc, place, id, blockId, setting, v), `${id}.${blockId}.${setting}`))}
          <div className="flex gap-2 border-t border-neutral-200 pt-4">
            <button type="button" className={small} onClick={() => set(edit.toggleBlock(doc, place, id, blockId))}>{block.disabled ? "Show" : "Hide"}</button>
            <button type="button" className={small} onClick={() => {
              set(edit.removeBlock(doc, place, id, blockId));
              select({ ...selected, blockId: null });
            }}>Delete</button>
          </div>
        </div>
      );
    }
    const order = section.blockOrder ?? [];
    return (
      <div className="space-y-5">
        <h2 className="text-base font-bold">{def.name}</h2>
        {def.blocks.length > 0 && (
          <div className="space-y-2">
            <ol className="space-y-1">
              {order.map((key, i) => {
                const item = section.blocks![key];
                const itemDef = (def.blocks as BlockDef[]).find((b) => b.type === item.type)!;
                const text = ["heading", "title", "name", "text", "quote"].map((k) => item.settings[k]).find((v) => typeof v === "string" && v) as string | undefined;
                const label = text ? `${itemDef.name}: ${text.slice(0, 24)}` : `${itemDef.name} ${i + 1}`;
                return (
                  <li key={key} className="flex items-center gap-1 rounded-lg border border-neutral-200 px-1">
                    <button type="button" className={clsx("min-h-10 flex-1 truncate px-2 text-left text-sm", item.disabled && "text-neutral-400 line-through")} onClick={() => select({ ...selected, blockId: key })}>{label}</button>
                    <button type="button" aria-label={`Move ${label} up`} disabled={i === 0} className="p-1.5 text-xs disabled:opacity-20" onClick={() => set(edit.moveBlock(doc, place, id, i, i - 1))}>↑</button>
                    <button type="button" aria-label={`Move ${label} down`} disabled={i === order.length - 1} className="p-1.5 text-xs disabled:opacity-20" onClick={() => set(edit.moveBlock(doc, place, id, i, i + 1))}>↓</button>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap gap-2">
              {edit.addableBlocks(def, section).map((b) => (
                <button key={b.type} type="button" className={small} onClick={() => {
                  const added = edit.addBlock(manifest, doc, place, id, b.type);
                  if (!added) return;
                  set(added.doc);
                  setSelected({ ...selected, blockId: added.blockId });
                }}>+ {b.name}</button>
              ))}
            </div>
          </div>
        )}
        {fields(def.settings, section.settings, id, (setting, v) => set(edit.setSetting(doc, place, id, null, setting, v), `${id}.${setting}`))}
        <div className="flex gap-2 border-t border-neutral-200 pt-4">
          <button type="button" className={small} onClick={() => confirm("Put this section back to its first state? You can undo it.") && set(edit.resetSection(manifest, doc, place, id))}>Reset section</button>
          {!def.required && (
            <button type="button" className={small} onClick={() => {
              set(edit.removeSection(manifest, doc, place, id));
              setSelected(null);
            }}>Delete section</button>
          )}
        </div>
      </div>
    );
  }

  const saveText = { saved: "Saved", waiting: "Not saved yet", saving: "Saving...", failed: "Not saved", conflict: "Not saved" }[save];
  const path = samplePaths[page];

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-140 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white">
      <header className="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-3 py-2">
        <h1 className="sr-only">Store design</h1>
        <label className="flex items-center gap-2 text-sm">
          <span className="sr-only">Page to edit</span>
          <select value={page} onChange={(e) => {
            setPage(e.target.value as PageTemplateKey);
            setSelected(null);
          }} className="min-h-10 rounded-lg border border-neutral-300 px-2">
            {PAGES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Screen size" className="flex max-lg:hidden">
          {VIEWS.map(([key, label, Icon]) => <button key={key} type="button" aria-label={label} aria-pressed={view === key} onClick={() => setView(key)} className={clsx("flex h-10 w-10 items-center justify-center rounded-lg", view === key && "bg-neutral-100")}><Icon className="h-4 w-4" aria-hidden /></button>)}
        </div>
        <button type="button" aria-label="Undo" disabled={history.past.length === 0} className="flex h-10 w-10 items-center justify-center disabled:opacity-30" onClick={() => dispatch({ type: "undo" })}><Undo2 className="h-4 w-4" aria-hidden /></button>
        <button type="button" aria-label="Redo" disabled={history.future.length === 0} className="flex h-10 w-10 items-center justify-center disabled:opacity-30" onClick={() => dispatch({ type: "redo" })}><Redo2 className="h-4 w-4" aria-hidden /></button>
        <button type="button" className="min-h-10 rounded-lg border border-neutral-300 px-3 text-sm lg:hidden" onClick={() => setShowPreview(!showPreview)}>{showPreview ? "Edit" : "Preview"}</button>
        <span className="flex-1" />
        <p role="status" className="text-xs text-neutral-500">{saveText}</p>
        {save === "failed" && <button type="button" className="text-xs underline" onClick={() => void flush()}>Try again</button>}
        <select aria-label="More" value="" className="min-h-10 rounded-lg border border-neutral-300 px-2 text-sm" onChange={(e) => {
          const choice = e.target.value;
          if (choice === "discard") {
            if (confirm("Throw away all changes since you last published?")) void flush().then(() => act(() => discardThemeDraftAction(storeId), "Your draft is the published design again.").then(() => setChanged(false)));
          } else setPanel(choice as typeof panel);
        }}>
          <option value="">More</option>
          <option value="versions">Earlier versions</option>
          <option value="share">Share a private preview</option>
          <option value="discard" disabled={!changed}>Discard changes</option>
          <option value="template">Change template</option>
        </select>
        <Button type="button" disabled={busy || !changed || save === "conflict"} onClick={() => setPanel("publish")}>Publish</Button>
      </header>

      {save === "conflict" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-neutral-900 bg-neutral-50 px-4 py-3 text-sm">
          <p className="flex-1">Somebody else changed the design while you were working. Your last changes are not saved.</p>
          <Button type="button" variant="secondary" onClick={() => void resolveConflict(false)}>Load their version</Button>
          <Button type="button" variant="secondary" onClick={() => void resolveConflict(true)}>Keep mine, replace theirs</Button>
        </div>
      )}
      {(message || problems.length > 0) && (
        <div role={problems.length > 0 ? "alert" : "status"} className="flex items-start gap-3 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-sm">
          <div className="flex-1">
            {message}
            <ul>
              {problems.slice(0, 8).map((p, i) => (
                <li key={i}>
                  {p.message}{" "}
                  {p.sectionId && <button type="button" className="underline" onClick={() => {
                    if (p.place !== "header" && p.place !== "footer" && p.place !== "settings") setPage(p.place);
                    select({ kind: "section", place: p.place as PlaceKey, id: p.sectionId!, blockId: p.blockId ?? null });
                  }}>Go to section</button>}
                </li>
              ))}
            </ul>
          </div>
          <button type="button" aria-label="Close message" className="p-1" onClick={() => {
            setMessage(null);
            setProblems([]);
          }}>×</button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 lg:grid-cols-[17rem_1fr_21rem]">
        <nav aria-label="Sections" className={clsx("overflow-y-auto border-r border-neutral-200 p-2", (showPreview || selected) && "max-lg:hidden")}>
          {sectionList("header", "Header")}
          {sectionList(page, PAGES.find((p) => p.key === page)!.label)}
          {sectionList("footer", "Footer")}
          <section aria-label="Whole store" className="mt-4 border-t border-neutral-200">
            <h2 className="px-2 pt-3 text-xs font-semibold text-neutral-500">Whole store</h2>
            <ul>
              {manifest.globals.map((g) => (
                <li key={g.id}><button type="button" aria-current={selected?.kind === "global" && selected.group === g.id} className={clsx("min-h-10 w-full rounded-lg px-2 text-left text-sm", selected?.kind === "global" && selected.group === g.id && "bg-neutral-100")} onClick={() => select({ kind: "global", group: g.id })}>{g.label}</button></li>
              ))}
            </ul>
          </section>
        </nav>
        <div className={clsx("min-w-0 overflow-auto bg-neutral-100", !showPreview && "max-lg:hidden")}>
          {path ? (
            <iframe key={page} ref={frame} title="Preview of your store" src={previewPath(storeId, path)} className="mx-auto block h-full bg-white" style={{ width: VIEWS.find((v) => v[0] === view)![3] }} />
          ) : <p className="p-10 text-center text-sm text-neutral-500">Add a {page === "product" ? "product" : page === "page" ? "page" : "policy"} first to see this here.</p>}
        </div>
        <aside aria-label="Settings" className={clsx("overflow-y-auto border-l border-neutral-200 p-4", (showPreview || !selected) && "max-lg:hidden")}>
          <button type="button" className="mb-3 text-xs underline lg:hidden" onClick={() => setSelected(null)}>All sections</button>
          {settingsPanel()}
        </aside>
      </div>

      <Modal open={adding !== null} onClose={() => setAdding(null)} title="Add a section">
        <ul className="grid max-h-96 grid-cols-2 gap-2 overflow-y-auto">
          {adding && edit.addableSections(manifest, doc, adding).map((def) => (
            <li key={def.type}>
              <button type="button" className="min-h-12 w-full rounded-lg border border-neutral-200 px-3 text-left text-sm hover:border-black" onClick={() => {
                const added = edit.addSection(manifest, doc, adding, def.type);
                if (!added) return;
                set(added.doc);
                setSelected({ kind: "section", place: adding, id: added.id, blockId: null });
                setAdding(null);
              }}>{def.name}</button>
            </li>
          ))}
        </ul>
      </Modal>
      <Modal open={panel === "publish"} onClose={() => setPanel(null)} title="Publish the design?">
        <div className="space-y-4 text-sm">
          <p>All shoppers will see it at once. The design they see now is kept as an earlier version{publishedAt ? ` (${when(publishedAt)})` : ""}.</p>
          {warnings.map((w) => <p key={w} className="rounded-lg border border-neutral-300 p-2 text-xs">{w}</p>)}
          <Button type="button" disabled={busy} onClick={() => void publish()}>{busy ? "Publishing..." : "Publish now"}</Button>
        </div>
      </Modal>
      <VersionsPanel open={panel === "versions"} onClose={() => setPanel(null)} versions={versions} busy={busy}
        onSave={(label) => void flush().then((ok) => (ok ? act(() => saveThemeVersionAction(storeId, label), "Saved as a named version.") : undefined))}
        onRestore={(v) => void flush().then(() => act(() => restoreThemeVersionAction(storeId, v.id), "The earlier design is in your draft. Publish it when you are happy with it.").then(() => {
          setChanged(true);
          setPanel(null);
        }))}
        onDelete={(v) => void act(() => deleteThemeVersionAction(storeId, v.id), "Version deleted.")}
      />
      <SharePanel open={panel === "share"} onClose={() => setPanel(null)} storeId={storeId} />
      <Modal open={panel === "template"} onClose={() => setPanel(null)} title="Change template">
        <div className="space-y-3 text-sm">
          <p>Shoppers see the new template at once. Your design of this template is kept, so you can come back.</p>
          <ul className="space-y-2">
            {templates.filter((t) => t.key !== templateKey).map((t) => (
              <li key={t.key}><Button type="button" variant="secondary" disabled={busy} onClick={() => confirm(`Change the store to "${t.name}" now?`) && void act(() => changeStoreTemplateAction(storeId, t.key), "Template changed.")}>{t.name}</Button></li>
            ))}
          </ul>
        </div>
      </Modal>
      <p className="border-t border-neutral-200 px-3 py-1.5 text-xs text-neutral-500">Menus are changed under <Link href={`/dashboard/stores/${storeId}/navigation`} className="underline">Navigation</Link> and are live at once.</p>
    </div>
  );
}

function VersionsPanel({ open, onClose, versions, busy, onSave, onRestore, onDelete }: { open: boolean; onClose: () => void; versions: ThemeVersionInfo[]; busy: boolean; onSave: (label: string) => void; onRestore: (v: ThemeVersionInfo) => void; onDelete: (v: ThemeVersionInfo) => void }) {
  const [label, setLabel] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Earlier versions">
      <form className="mb-4 flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        onSave(label);
        setLabel("");
      }}>
        <input aria-label="Name for the current design" required maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Before the festival sale" className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 text-sm" />
        <Button type="submit" variant="secondary" disabled={busy}>Save current design</Button>
      </form>
      {versions.length === 0 && <p className="text-sm text-neutral-500">A version is kept each time you publish.</p>}
      <ul className="max-h-80 space-y-2 overflow-y-auto">
        {versions.map((v) => (
          <li key={v.id} className="flex items-center gap-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
            <span className="flex-1">
              {v.label ?? (v.source === "PRE_RESTORE" ? "Draft before going back" : "Published design")}
              <span className="block text-xs text-neutral-500">{when(v.createdAt)}{v.by && `, ${v.by}`}</span>
            </span>
            <button type="button" disabled={busy} className="text-xs underline" aria-label={`Go back to ${v.label ?? "the version"} of ${when(v.createdAt)}`} onClick={() => onRestore(v)}>Go back to this</button>
            {v.label && <button type="button" disabled={busy} className="text-xs underline" aria-label={`Delete ${v.label}`} onClick={() => onDelete(v)}>Delete</button>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function SharePanel({ open, onClose, storeId }: { open: boolean; onClose: () => void; storeId: string }) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Share a private preview">
      <div className="space-y-4 text-sm">
        <p>Anybody with the link sees your unpublished design for 24 hours, also on a phone. They cannot order or change anything.</p>
        {link ? (
          <div className="space-y-2">
            <input readOnly aria-label="Private link" value={link.url} onFocus={(e) => e.target.select()} className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs" />
            <p className="text-xs text-neutral-500">Ends {when(link.expiresAt)}.</p>
            <Button type="button" onClick={() => void navigator.clipboard.writeText(link.url).then(() => setMessage("Copied."))}>Copy link</Button>
          </div>
        ) : (
          <Button type="button" disabled={busy} onClick={async () => {
            setBusy(true);
            const result = await createPreviewLinkAction(storeId);
            setBusy(false);
            if (result.ok) setLink(result);
            else setMessage(result.error);
          }}>Create link</Button>
        )}
        <button type="button" disabled={busy} className="block text-xs underline" onClick={async () => {
          setBusy(true);
          const { error } = await revokePreviewLinksAction(storeId);
          setBusy(false);
          setLink(null);
          setMessage(error ?? "All links you shared so far have ended.");
        }}>End all shared links</button>
        {message && <p role="status">{message}</p>}
      </div>
    </Modal>
  );
}
