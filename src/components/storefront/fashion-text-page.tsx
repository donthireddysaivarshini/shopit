import type { getStoreByParam } from "@/lib/store-resolution";
import { storefrontPath } from "@/lib/storefront-url";
import { loadThemePage } from "@/lib/themes/page";
import { Breadcrumb } from "@/templates/fashion/listing";
import { Sections } from "@/templates/fashion/render";
import { Container, Heading, RichText } from "@/templates/fashion/ui";

type Store = NonNullable<Awaited<ReturnType<typeof getStoreByParam>>>;

/** Pages the merchant writes, and policies. */
export async function FashionTextPage({ store, param, place, title, text, updatedAt, path }: { store: Store; param: string; place: "page" | "policy"; title: string; text: string; updatedAt: Date; path: string }) {
  const { sections, ...theme } = await loadThemePage(store, param, place);
  const settings = sections.find((s) => s.type === `${place}_main`)?.settings as { width?: string; showDate?: boolean } | undefined;
  const content = (
    <Container className="pb-16">
      <Breadcrumb items={[{ name: "Home", href: storefrontPath(param) }, { name: title, href: path }]} />
      <article className={settings?.width === "wide" ? "" : "mx-auto max-w-2xl"}>
        <Heading level={1} size="lg" className="py-6">{title}</Heading>
        {place === "policy" && settings?.showDate && (
          <p className="mb-6 text-xs text-(--c-muted)">
            Last changed on <time dateTime={updatedAt.toISOString()}>{updatedAt.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })}</time>
          </p>
        )}
        <RichText text={text} className="space-y-4 leading-relaxed" />
      </article>
    </Container>
  );
  return (
    <div data-full-width>
      <Sections sections={sections} {...theme} main={{ [`${place}_main`]: content }} />
    </div>
  );
}
