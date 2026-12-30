"use client";

import Link from "next/link";
import { useState } from "react";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { Button } from "@/components/ui/button";
import { publishThemeAction } from "@/lib/actions/theme-actions";
import { previewPath } from "@/lib/preview";
import { readableOn } from "@/templates/core/colors";
import type { ThemeDocument } from "@/templates/core/define";
import type { ThemeProblem } from "@/templates/core/document";
import * as edit from "@/templates/core/edit";
import type { SettingDef } from "@/templates/core/settings";
import { getManifest } from "@/templates/registry";
import { PreviewFrame } from "./preview-frame";
import { SettingField, type EditorChoices, type FieldContext } from "./setting-field";
import { SAVE_TEXT, useThemeDraft } from "./use-theme-draft";

/**
 * The handful of design settings a new merchant needs first. They are the same settings of the same draft as
 * in the full editor, and the preview is the shop itself, so nothing here can differ from the storefront.
 */
export function BrandStep({ storeId, templateKey, document: savedDocument, revision, hasChanges, isLive, choices, library: firstPhotos }: {
  storeId: string;
  templateKey: string;
  document: ThemeDocument;
  revision: number;
  hasChanges: boolean;
  /** Shoppers can already see this store. */
  isLive: boolean;
  choices: EditorChoices;
  library: LibraryPhoto[];
}) {
  const manifest = getManifest(templateKey)!;
  const [doc, setDoc] = useState(savedDocument);
  const [library, setLibrary] = useState(firstPhotos);
  const [changed, setChanged] = useState(hasChanges);
  const [problems, setProblems] = useState<ThemeProblem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { frame, save, flush } = useThemeDraft({
    storeId, doc, savedDocument, savedRevision: revision,
    onChanged: () => {
      setChanged(true);
      setMessage(null);
    },
    onProblems: (found, text) => {
      setProblems(found);
      setMessage(text);
    },
  });
  const context: FieldContext = { storeId, library, choices, onUploaded: (photo) => setLibrary((prev) => (prev.some((p) => p.mediaId === photo.mediaId) ? prev : [photo, ...prev])) };

  const globalField = (group: string, id: string, label: string, info?: string, alsoReadable?: string) => {
    const def = manifest.globals.find((g) => g.id === group)!.settings.find((s) => s.id === id)!;
    const change = (value: unknown) => {
      let next = edit.setGlobal(doc, group, id, value);
      // The words on a new colour turn black or white, whichever can be read.
      if (alsoReadable) next = edit.setGlobal(next, group, alsoReadable, readableOn(String(value)));
      setDoc(next);
    };
    return <SettingField key={`${group}.${id}`} def={{ ...def, label, info } as SettingDef} value={doc.settings[group][id]} context={context} onChange={change} />;
  };

  const { home } = doc.templates;
  const heroId = home.order.find((id) => home.sections[id].type === "hero_slider" && !home.sections[id].disabled);
  const slideId = heroId && home.sections[heroId].blockOrder?.find((id) => !home.sections[heroId].blocks![id].disabled);
  const slideDefs = (manifest.sections.hero_slider.blocks as readonly { type: string; settings: readonly SettingDef[] }[])[0].settings;
  const heroField = (id: string, label: string, info?: string) => {
    const def = slideDefs.find((s) => s.id === id)!;
    return (
      <SettingField
        key={id} def={{ ...def, label, info } as SettingDef} value={home.sections[heroId!].blocks![slideId!].settings[id]} context={context}
        onChange={(value) => setDoc(edit.setSetting(doc, "home", heroId!, slideId!, id, value))}
      />
    );
  };

  async function publish() {
    setBusy(true);
    if (await flush()) {
      const result = await publishThemeAction(storeId).catch(() => null);
      if (result?.ok) setChanged(false);
      setProblems(result && !result.ok ? result.problems : []);
      setMessage(result?.ok ? "Published. Shoppers see the new design now." : (result?.error ?? "Not published. Check your connection."));
    }
    setBusy(false);
  }

  const group = "space-y-4 rounded-xl border border-neutral-200 bg-white p-5";
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr] lg:items-start">
      <div className="space-y-4">
        <section aria-label="Logo and colours" className={group}>
          <h2 className="text-base font-semibold">Logo and colours</h2>
          {globalField("brand", "logo", "Logo", "Without a logo we show the name of your store.")}
          {globalField("colors", "primary", "Primary colour", "Top bar, buttons and footer.", "primaryText")}
          {globalField("colors", "accent", "Secondary colour", "Button on the big photo and small highlights.", "accentText")}
          {globalField("colors", "background", "Page background")}
        </section>
        <section aria-label="First thing shoppers see" className={group}>
          <h2 className="text-base font-semibold">First thing shoppers see</h2>
          {heroId && slideId ? (
            <>
              {heroField("heading", "Headline")}
              {heroField("subheading", "Text below it")}
              {heroField("desktopImage", "Photo", "A wide photo, best 2400 × 1030.")}
              {heroField("mobileImage", "Photo for phones", "An upright photo. Empty: the photo above.")}
              {heroField("buttonLabel", "Text on the button")}
            </>
          ) : <p className="text-sm text-neutral-600">The big photo is hidden. You can show it again in the full editor.</p>}
        </section>
        <section aria-label="Letters and buttons" className={group}>
          <h2 className="text-base font-semibold">Letters and buttons</h2>
          {globalField("typography", "headingFont", "Font of headings")}
          {globalField("typography", "bodyFont", "Font of texts")}
          {globalField("buttons", "shape", "Shape of buttons")}
        </section>
        <p className="text-sm text-neutral-600">
          Sections, banners, menus, header and footer: <Link href={`/dashboard/stores/${storeId}/customize`} className="font-medium underline">open the full design editor</Link>.
        </p>
      </div>

      <div className="space-y-3 lg:sticky lg:top-6">
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" aria-label="Design" className="flex-1 text-xs text-neutral-600">{SAVE_TEXT[save]}{isLive ? (changed ? ". Shoppers see it after you publish." : "") : ". Shoppers see it when you go live."}</p>
          {save === "failed" && <button type="button" className="text-xs underline" onClick={() => void flush()}>Try again</button>}
          {isLive && <Button type="button" disabled={busy || !changed || save === "conflict"} onClick={() => void publish()}>{busy ? "Publishing..." : "Publish design"}</Button>}
        </div>
        {save === "conflict" && <p role="alert" className="rounded-lg border border-neutral-900 p-3 text-sm">Somebody else changed the design at the same time. <button type="button" className="underline" onClick={() => window.location.reload()}>Load the newest version</button></p>}
        {(message || problems.length > 0) && <div role={problems.length > 0 ? "alert" : "status"} className="rounded-lg border border-neutral-300 p-3 text-sm">{message}{problems.map((p, i) => <p key={i}>{p.message}</p>)}</div>}
        <PreviewFrame frame={frame} src={previewPath(storeId)} title="Preview of your store" />
      </div>
    </div>
  );
}
