import Link from "next/link";
import { getActionStore } from "@/lib/request-store";
import { isSectioned, loadThemePage } from "@/lib/themes/page";
import type { SectionOf } from "@/templates/core/define";
import type { notFoundMain } from "@/templates/fashion/sections";
import { Heading, Photo } from "@/templates/fashion/ui";

/** The words come from the store's design. A page that is not found has no parameters, so the store comes from the host. */
export default async function StoreNotFound() {
  const target = await getActionStore("").catch(() => null);
  if (!target || !isSectioned(target.store)) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <h1 className="text-2xl font-semibold">This page does not exist</h1>
        <Link href="/" className="mt-6 inline-block underline">Go to the shop</Link>
      </div>
    );
  }
  const { sections } = await loadThemePage(target.store, target.path.split("/")[2], "notFound");
  const { settings: s } = sections[0] as unknown as SectionOf<typeof notFoundMain>;
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      {s.image && <Photo image={s.image} sizes="32rem" className="mb-8 aspect-video w-full" />}
      <Heading level={1} size="lg">{s.heading || "This page does not exist"}</Heading>
      {s.text && <p className="mt-4 text-(--c-muted)">{s.text}</p>}
      <form action="/search" role="search" className="mt-8 flex border-b border-(--c-text)">
        <input type="search" name="q" required minLength={2} aria-label="Search products" placeholder="Search products" className="h-12 flex-1 bg-transparent outline-none" />
        <button type="submit" className="min-h-11 px-4 text-xs">Search</button>
      </form>
      <p className="mt-8 flex justify-center gap-6 text-xs">
        <Link href="/" className="underline">Home</Link>
        <Link href="/products" className="underline">All products</Link>
      </p>
    </div>
  );
}
