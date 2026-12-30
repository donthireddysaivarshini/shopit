"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import {
  addThemeSectionAction,
  deleteThemeSectionAction,
  saveCustomiserDraftAction,
  toggleThemeSectionAction,
} from "@/lib/actions/storefront-content-actions";
import { themeCssVars, themeSchema, type StoreTheme } from "@/lib/theme";
import { uploadPhoto } from "@/components/dashboard/media-picker";
import { PreviewFrame } from "@/components/dashboard/theme-editor/preview-frame";
import type { ToPreview } from "@/templates/core/preview-messages";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { previewPath } from "@/lib/preview";

const AUTOSAVE_MS = 900;

export function CustomizerStudio({
  storeId,
  isLive,
  initialTheme,
  templateId,
  productCardStyle,
  templates,
  announcementEnabled,
  announcementText,
  announcementLink,
  maintenanceMode,
  maintenanceMessage,
  sections,
}: {
  storeId: string;
  isLive: boolean;
  initialTheme: StoreTheme;
  templateId: string;
  productCardStyle: string;
  templates: { id: string; key: string; name: string }[];
  announcementEnabled: boolean;
  announcementText: string;
  announcementLink: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  sections: { id: string; type: string; title: string | null; isEnabled: boolean }[];
}) {
  const [state, setState] = useState<{ error: string | null; success: string | null }>({ error: null, success: null });
  const [logoUrl, setLogoUrl] = useState(initialTheme.logoUrl);
  const [uploading, setUploading] = useState(false);
  const [busy, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const tell = (m: ToPreview) => frame.current?.contentWindow?.postMessage(m, window.location.origin);
  const refresh = () => tell({ type: "design:refresh" });

  /** The form is saved as a draft by itself; the preview is the shop with that draft. Saves never overtake each other. */
  const save = useCallback((publishNow: boolean) => {
    clearTimeout(timer.current);
    const next = queue.current.then(async () => {
      if (!form.current) return;
      const data = new FormData(form.current);
      data.set("publishNow", String(publishNow));
      setState(await saveCustomiserDraftAction(storeId, { error: null, success: null }, data).catch(() => ({ error: "Not saved. Check your connection.", success: null })));
      frame.current?.contentWindow?.postMessage({ type: "design:refresh" } satisfies ToPreview, window.location.origin);
    });
    queue.current = next;
    return next;
  }, [storeId]);
  const changed = () => {
    const colours = themeSchema.pick({ primaryColor: true, secondaryColor: true }).safeParse(Object.fromEntries(new FormData(form.current!)));
    if (colours.success) tell({ type: "design:css", css: themeCssVars({ ...initialTheme, ...colours.data }) as Record<string, string> });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(false), AUTOSAVE_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  async function changeLogo(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      setLogoUrl((await uploadPhoto(storeId, file, "theme")).url);
      timer.current = setTimeout(() => void save(false), 50); // after the hidden field has the new address
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : "The upload failed.", success: null });
    }
    setUploading(false);
  }

  return (
    <div className="grid gap-6 xl:grid-cols-12">
      {/* Left Editor Panel */}
      <div className="space-y-6 xl:col-span-6">
        <form
          ref={form}
          onChange={(e) => (e.target as HTMLElement).getAttribute("type") !== "file" && changed()}
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(() => save(true));
          }}
          className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">Theme, Template &amp; Announcement</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="templateId">Template layout</Label>
              <Select id="templateId" name="templateId" defaultValue={templateId}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="productCardStyle">Product card style</Label>
              <Select id="productCardStyle" name="productCardStyle" defaultValue={productCardStyle}>
                <option value="MINIMAL">Minimal</option>
                <option value="IMAGE_FOCUSED">Image Focused</option>
                <option value="QUICK_ADD">Quick Add</option>
                <option value="DETAILED">Detailed</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="primaryColor">Primary color</Label>
              <Input id="primaryColor" name="primaryColor" type="color" defaultValue={initialTheme.primaryColor} />
            </div>
            <div>
              <Label htmlFor="secondaryColor">Secondary color</Label>
              <Input
                id="secondaryColor"
                name="secondaryColor"
                type="color"
                defaultValue={initialTheme.secondaryColor}
              />
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium text-neutral-700">Logo</p>
            <input type="hidden" name="logoUrl" value={logoUrl} />
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
              {logoUrl && <img src={logoUrl} alt="Your logo" className="h-10 max-w-32 object-contain" />}
              <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-neutral-300 px-3 text-sm focus-within:ring-2 hover:border-black">
                {uploading ? "Uploading..." : logoUrl ? "Change logo" : "Upload logo"}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploading} className="sr-only" onChange={(e) => void changeLogo(e.target.files?.[0])} />
              </label>
              {logoUrl && <button type="button" className="text-xs underline" onClick={() => { setLogoUrl(""); timer.current = setTimeout(() => void save(false), 50); }}>Remove logo</button>}
            </div>
          </div>

          <div>
            <Label htmlFor="heroHeadline">Hero headline</Label>
            <Input id="heroHeadline" name="heroHeadline" defaultValue={initialTheme.heroHeadline} required />
          </div>
          <div>
            <Label htmlFor="heroSubtext">Hero subtext</Label>
            <Input id="heroSubtext" name="heroSubtext" defaultValue={initialTheme.heroSubtext} required />
          </div>

          <div className="space-y-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-neutral-800">
              <input type="checkbox" name="announcementEnabled" defaultChecked={announcementEnabled} />
              Show top announcement bar
            </label>
            <Input
              name="announcementText"
              defaultValue={announcementText}
              placeholder="Free shipping across India on orders over ₹999!"
            />
            <Input name="announcementLink" defaultValue={announcementLink} placeholder="/cart or https://... (optional)" />
          </div>

          <div className="space-y-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-neutral-800">
              <input type="checkbox" name="maintenanceMode" defaultChecked={maintenanceMode} />
              Close the shop for maintenance (shoppers see a notice)
            </label>
            <Input
              name="maintenanceMessage"
              defaultValue={maintenanceMessage}
              placeholder="Updating catalog — back in 10 minutes!"
            />
          </div>

          {state.error && <p role="alert" className="text-sm text-neutral-900">{state.error}</p>}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" disabled={busy}>{busy ? "Publishing..." : isLive ? "Publish" : "Use this design"}</Button>
            <p role="status" className="text-xs text-neutral-600">{state.success ?? "Changes are saved by themselves. Shoppers see them after you publish."}</p>
          </div>
        </form>

        {/* Home Content Sections */}
        <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="text-base font-bold text-neutral-900">Home content blocks</h2>
          <ul className="space-y-2">
            {sections.map((sec) => (
              <li
                key={sec.id}
                className="flex items-center justify-between rounded-xl border border-neutral-100 bg-neutral-50 px-3 py-2 text-xs"
              >
                <span>
                  <strong className="text-neutral-900">{sec.title || sec.type}</strong>{" "}
                  <span className="text-neutral-400">({sec.type})</span>
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      startTransition(async () => {
                        await toggleThemeSectionAction(storeId, sec.id, !sec.isEnabled);
                        refresh();
                      })
                    }
                    className="font-semibold text-brand-700 hover:underline"
                  >
                    {sec.isEnabled ? "Enabled" : "Disabled"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      startTransition(async () => {
                        await deleteThemeSectionAction(storeId, sec.id);
                        refresh();
                      })
                    }
                    className="font-semibold text-neutral-900 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <form action={addThemeSectionAction.bind(null, storeId)} className="flex gap-2 pt-2">
            <Select name="type" defaultValue="COLLECTIONS" className="w-44 py-1.5 text-xs">
              <option value="COLLECTIONS">Collections strip</option>
              <option value="TRUST_BADGES">Trust badges</option>
              <option value="BANNER">Promo banner</option>
            </Select>
            <Input name="title" placeholder="Section title" className="py-1.5 text-xs" />
            <Button type="submit" variant="secondary" className="shrink-0 py-1.5 text-xs">
              + Add section
            </Button>
          </form>
        </div>
      </div>

      {/* The real shop with the draft */}
      <div className="xl:sticky xl:top-6 xl:col-span-6 xl:self-start">
        <PreviewFrame frame={frame} src={previewPath(storeId)} title="Live storefront preview" />
      </div>
    </div>
  );
}
