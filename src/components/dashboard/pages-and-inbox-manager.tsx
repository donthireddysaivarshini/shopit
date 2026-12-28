"use client";

import { useActionState, useTransition } from "react";
import Link from "next/link";
import {
  addMenuItemAction,
  deleteMenuItemAction,
  deletePageAction,
  toggleReviewApprovalAction,
  upsertPageAction,
  type ContentActionState,
} from "@/lib/actions/storefront-content-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { previewPath } from "@/lib/preview";

const initialState: ContentActionState = { error: null, success: null };

export function PagesAndInboxManager({
  storeId,
  pages,
  menuItems,
  submissions,
  reviews,
}: {
  storeId: string;
  pages: { id: string; slug: string; title: string }[];
  menuItems: { id: string; location: string; label: string; url: string }[];
  submissions: { id: string; name: string; email: string; phone: string | null; message: string; createdAt: string }[];
  reviews: { id: string; productName: string; authorName: string; rating: number; comment: string; isApproved: boolean }[];
}) {
  const [pageState, pageAction, savingPage] = useActionState(upsertPageAction.bind(null, storeId), initialState);
  const [menuState, menuAction, savingMenu] = useActionState(addMenuItemAction.bind(null, storeId), initialState);
  const [busy, startTransition] = useTransition();

  return (
    <div className="space-y-10">
      {/* CMS Pages */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-neutral-900">CMS Pages (About, Size Guide, FAQ)</h2>
        {pages.length > 0 && (
          <ul className="space-y-2">
            {pages.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
              >
                <span>
                  <strong className="text-neutral-900">{p.title}</strong>{" "}
                  <Link
                    href={previewPath(storeId, `/pages/${p.slug}`)}
                    target="_blank"
                    className="ml-2 font-mono text-xs text-brand-700 underline"
                  >
                    /pages/{p.slug}
                  </Link>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startTransition(() => deletePageAction(storeId, p.id))}
                  className="text-xs font-semibold text-neutral-900 hover:underline"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}

        <form action={pageAction} className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h3 className="text-sm font-bold text-neutral-900">Create / update storefront page</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="page-title">Title</Label>
              <Input id="page-title" name="title" placeholder="About Our Craft" required />
            </div>
            <div>
              <Label htmlFor="page-slug">Slug</Label>
              <Input id="page-slug" name="slug" placeholder="about" required />
            </div>
          </div>
          <div>
            <Label htmlFor="page-content">Content</Label>
            <textarea
              id="page-content"
              name="contentMd"
              rows={4}
              required
              placeholder="Tell customers your brand story..."
              className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>
          {pageState.error && <p className="text-xs text-neutral-900">{pageState.error}</p>}
          {pageState.success && <p className="text-xs text-neutral-900">{pageState.success}</p>}
          <Button type="submit" disabled={savingPage}>
            {savingPage ? "Saving..." : "Publish page"}
          </Button>
        </form>
      </section>

      {/* Storefront Navigation Menus */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-neutral-900">Navigation Menu Links</h2>
        {menuItems.length > 0 && (
          <ul className="space-y-2">
            {menuItems.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm"
              >
                <span>
                  <span className="mr-2 rounded bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-600">
                    {m.location}
                  </span>
                  <strong className="text-neutral-900">{m.label}</strong> →{" "}
                  <span className="font-mono text-xs text-neutral-500">{m.url}</span>
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startTransition(() => deleteMenuItemAction(storeId, m.id))}
                  className="text-xs font-semibold text-neutral-900 hover:underline"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <form action={menuAction} className="grid gap-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift sm:grid-cols-4">
          <Select name="location" defaultValue="HEADER">
            <option value="HEADER">Header bar</option>
            <option value="FOOTER">Footer</option>
          </Select>
          <Input name="label" placeholder="About Us" required />
          <Input name="url" placeholder="/pages/about" required />
          <Button type="submit" disabled={savingMenu} variant="secondary">
            + Add link
          </Button>
          {menuState.error && <p className="sm:col-span-4 text-xs text-neutral-900">{menuState.error}</p>}
          {menuState.success && <p className="sm:col-span-4 text-xs text-neutral-900">{menuState.success}</p>}
        </form>
      </section>

      {/* Contact Form Inbox */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-neutral-900">Contact Inbox ({submissions.length})</h2>
        {submissions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-200 p-6 text-sm text-neutral-500">
            No shopper inquiries yet.
          </p>
        ) : (
          <div className="space-y-2">
            {submissions.map((s) => (
              <div key={s.id} className="rounded-xl border border-neutral-200 bg-white p-4 text-sm">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-neutral-900">
                    {s.name} ({s.email})
                  </p>
                  <span className="text-xs text-neutral-400">
                    {new Date(s.createdAt).toLocaleDateString("en-IN")}
                  </span>
                </div>
                <p className="mt-1 text-neutral-700">{s.message}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Review Moderation */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-neutral-900">Product Review Moderation</h2>
        {reviews.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-200 p-6 text-sm text-neutral-500">
            No product reviews yet.
          </p>
        ) : (
          <div className="space-y-2">
            {reviews.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white p-4 text-sm"
              >
                <div>
                  <p className="font-semibold text-neutral-900">
                    {r.productName} · {r.rating}★ by {r.authorName}
                  </p>
                  <p className="text-xs text-neutral-600">{r.comment}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startTransition(() => toggleReviewApprovalAction(storeId, r.id, !r.isApproved))}
                  className="shrink-0 text-xs font-semibold text-brand-700 hover:underline"
                >
                  {r.isApproved ? "Hide review" : "Approve review"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
