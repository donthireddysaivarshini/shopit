"use client";

import { useState, useTransition } from "react";
import { ImageField } from "@/components/dashboard/image-field";
import type { LibraryPhoto } from "@/components/dashboard/media-picker";
import { useKeptForm } from "@/components/dashboard/use-kept-form";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  createCategoryAction,
  deleteCategoryAction,
  reorderCategoriesAction,
  updateCategoryAction,
  type FormState,
} from "@/lib/actions/category-actions";
import { thumbnailUrl } from "@/lib/image-sizes";

export type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string | null;
  imageMediaId: string | null;
  isVisible: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  products: number;
};

const initial: FormState = { error: null };

function CategoryForm({ storeId, category, categories, library }: { storeId: string; category?: CategoryRow; categories: CategoryRow[]; library: LibraryPhoto[] }) {
  const action = category ? updateCategoryAction.bind(null, storeId, category.id) : createCategoryAction.bind(null, storeId);
  const { state, pending, onSubmit } = useKeptForm(action, initial);
  const id = (field: string) => `${category?.id ?? "new"}-${field}`;
  const [visible, setVisible] = useState(category?.isVisible ?? true);
  const hasChildren = categories.some((c) => c.parentId === category?.id);

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={id("name")}>Category name</Label>
          <Input id={id("name")} name="name" maxLength={80} defaultValue={category?.name} placeholder="Kurtas" required />
        </div>
        <div>
          <Label htmlFor={id("parent")}>Below</Label>
          <Select id={id("parent")} name="parentId" defaultValue={category?.parentId ?? ""} disabled={hasChildren}>
            <option value="">Top level</option>
            {categories
              .filter((c) => !c.parentId && c.id !== category?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>
        </div>
      </div>
      <details open={Boolean(category)}>
        <summary className="cursor-pointer text-xs font-medium text-neutral-600">Photo, description and search engines</summary>
        <div className="mt-3 space-y-3">
          <ImageField storeId={storeId} library={library} initialId={category?.imageMediaId} />
          <div>
            <Label htmlFor={id("description")}>Description</Label>
            <Textarea id={id("description")} name="description" rows={2} maxLength={2000} defaultValue={category?.description ?? ""} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={id("slug")}>Web address</Label>
              <Input id={id("slug")} name="slug" defaultValue={category?.slug} placeholder="Made from the name" />
            </div>
            <div>
              <Label htmlFor={id("seoTitle")}>Search title</Label>
              <Input id={id("seoTitle")} name="seoTitle" maxLength={120} defaultValue={category?.seoTitle ?? ""} />
            </div>
          </div>
          <div>
            <Label htmlFor={id("seoDescription")}>Search description</Label>
            <Textarea id={id("seoDescription")} name="seoDescription" rows={2} maxLength={320} defaultValue={category?.seoDescription ?? ""} />
          </div>
        </div>
      </details>
      <label className="flex items-center gap-2 text-sm text-neutral-700">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        Show in the store
        <input type="hidden" name="isVisible" value={visible ? "on" : "off"} />
      </label>
      {state.error && <p role="alert" className="text-sm text-neutral-900">{state.error}</p>}
      {state.success && <p role="status" className="text-sm text-neutral-600">{state.success}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : category ? "Save category" : "Add category"}
      </Button>
    </form>
  );
}

function DeleteCategory({ storeId, category, categories }: { storeId: string; category: CategoryRow; categories: CategoryRow[] }) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" className="text-xs underline" aria-label={`Delete ${category.name}`} onClick={() => setOpen(true)}>
        Delete
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Delete "${category.name}"?`}>
        <div className="space-y-4 text-sm text-neutral-700">
          {category.products > 0 ? (
            <div>
              <Label htmlFor={`move-${category.id}`}>Where should its {category.products} products go?</Label>
              <Select id={`move-${category.id}`} value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Choose...</option>
                {categories.filter((c) => c.id !== category.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="none">No category</option>
              </Select>
            </div>
          ) : (
            <p>No products are in it.</p>
          )}
          {error && <p role="alert">{error}</p>}
          <Button
            type="button"
            disabled={pending || (category.products > 0 && !target)}
            onClick={() =>
              start(async () => {
                const result = await deleteCategoryAction(storeId, category.id, target || undefined);
                setError(result.error);
              })
            }
          >
            Delete category
          </Button>
        </div>
      </Modal>
    </>
  );
}

export function CategoriesManager({ storeId, canWrite, categories, library }: { storeId: string; canWrite: boolean; categories: CategoryRow[]; library: LibraryPhoto[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const below = (parentId: string | null) => categories.filter((c) => c.parentId === parentId);

  function move(list: CategoryRow[], from: number, to: number) {
    const ids = list.map((c) => c.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    start(() => reorderCategoriesAction(storeId, list[0].parentId, ids));
  }

  const renderList = (list: CategoryRow[]) => (
    <ul className="space-y-2">
      {list.map((category, i) => {
        const photo = library.find((p) => p.mediaId === category.imageMediaId);
        return (
          <li key={category.id} className="rounded-xl border border-neutral-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {/* eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host */}
              {photo && <img src={thumbnailUrl(photo.url)} alt="" className="h-10 w-10 rounded object-cover" />}
              <span className="flex-1">
                <span className="font-semibold text-neutral-900">{category.name}</span>{" "}
                <span className="text-neutral-500">
                  ({category.products} products{category.isVisible ? "" : ", hidden"})
                </span>
              </span>
              {canWrite && (
                <span className="flex items-center gap-2">
                  <button type="button" aria-label={`Move ${category.name} up`} disabled={pending || i === 0} onClick={() => move(list, i, i - 1)} className="rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Move ${category.name} down`} disabled={pending || i === list.length - 1} onClick={() => move(list, i, i + 1)} className="rounded border border-neutral-300 px-2 py-1 text-xs disabled:opacity-30">↓</button>
                  <button type="button" aria-label={`Edit ${category.name}`} aria-expanded={editing === category.id} onClick={() => setEditing(editing === category.id ? null : category.id)} className="text-xs underline">
                    {editing === category.id ? "Close" : "Edit"}
                  </button>
                  <DeleteCategory storeId={storeId} category={category} categories={categories} />
                </span>
              )}
            </div>
            {editing === category.id && (
              <div className="mt-4 border-t border-neutral-200 pt-4">
                <CategoryForm storeId={storeId} category={category} categories={categories} library={library} />
              </div>
            )}
            {below(category.id).length > 0 && <div className="ml-6 mt-3">{renderList(below(category.id))}</div>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="space-y-8">
      {categories.length > 0 ? renderList(below(null)) : <p className="text-sm text-neutral-500">No categories yet.</p>}
      {canWrite && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">New category</h2>
          {/* A new key after each addition gives an empty form. */}
          <CategoryForm key={categories.length} storeId={storeId} categories={categories} library={library} />
        </section>
      )}
    </div>
  );
}
