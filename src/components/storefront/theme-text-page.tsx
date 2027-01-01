import type { getStoreByParam } from "@/lib/store-resolution";
import { storefrontPath } from "@/lib/storefront-url";
import { loadThemePage } from "@/lib/themes/page";
import { Breadcrumb } from "@/templates/shared/listing";
import { Sections } from "@/templates/shared/render";
import type { ResolvedImage } from "@/templates/core/settings";
import { Container, Heading, Photo, RichText } from "@/templates/shared/ui";

type Store = NonNullable<Awaited<ReturnType<typeof getStoreByParam>>>;

/** Pages the merchant writes, and policies. */
export async function ThemeTextPage({ store, param, place, title, text, updatedAt, path, photo = null }: { photo?: { image: ResolvedImage; place: string } | null; store: Store; param: string; place: "page" | "policy"; title: string; text: string; updatedAt: Date; path: string }) {
  const { sections, ...theme } = await loadThemePage(store, param, place);
  const settings = sections.find((s) => s.type === `${place}_main`)?.settings as { width?: string; showDate?: boolean } | undefined;
  const beside = photo?.place === "SIDE";
  const content = (
    <Container className="pb-16">
      <Breadcrumb items={[{ name: "Home", href: storefrontPath(param) }, { name: title, href: path }]} />
      {photo?.place === "TOP" && <Photo image={photo.image} priority sizes="100vw" className="aspect-4/3 w-full rounded-(--r-corner) md:aspect-21/9" />}
      <article className={beside ? "grid gap-8 py-6 md:grid-cols-2 md:gap-14" : settings?.width === "wide" ? "" : "mx-auto max-w-2xl"}>
        {beside && <Photo image={photo!.image} priority sizes="(min-width: 768px) 50vw, 100vw" className="h-auto w-full self-start rounded-(--r-corner) md:sticky md:top-28" />}
        <div>
        <Heading level={1} size="lg" className="py-6">{title}</Heading>
        {place === "policy" && settings?.showDate && (
          <p className="mb-6 text-xs text-(--c-muted)">
            Last changed on <time dateTime={updatedAt.toISOString()}>{updatedAt.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })}</time>
          </p>
        )}
        <RichText text={text} className="space-y-4 leading-relaxed" />
        </div>
      </article>
    </Container>
  );
  return (
    <div data-full-width>
      <Sections sections={sections} {...theme} main={{ [`${place}_main`]: content }} />
    </div>
  );
}
