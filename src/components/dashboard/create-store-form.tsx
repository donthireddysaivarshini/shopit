"use client";

import { useActionState, useEffect, useState } from "react";
import { createStoreAction, type FormState } from "@/lib/actions/store-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import clsx from "clsx";

type TemplateOption = { id: string; key: string; name: string; description: string };

const initialState: FormState = { error: null };

export function CreateStoreForm({
  templates,
  storeRootDomain,
  initialTemplateKey,
}: {
  templates: TemplateOption[];
  storeRootDomain: string;
  initialTemplateKey?: string;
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
        <Label htmlFor="templateId">Choose a template</Label>
        <input type="hidden" name="templateId" value={selectedTemplateId} />
        <div className="grid gap-3 sm:grid-cols-3">
          {templates.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => setSelectedTemplateId(template.id)}
              className={clsx(
                "rounded-lg border p-4 text-left transition-colors",
                selectedTemplateId === template.id
                  ? "border-black ring-1 ring-black"
                  : "border-neutral-200 hover:border-neutral-300"
              )}
            >
              <p className="font-medium text-neutral-900">{template.name}</p>
              <p className="mt-1 text-xs text-neutral-500">{template.description}</p>
            </button>
          ))}
        </div>
      </div>

      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating..." : "Create store"}
      </Button>
    </form>
  );
}
