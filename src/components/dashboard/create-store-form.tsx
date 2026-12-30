"use client";

import { useActionState, useEffect, useState } from "react";
import { createStoreAction, type FormState } from "@/lib/actions/store-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import clsx from "clsx";
import { TemplateThumbnail } from "@/components/marketing/template-thumbnail";

type TemplateOption = { id: string; key: string; name: string; description: string; previewImageUrl: string };

const initialState: FormState = { error: null };

export function CreateStoreForm({
  templates,
  storeRootDomain,
  initialTemplateKey,
  demoUrls,
}: {
  templates: TemplateOption[];
  storeRootDomain: string;
  initialTemplateKey?: string;
  demoUrls: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(createStoreAction, initialState);
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    (templates.find((t) => t.key === initialTemplateKey) ?? templates[0])?.id ?? ""
  );
  const [subdomain, setSubdomain] = useState("");
  const [availability, setAvailability] = useState<{
    checked: boolean;
    available: boolean;
    normalized: string;
    reason: string | null;
  }>({ checked: false, available: true, normalized: "", reason: null });

  useEffect(() => {
    const trimmed = subdomain.trim();
    if (!trimmed) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/subdomains/check?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          available: boolean;
          normalized: string;
          reason: string | null;
        };
        setAvailability({
          checked: true,
          available: data.available,
          normalized: data.normalized,
          reason: data.reason,
        });
      } catch {
        // Ignore aborted checks while typing
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [subdomain]);

  return (
    <form action={formAction} className="space-y-6">
      <div>
        <Label htmlFor="name">Store name</Label>
        <Input id="name" name="name" required placeholder="Aroma Coffee Co." />
      </div>
      <div>
        <Label htmlFor="subdomain">Subdomain</Label>
        <div className="flex items-center gap-1">
          <Input
            id="subdomain"
            name="subdomain"
            placeholder="aroma-coffee"
            value={subdomain}
            onChange={(e) => {
              const next = e.target.value;
              setSubdomain(next);
              if (!next.trim()) {
                setAvailability({ checked: false, available: true, normalized: "", reason: null });
              }
            }}
          />
          <span className="whitespace-nowrap text-sm text-neutral-500">.{storeRootDomain}</span>
        </div>
        {availability.checked && (
          <p className={clsx("mt-1.5 text-xs", availability.available ? "text-neutral-900" : "text-neutral-900")}>
            {availability.available
              ? `✓ ${availability.normalized}.${storeRootDomain} is available`
              : availability.reason}
          </p>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium text-neutral-700">Choose a template</p>
        <input type="hidden" name="templateId" value={selectedTemplateId} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((template) => (
            <div
              key={template.id}
              className={clsx(
                "flex flex-col rounded-xl border p-3 transition-colors",
                selectedTemplateId === template.id ? "border-black ring-1 ring-black" : "border-neutral-200 hover:border-neutral-300"
              )}
            >
              <button type="button" aria-pressed={selectedTemplateId === template.id} onClick={() => setSelectedTemplateId(template.id)} className="flex-1 text-left">
                <TemplateThumbnail name={template.name} demoUrl={demoUrls[template.key]} drawing={template.previewImageUrl} />
                <span className="mt-3 block font-medium text-neutral-900">{template.name}</span>
                <span className="mt-1 block text-xs text-neutral-500">{template.description}</span>
              </button>
              {demoUrls[template.key] && (
                <a href={demoUrls[template.key]} target="_blank" rel="noreferrer" aria-label={`View demo store of ${template.name}`} className="mt-3 text-xs font-medium underline underline-offset-4">
                  View demo store ↗
                </a>
              )}
            </div>
          ))}
        </div>
      </div>

      <label className="flex items-start gap-3 rounded-xl border border-neutral-200 p-4 text-sm">
        <input type="checkbox" name="withSamples" defaultChecked className="mt-0.5 h-4 w-4" />
        <span>
          <span className="block font-medium text-neutral-900">Start with sample products and photos</span>
          <span className="mt-0.5 block text-xs text-neutral-500">Your shop looks finished from the first minute. Change what you like and remove the samples with one click before you open.</span>
        </span>
      </label>

      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Setting up your store..." : "Create store"}
      </Button>
    </form>
  );
}
