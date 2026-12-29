"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { addMenuItemAction, createMenuAction, deleteMenuAction, deleteMenuItemAction, reorderMenuItemsAction, updateMenuItemAction, type MenuActionState } from "@/lib/actions/menu-actions";
import type { LinkChoices } from "@/lib/link-choices";
import type { EditableMenu, LinkKind } from "@/lib/navigation";

type Item = EditableMenu["items"][number];
type Draft = { label: string; linkKind: LinkKind; linkRefId: string; url: string; openInNewTab: boolean };

const KINDS: { value: LinkKind; label: string; choices?: keyof LinkChoices }[] = [
  { value: "CATEGORY", label: "Category", choices: "categories" }, { value: "COLLECTION", label: "Collection", choices: "collections" }, { value: "PRODUCT", label: "Product", choices: "products" },
  { value: "PAGE", label: "Page", choices: "pages" }, { value: "POLICY", label: "Policy", choices: "policies" }, { value: "ALL_PRODUCTS", label: "All products" }, { value: "HOME", label: "Home page" },
  { value: "SEARCH", label: "Search" }, { value: "CONTACT", label: "Contact form" }, { value: "URL", label: "Another website" },
];

function LinkForm({ item, choices, pending, onSave, onCancel }: { item?: Item; choices: LinkChoices; pending: boolean; onSave: (draft: Draft) => void; onCancel?: () => void }) {
  const [draft, setDraft] = useState<Draft>({ label: item?.label ?? "", linkKind: item?.linkKind ?? "CATEGORY", linkRefId: item?.linkRefId ?? "", url: item?.url ?? "", openInNewTab: item?.openInNewTab ?? false });
  const kind = KINDS.find((k) => k.value === draft.linkKind)!;
  const list = kind.choices ? choices[kind.choices] : null;
  const id = (name: string) => `${item?.id ?? "new"}-${name}`;
  return (
    <form
      className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(draft);
      }}
    >
      <div>
        <Label htmlFor={id("kind")}>Opens</Label>
        <Select id={id("kind")} value={draft.linkKind} onChange={(e) => setDraft({ ...draft, linkKind: e.target.value as LinkKind, linkRefId: "" })}>
          {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </Select>
      </div>
      {list ? (
        <div>
          <Label htmlFor={id("ref")}>Which one</Label>
          <Select
            id={id("ref")}
            required
            value={draft.linkRefId}
            onChange={(e) => {
              const picked = list.find((c) => c.id === e.target.value);
              setDraft({ ...draft, linkRefId: e.target.value, label: draft.label || (picked?.name.split(" › ").at(-1) ?? "") });
            }}
          >
            <option value="">Choose...</option>
            {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
      ) : draft.linkKind === "URL" ? (
        <div>
          <Label htmlFor={id("url")}>Address</Label>
          <Input id={id("url")} required value={draft.url} placeholder="https://" onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
          <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" checked={draft.openInNewTab} onChange={(e) => setDraft({ ...draft, openInNewTab: e.target.checked })} /> Open in a new tab</label>
        </div>
      ) : <span className="max-sm:hidden" />}
      <div>
        <Label htmlFor={id("label")}>Name in the menu</Label>
        <Input id={id("label")} required maxLength={60} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
      </div>
      <span className="flex gap-2">
        <Button type="submit" disabled={pending}>{item ? "Save link" : "Add link"}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </span>
    </form>
  );
}

function MenuCard({ storeId, menu, choices }: { storeId: string; menu: EditableMenu; choices: LinkChoices }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [state, setState] = useState<MenuActionState>({ error: null });
  const [pending, start] = useTransition();
  const [formKey, setFormKey] = useState(0);
  const run = (work: () => Promise<MenuActionState>, done?: () => void) =>
    start(async () => {
      const result = await work();
      setState(result);
      if (!result.error) {
        done?.();
        router.refresh();
      }
    });

  const top = menu.items.filter((i) => !i.parentId);
  const below = (id: string) => menu.items.filter((i) => i.parentId === id);
  const tree = top.map((t) => ({ id: t.id, children: below(t.id).map((c) => ({ id: c.id })) }));
  const reorder = (next: typeof tree) => run(() => reorderMenuItemsAction(storeId, menu.id, next));
  const swap = <T,>(list: T[], a: number, b: number) => list.map((x, i) => (i === a ? list[b] : i === b ? list[a] : x));

  const row = (item: Item, position: { i: number; count: number; parent: number | null }) => {
    const { i, count, parent } = position;
    const move = (to: number) => reorder(parent === null ? swap(tree, i, to) : tree.map((t, n) => (n === parent ? { ...t, children: swap(t.children, i, to) } : t)));
    const small = "rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30";
    return (
      <div className="flex flex-wrap items-center gap-2 py-2 text-sm">
        <span className="flex-1">
          <span className="font-semibold">{item.label}</span>{" "}
          <span className="text-neutral-500">{KINDS.find((k) => k.value === item.linkKind)?.label}{item.target ? `: ${item.target}` : item.linkKind === "URL" ? `: ${item.url}` : ""}</span>
          {item.broken && <strong className="ml-2 rounded bg-black px-2 py-0.5 text-xs text-white">Broken link, not shown in the store</strong>}
        </span>
        <button type="button" className={small} disabled={pending || i === 0} aria-label={`Move ${item.label} up`} onClick={() => move(i - 1)}>↑</button>
        <button type="button" className={small} disabled={pending || i === count - 1} aria-label={`Move ${item.label} down`} onClick={() => move(i + 1)}>↓</button>
        {parent === null ? (
          <button
            type="button" className={small} disabled={pending || i === 0 || below(item.id).length > 0} aria-label={`Put ${item.label} below ${top[i - 1]?.label ?? "the link above"}`}
            onClick={() => reorder(tree.flatMap((t, n) => (n === i ? [] : n === i - 1 ? [{ ...t, children: [...t.children, { id: item.id }] }] : [t])))}
          >→</button>
        ) : (
          <button
            type="button" className={small} disabled={pending} aria-label={`Move ${item.label} to the first level`}
            onClick={() => reorder(tree.flatMap((t, n) => (n === parent ? [{ ...t, children: t.children.filter((c) => c.id !== item.id) }, { id: item.id, children: [] }] : [t])))}
          >←</button>
        )}
        <button type="button" className="text-xs underline" aria-label={`Edit ${item.label}`} onClick={() => setEditing(editing === item.id ? null : item.id)}>Edit</button>
        <button
          type="button" className="text-xs underline" disabled={pending} aria-label={`Delete ${item.label}`}
          onClick={() => (below(item.id).length === 0 || confirm(`Delete "${item.label}" and the ${below(item.id).length} links below it?`)) && run(() => deleteMenuItemAction(storeId, item.id))}
        >Delete</button>
        {editing === item.id && <div className="w-full pb-3"><LinkForm item={item} choices={choices} pending={pending} onCancel={() => setEditing(null)} onSave={(d) => run(() => updateMenuItemAction(storeId, item.id, d), () => setEditing(null))} /></div>}
      </div>
    );
  };

  return (
    <section aria-label={menu.name} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{menu.name}</h2>
        {!menu.isSystem && <button type="button" className="text-xs underline" disabled={pending} onClick={() => confirm(`Delete the menu "${menu.name}"?`) && run(() => deleteMenuAction(storeId, menu.id))}>Delete menu</button>}
      </div>
      {top.length === 0 && <p className="text-sm text-neutral-500">{menu.handle === "main-menu" ? "No links yet. Until you add some, the store shows your categories." : "No links yet."}</p>}
      <ul className="divide-y divide-neutral-200">
        {top.map((item, i) => (
          <li key={item.id}>
            {row(item, { i, count: top.length, parent: null })}
            {below(item.id).length > 0 && (
              <ul className="ml-6 border-l border-neutral-200 pl-4">
                {below(item.id).map((child, n, all) => <li key={child.id}>{row(child, { i: n, count: all.length, parent: i })}</li>)}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {state.error && <p role="alert" className="text-sm">{state.error}</p>}
      <div className="border-t border-neutral-200 pt-4">
        <LinkForm key={formKey} choices={choices} pending={pending} onSave={(d) => run(() => addMenuItemAction(storeId, menu.id, d), () => setFormKey((k) => k + 1))} />
      </div>
    </section>
  );
}

export function MenusManager({ storeId, menus, choices }: { storeId: string; menus: EditableMenu[]; choices: LinkChoices }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-6">
      {menus.map((menu) => <MenuCard key={menu.id} storeId={storeId} menu={menu} choices={choices} />)}
      <form
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const result = await createMenuAction(storeId, name);
            setError(result.error);
            if (!result.error) {
              setName("");
              router.refresh();
            }
          });
        }}
      >
        <div>
          <Label htmlFor="menu-name">Another menu (for a footer column)</Label>
          <Input id="menu-name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} placeholder="Customer service" />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>Create menu</Button>
      </form>
      {error && <p role="alert" className="text-sm">{error}</p>}
    </div>
  );
}
