"use client";

import { useRef, useState, type ReactNode } from "react";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { RichText } from "@/components/storefront/rich-text";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { PageFormState } from "@/lib/actions/page-actions";

type Saved = { title: string; slug?: string; contentMd: string; published: boolean; seoTitle: string | null; seoDescription: string | null; updatedAt: string | null };

const TOOLS = ["Heading", "Bold", "Italic", "List", "Numbered list", "Link"] as const;

/** Buttons that write simple text marks, with the result beside the text. */
export function TextEditor({ name, value, onChange, id, rows = 16, maxLength = 100_000, compact = false }: { /** Without the result beside it, for small places. */ compact?: boolean; name?: string; value: string; onChange: (text: string) => void; id: string; rows?: number; maxLength?: number }) {
  const box = useRef<HTMLTextAreaElement>(null);
  function wrap(before: string, after = "", line = false) {
    const el = box.current;
    if (!el) return;
    const [from, to] = [el.selectionStart, el.selectionEnd];
    const start = line ? value.lastIndexOf("\n", from - 1) + 1 : from;
    const picked = value.slice(start, to) || (line ? "" : "text");
    const text = line ? picked.split("\n").map((l) => before + l).join("\n") : before + picked + after;
    onChange(value.slice(0, start) + text + value.slice(to));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + (line ? 0 : before.length), start + text.length - after.length);
    });
  }
  function format(tool: (typeof TOOLS)[number]) {
    if (tool === "Heading") wrap("## ", "", true);
    if (tool === "Bold") wrap("**", "**");
    if (tool === "Italic") wrap("*", "*");
    if (tool === "List") wrap("- ", "", true);
    if (tool === "Numbered list") wrap("1. ", "", true);
    if (tool === "Link") {
      const address = prompt("Address of the link", "https://");
      if (address) wrap("[", `](${address.trim()})`);
    }
  }
  return (
    <div>
      <div role="toolbar" aria-label="Format text" className="flex flex-wrap gap-1 pb-2">
        {TOOLS.map((label) => <button key={label} type="button" onClick={() => format(label)} className="rounded border border-neutral-300 px-2.5 py-1.5 text-xs hover:border-black">{label}</button>)}
      </div>
      <div className={compact ? "" : "grid gap-4 lg:grid-cols-2"}>
        <Textarea ref={box} id={id} name={name} rows={rows} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} />
        {!compact && <div aria-label="Result" role="region" className="max-h-120 overflow-y-auto rounded-lg border border-dashed border-neutral-300 p-4 text-sm">
          {value.trim() ? <RichText text={value} /> : <p className="text-neutral-400">The result appears here.</p>}
        </div>}
      </div>
    </div>
  );
}

export function TextPageForm({
  action, saved, kind, menus = [], standardText, photo,
}: {
  /** The field for a photo, on pages the merchant writes. */
  photo?: ReactNode;
  action: (state: PageFormState, data: FormData) => Promise<PageFormState>; saved: Saved; kind: "page" | "policy"; menus?: { id: string; name: string }[]; standardText?: { title: string; contentMd: string };
}) {
  const { state, pending, onSubmit } = useKeptForm(action, { error: null });
  const [title, setTitle] = useState(saved.title);
  const [text, setText] = useState(saved.contentMd);
  const [published, setPublished] = useState(saved.published);
  const [comparing, setComparing] = useState(false);
  return (
    <form onSubmit={onSubmit} className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-5">
      <input type="hidden" name="expectedUpdatedAt" value={saved.updatedAt ?? ""} />
      <div>
        <Label htmlFor="page-title">Title</Label>
        <Input id="page-title" name="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="page-content">Text</Label>
        <TextEditor id="page-content" name="contentMd" value={text} onChange={setText} />
      </div>
      {photo}
      {standardText && (
        <div className="rounded-lg border border-neutral-200 p-4 text-sm">
          <button type="button" className="underline" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>Create from my store details</button>
          <p className="mt-1 text-xs text-neutral-500">A starting point made from your settings, not legal advice. Your own text stays until you choose to replace it and save.</p>
          {comparing && (
            <div className="mt-4 space-y-3">
              <div className="max-h-80 overflow-y-auto rounded-lg bg-neutral-50 p-4"><RichText text={standardText.contentMd} /></div>
              <Button type="button" variant="secondary" onClick={() => {
                if (text.trim() && text !== standardText.contentMd && !confirm("Replace the text above with this one? Nothing is saved yet.")) return;
                setText(standardText.contentMd);
                setTitle(title || standardText.title);
                setComparing(false);
              }}>Use this text</Button>
            </div>
          )}
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-xs font-medium text-neutral-600">{kind === "page" ? "Web address and search engines" : "Search engines"}</summary>
        <div className="mt-3 space-y-3">
          {kind === "page" && (
            <div>
              <Label htmlFor="page-slug">Web address (the old one leads to the new one)</Label>
              <Input id="page-slug" name="slug" defaultValue={saved.slug} placeholder="Made from the title" />
            </div>
          )}
          <div>
            <Label htmlFor="page-seo-title">Search title</Label>
            <Input id="page-seo-title" name="seoTitle" maxLength={120} defaultValue={saved.seoTitle ?? ""} />
          </div>
          <div>
            <Label htmlFor="page-seo-description">Search description</Label>
            <Textarea id="page-seo-description" name="seoDescription" rows={2} maxLength={320} defaultValue={saved.seoDescription ?? ""} />
          </div>
        </div>
      </details>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <Label htmlFor="page-status">Status</Label>
          <Select id="page-status" value={published ? "1" : "0"} onChange={(e) => setPublished(e.target.value === "1")}>
            <option value="1">Published: everybody can read it</option>
            <option value="0">Draft: only your team can see it</option>
          </Select>
          {kind === "page" ? <input type="hidden" name="status" value={published ? "PUBLISHED" : "DRAFT"} /> : <input type="hidden" name="isPublished" value={published ? "on" : "off"} />}
        </div>
        {menus.length > 0 && (
          <div>
            <Label htmlFor="page-menu">Add to a menu</Label>
            <Select id="page-menu" name="addToMenuId" defaultValue="">
              <option value="">No</option>
              {menus.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </div>
        )}
      </div>
      {state.error && <p role="alert" className="text-sm">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save"}</Button>
    </form>
  );
}
