"use client";

import { useActionState, useState, useTransition } from "react";
import clsx from "clsx";
import {
  addThemeSectionAction,
  deleteThemeSectionAction,
  saveCustomiserDraftAction,
  toggleThemeSectionAction,
  type ContentActionState,
} from "@/lib/actions/storefront-content-actions";
import type { StoreTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { previewPath } from "@/lib/preview";

const initialState: ContentActionState = { error: null, success: null };

export function CustomizerStudio({
  storeId,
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
  const [state, formAction, pending] = useActionState(
    saveCustomiserDraftAction.bind(null, storeId),
    initialState
  );
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [previewKey, setPreviewKey] = useState(0);
  const [busy, startTransition] = useTransition();

  return (
    <div className="grid gap-6 xl:grid-cols-12">
      {/* Left Editor Panel */}
      <div className="space-y-6 xl:col-span-6">
        <form action={formAction} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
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
            <Label htmlFor="logoUrl">Logo URL (optional)</Label>
            <Input id="logoUrl" name="logoUrl" defaultValue={initialTheme.logoUrl ?? ""} placeholder="https://..." />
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
              Maintenance mode (shows 503 screen to shoppers)
            </label>
            <Input
              name="maintenanceMessage"
              defaultValue={maintenanceMessage}
              placeholder="Updating catalog — back in 10 minutes!"
            />
          </div>

          {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
          {state.success && <p className="text-sm font-medium text-neutral-900">{state.success}</p>}

          <div className="flex flex-wrap gap-3 pt-1">
            <Button
              type="submit"
              name="publishNow"
              value="false"
              variant="secondary"
              disabled={pending}
              onClick={() => setTimeout(() => setPreviewKey((k) => k + 1), 600)}
            >
              Save draft
            </Button>
            <Button
              type="submit"
              name="publishNow"
              value="true"
              disabled={pending}
              onClick={() => setTimeout(() => setPreviewKey((k) => k + 1), 600)}
            >
              {pending ? "Publishing..." : "Publish live"}
            </Button>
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
                        setPreviewKey((k) => k + 1);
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
                        setPreviewKey((k) => k + 1);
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

      {/* Right Split-Screen Live Preview */}
      <div className="space-y-3 xl:col-span-6">
        <div className="flex items-center justify-between rounded-2xl border border-neutral-200 bg-white px-4 py-3 shadow-lift">
          <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Live Storefront Preview</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewport("desktop")}
              className={clsx(
                "rounded-lg px-2.5 py-1 text-xs font-semibold",
                viewport === "desktop" ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600"
              )}
            >
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setViewport("mobile")}
              className={clsx(
                "rounded-lg px-2.5 py-1 text-xs font-semibold",
                viewport === "mobile" ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600"
              )}
            >
              Mobile (360px)
            </button>
            <Button type="button" variant="ghost" onClick={() => setPreviewKey((k) => k + 1)} className="px-2 py-1 text-xs">
              Refresh
            </Button>
          </div>
        </div>

        <div className="flex justify-center rounded-2xl border border-neutral-200 bg-neutral-100 p-4">
          <iframe
            key={previewKey}
            title="Live storefront preview"
            src={previewPath(storeId)}
            className={clsx(
              "h-[640px] rounded-xl border border-neutral-300 bg-white shadow-sm transition-all",
              viewport === "mobile" ? "w-[360px]" : "w-full"
            )}
          />
        </div>
      </div>
    </div>
  );
}
