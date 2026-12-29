import { notFound } from "next/navigation";
import { merchantHref, storefrontPath } from "@/lib/storefront-url";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { storeMetadata } from "@/lib/storefront-seo";
import type { Metadata } from "next";
import { getTemplateComponents } from "@/lib/template-registry";
import { parseStoreTheme, themeCssVars } from "@/lib/theme";
import { FashionShell } from "@/components/storefront/fashion-shell";
import { isSectioned } from "@/lib/themes/page";
import { isPreviewParam } from "@/lib/preview";

export async function generateMetadata({ params }: { params: Promise<{ subdomain: string }> }): Promise<Metadata> {
  return storeMetadata((await params).subdomain);
}

export default async function StorefrontLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ subdomain: string }>;
}) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);

  // Members see drafts only through /preview; the proxy already answers 404 or 503 for public
  // visitors of stores that are not open, so this is a second lock, not the message.
  const isPreview = isPreviewParam(subdomain);
  if (!store || (!isPreview && store.status !== "ACTIVE")) notFound();

  const notice = isPreview && (
        <div role="status" className="bg-black px-4 py-2 text-center text-xs font-semibold text-white">
          Preview with your unpublished changes. Only your team can see this page, and orders are turned off.
          {store.status !== "ACTIVE" && " Your store is not live yet."}
          {store.maintenanceMode && " Maintenance mode is on: shoppers see a notice."}
        </div>
      );

  // Templates made of sections bring their own header, menus and footer.
  if (isSectioned(store)) {
    return (
      <FashionShell store={store} param={subdomain} notice={notice}>
        {children}
      </FashionShell>
    );
  }

  const theme = parseStoreTheme(store.theme);
  const { Layout } = getTemplateComponents(store.template.key);

  const [policies, menuItems, profile] = await Promise.all([
    prisma.policyPage.findMany({
      where: { storeId: store.id, isPublished: true },
      select: { slug: true, title: true },
      orderBy: { slug: "asc" },
    }),
    prisma.menuItem.findMany({
      where: { storeId: store.id },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.storeProfile.findUnique({
      where: { storeId: store.id },
      select: { whatsappNumber: true },
    }),
  ]);

  const headerLinks = menuItems.filter((m) => m.location === "HEADER");
  const footerLinks = menuItems.filter((m) => m.location === "FOOTER");
  const whatsappDigits = profile?.whatsappNumber?.replace(/\D/g, "") ?? "";

  return (
    <div style={themeCssVars(theme)}>
      {store.announcementEnabled && store.announcementText && (
        <div
          className="px-4 py-2 text-center text-xs font-semibold text-white"
          style={{ background: "var(--store-primary)" }}
        >
          {store.announcementLink ? (
            <Link href={merchantHref(subdomain, store.announcementLink)} className="underline-offset-2 hover:underline">
              {store.announcementText}
            </Link>
          ) : (
            <span>{store.announcementText}</span>
          )}
        </div>
      )}

      {notice}

      {headerLinks.length > 0 && (
        <nav
          aria-label="Store custom navigation"
          className="border-b border-neutral-100 bg-neutral-50/70 px-6 py-2 text-xs font-semibold text-neutral-700"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap justify-center gap-5">
            {headerLinks.map((item) => (
              <Link key={item.id} href={merchantHref(subdomain, item.url)} className="hover:text-neutral-900 hover:underline">
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      )}

      <Layout store={{ ...store, theme }} subdomainParam={subdomain}>
        {children}
      </Layout>

      {(policies.length > 0 || footerLinks.length > 0) && (
        <div className="border-t border-neutral-100 bg-neutral-50/70 px-6 py-4 text-center text-xs text-neutral-500">
          <div className="mx-auto flex max-w-5xl flex-wrap justify-center gap-4">
            {footerLinks.map((item) => (
              <Link key={item.id} href={merchantHref(subdomain, item.url)} className="hover:text-neutral-900 hover:underline">
                {item.label}
              </Link>
            ))}
            <Link href={storefrontPath(subdomain, "/track")} className="hover:text-neutral-900 hover:underline">
              Track order
            </Link>
            <Link href={storefrontPath(subdomain, "/contact")} className="hover:text-neutral-900 hover:underline">
              Contact us
            </Link>
            {policies.map((p) => (
              <Link
                key={p.slug}
                href={storefrontPath(subdomain, `/policies/${p.slug}`)}
                className="hover:text-neutral-900 hover:underline"
              >
                {p.title}
              </Link>
            ))}
          </div>
        </div>
      )}

      {whatsappDigits.length >= 10 && (
        <a
          href={`https://wa.me/${whatsappDigits}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Chat on WhatsApp"
          className="fixed right-5 bottom-5 z-40 inline-flex items-center gap-2 rounded-full bg-black px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-transform hover:scale-105 hover:bg-black"
        >
          WhatsApp Support
        </a>
      )}
    </div>
  );
}
