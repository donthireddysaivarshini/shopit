"use client";

import { useId, useState } from "react";
import { MediaPicker, type LibraryPhoto } from "@/components/dashboard/media-picker";
import { TextEditor } from "@/components/dashboard/text-page-form";
import { thumbnailUrl } from "@/lib/image-sizes";
import type { Choice, LinkChoices } from "@/lib/link-choices";
import { FONT_KEYS, ICON_KEYS, videoValueSchema, type ImageValue, type LinkValue, type SettingDef, type VideoValue } from "@/templates/core/settings";

export type EditorChoices = LinkChoices & { menus: { handle: string; name: string }[] };
export type FieldContext = { storeId: string; library: LibraryPhoto[]; onUploaded: (photo: LibraryPhoto) => void; choices: EditorChoices };

const field = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black";
const pretty = (key: string) => key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const LINKS: { kind: LinkValue["kind"]; label: string; choices?: keyof LinkChoices }[] = [
  { kind: "collection", label: "Collection", choices: "collections" }, { kind: "category", label: "Category", choices: "categories" }, { kind: "product", label: "Product", choices: "products" },
  { kind: "page", label: "Page", choices: "pages" }, { kind: "policy", label: "Policy", choices: "policies" }, { kind: "all_products", label: "All products" }, { kind: "home", label: "Home page" },
  { kind: "search", label: "Search" }, { kind: "contact", label: "Contact form" }, { kind: "url", label: "Another website" },
];

function LinkField({ id, value, onChange, choices }: { id: string; value: LinkValue | null; onChange: (v: LinkValue | null) => void; choices: LinkChoices }) {
  // A kind without its target is not a link yet, so it is kept here until something is chosen.
  const [kind, setKind] = useState<LinkValue["kind"] | "">(value?.kind ?? "");
  const [url, setUrl] = useState(value?.kind === "url" ? value.url : "");
  const current = value?.kind ?? kind;
  const list = LINKS.find((l) => l.kind === current)?.choices;
  return (
    <div className="space-y-2">
      <select
        id={id} className={field} value={current}
        onChange={(e) => {
          const next = e.target.value as LinkValue["kind"] | "";
          setKind(next);
          const simple = next !== "" && next !== "url" && !LINKS.find((l) => l.kind === next)?.choices;
          onChange(simple ? ({ kind: next } as LinkValue) : null);
        }}
      >
        <option value="">No link</option>
        {LINKS.map((l) => <option key={l.kind} value={l.kind}>{l.label}</option>)}
      </select>
      {list && (
        <select aria-label="Which one" className={field} value={value && "id" in value ? value.id : ""} onChange={(e) => onChange(e.target.value ? ({ kind: current, id: e.target.value } as LinkValue) : null)}>
          <option value="">Choose...</option>
          {choices[list].map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      {current === "url" && (
        <input
          aria-label="Address" type="url" className={field} placeholder="https://" value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            onChange(/^(https?:\/\/[^\s/]+|mailto:.+|tel:.+)/i.test(e.target.value.trim()) ? { kind: "url", url: e.target.value.trim(), newTab: true } : null);
          }}
        />
      )}
    </div>
  );
}

function ImageField({ value, onChange, context }: { value: ImageValue | null; onChange: (v: ImageValue | null) => void; context: FieldContext }) {
  const photo = value && context.library.find((p) => p.mediaId === value.mediaId);
  return (
    <div className="space-y-2">
      {value && (
        <div className="flex items-start gap-3">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host
            <img src={thumbnailUrl(photo.url)} alt="" className="h-16 w-16 rounded-lg object-cover" />
          ) : <span className="flex h-16 w-16 items-center justify-center rounded-lg bg-neutral-100 text-[10px]">Deleted</span>}
          <div className="flex-1 space-y-1">
            <input aria-label="Describe the photo" className={field} maxLength={200} placeholder="Describe the photo" value={value.alt} onChange={(e) => onChange({ ...value, alt: e.target.value })} />
            <button type="button" className="text-xs underline" onClick={() => onChange(null)}>Remove photo</button>
          </div>
        </div>
      )}
      {value && (
        <label className="block text-xs text-neutral-500">
          Most important part, from left to right
          <input type="range" min={0} max={100} step={5} value={value.focalX ?? 50} onChange={(e) => onChange({ ...value, focalX: Number(e.target.value) })} className="w-full" />
        </label>
      )}
      <MediaPicker
        storeId={context.storeId} library={context.library} folder="theme" max={1}
        onPick={([picked]) => {
          context.onUploaded(picked);
          onChange({ mediaId: picked.mediaId, alt: picked.alt });
        }}
      />
    </div>
  );
}

function VideoField({ id, value, onChange }: { id: string; value: VideoValue | null; onChange: (v: VideoValue | null) => void }) {
  const [text, setText] = useState(value ? `https://youtu.be/${value.videoId}` : "");
  const parsed = videoValueSchema.safeParse({ kind: "youtube", videoId: text });
  return (
    <>
      <input id={id} className={field} placeholder="https://www.youtube.com/watch?v=..." value={text} onChange={(e) => {
        setText(e.target.value);
        onChange(videoValueSchema.safeParse({ kind: "youtube", videoId: e.target.value }).data ?? null);
      }} />
      {text && !parsed.success && <p className="mt-1 text-xs">Paste the address of a YouTube video.</p>}
    </>
  );
}

function ListField({ id, value, onChange, all, max }: { id: string; value: string[]; onChange: (v: string[]) => void; all: Choice[]; max: number }) {
  const name = (key: string) => all.find((c) => c.id === key)?.name ?? "No longer available";
  const move = (from: number, to: number) => {
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <div className="space-y-2">
      <ol className="space-y-1">
        {value.map((key, i) => (
          <li key={key} className="flex items-center gap-1 rounded-lg border border-neutral-200 px-2 py-1 text-xs">
            <span className="flex-1">{name(key)}</span>
            <button type="button" aria-label={`Move ${name(key)} up`} disabled={i === 0} className="p-1.5 disabled:opacity-30" onClick={() => move(i, i - 1)}>↑</button>
            <button type="button" aria-label={`Move ${name(key)} down`} disabled={i === value.length - 1} className="p-1.5 disabled:opacity-30" onClick={() => move(i, i + 1)}>↓</button>
            <button type="button" aria-label={`Take out ${name(key)}`} className="p-1.5" onClick={() => onChange(value.filter((v) => v !== key))}>×</button>
          </li>
        ))}
      </ol>
      {value.length < max && (
        <select id={id} className={field} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])}>
          <option value="">Add...</option>
          {all.filter((c) => !value.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
    </div>
  );
}

/** The form field of one setting. A new kind of section needs no new code here. */
export function SettingField({ def, value, onChange, context }: { def: SettingDef; value: unknown; onChange: (value: unknown) => void; context: FieldContext }) {
  const id = useId();
  const { choices } = context;
  const pick = (list: Choice[], extra?: Choice) => (
    <select id={id} className={field} value={value as string} onChange={(e) => onChange(e.target.value)}>
      <option value="">Nothing chosen</option>
      {extra && !list.some((c) => c.id === value) && <option value={extra.id}>{extra.name}</option>}
      {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
  if (def.type === "checkbox") {
    return (
      <div>
        <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={value as boolean} onChange={(e) => onChange(e.target.checked)} /> {def.label}</label>
        {def.info && <p className="text-xs text-neutral-500">{def.info}</p>}
      </div>
    );
  }
  let control;
  switch (def.type) {
    case "text":
      control = <input id={id} className={field} maxLength={def.maxLength} value={value as string} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "textarea":
      control = <textarea id={id} className={field} rows={3} maxLength={def.maxLength} value={value as string} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "richtext":
      control = <TextEditor id={id} compact rows={6} maxLength={def.maxLength} value={value as string} onChange={onChange} />;
      break;
    case "range":
      control = (
        <div className="flex items-center gap-3">
          <input id={id} type="range" min={def.min} max={def.max} step={def.step} value={value as number} onChange={(e) => onChange(Number(e.target.value))} className="flex-1" />
          <output htmlFor={id} className="w-14 text-right text-xs">{value as number}{def.unit}</output>
        </div>
      );
      break;
    case "select":
      control = <select id={id} className={field} value={value as string} onChange={(e) => onChange(e.target.value)}>{def.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
      break;
    case "color":
      control = <ColorField id={id} value={value as string} onChange={onChange} />;
      break;
    case "font":
      control = <select id={id} className={field} value={value as string} onChange={(e) => onChange(e.target.value)}>{FONT_KEYS.map((k) => <option key={k} value={k}>{pretty(k)}</option>)}</select>;
      break;
    case "icon":
      control = <select id={id} className={field} value={value as string} onChange={(e) => onChange(e.target.value)}>{ICON_KEYS.map((k) => <option key={k} value={k}>{pretty(k)}</option>)}</select>;
      break;
    case "image":
      control = <ImageField value={value as ImageValue | null} onChange={onChange} context={context} />;
      break;
    case "video":
      control = <VideoField id={id} value={value as VideoValue | null} onChange={onChange} />;
      break;
    case "link":
      control = <LinkField id={id} value={value as LinkValue | null} onChange={onChange} choices={choices} />;
      break;
    case "collection": {
      const handle = String(value).startsWith("handle:") ? { id: String(value), name: pretty(String(value).slice(7)) } : undefined;
      control = pick(choices.collections, handle);
      break;
    }
    case "category":
      control = pick(choices.categories);
      break;
    case "product":
      control = pick(choices.products);
      break;
    case "page":
      control = pick(choices.pages);
      break;
    case "menu":
      control = pick(choices.menus.map((m) => ({ id: m.handle, name: m.name })));
      break;
    case "product_list":
      control = <ListField id={id} value={value as string[]} onChange={onChange} all={choices.products} max={def.max} />;
      break;
    case "category_list":
      control = <ListField id={id} value={value as string[]} onChange={onChange} all={choices.categories} max={def.max} />;
      break;
  }
  const group = ["image"].includes(def.type);
  return (
    <div role={group ? "group" : undefined} aria-label={group ? def.label : undefined}>
      {group ? <p className="mb-1 text-xs font-medium text-neutral-700">{def.label}</p> : <label htmlFor={id} className="mb-1 block text-xs font-medium text-neutral-700">{def.label}</label>}
      {control}
      {def.info && <p className="mt-1 text-xs text-neutral-500">{def.info}</p>}
    </div>
  );
}

function ColorField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  // Undo or another field changed the colour: the text follows.
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <div className="flex items-center gap-2">
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-12 cursor-pointer rounded border border-neutral-300" />
      <input
        aria-label="Colour code" value={text} maxLength={7} className={`${field} w-28 font-mono`}
        onChange={(e) => {
          setText(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
    </div>
  );
}
