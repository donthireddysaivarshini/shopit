import { notFound } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { getTemplateComponents } from "@/lib/template-registry";
import { parseStoreTheme, themeCssVars } from "@/lib/theme";
import { isSubscriptionEntitledNow } from "@/lib/entitlements";

function sanitizeHref(subdomain: string, raw: string): string {
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  if (raw.startsWith(`/storefront/${subdomain}`)) return raw;
  if (raw.startsWith("/")) return `/storefront/${subdomain}${raw}`;
  return `/storefront/${subdomain}`;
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

  if (!store || store.status === "SUSPENDED") {
    notFound();
  }

  let isStoreMember = false;
  const session = await auth();
  if (session?.user?.id) {
    const member = await prisma.storeMember.findUnique({
      where: { storeId_userId: { storeId: store.id, userId: session.user.id } },
      select: { isActive: true },
    });
    isStoreMember = Boolean(member?.isActive);
  }

  let isOwnerDraftPreview = false;
  if (store.status === "DRAFT") {
    if (!isStoreMember) {
      notFound();
    }
    isOwnerDraftPreview = true;
  }

  if (store.maintenanceMode && !isStoreMember) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 px-6 text-center">
        <div className="max-w-md rounded-2xl border border-neutral-200 bg-white p-8 shadow-lift">
          <span className="inline-block rounded-full bg-neutral-100 px-3 py-1 text-xs font-bold text-neutral-900">
            503 Maintenance
          </span>
          <h1 className="mt-4 text-xl font-extrabold text-neutral-900">{store.name} will be right back</h1>
          <p className="mt-2 text-sm text-neutral-500">
            {store.maintenanceMessage || "We are updating our store. Please check back in a few minutes."}
          </p>
        </div>
      </div>
    );
  }

  if (
    store.status === "ACTIVE" &&
    store.subscription &&
    store.subscription.status !== "PENDING" &&
    !isSubscriptionEntitledNow(store.subscription)
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 px-6 text-center">
        <div className="max-w-md rounded-2xl border border-neutral-200 bg-white p-8 shadow-lift">
          <h1 className="text-xl font-extrabold text-neutral-900">{store.name} is temporarily paused</h1>
          <p className="mt-2 text-sm text-neutral-500">
            This storefront is currently undergoing maintenance. If you are the store owner, renew your Shopit
            subscription from your dashboard.
          </p>
        </div>
      </div>
    );
  }

  const theme = parseStoreTheme(isStoreMember && store.draftTheme ? store.draftTheme : store.theme);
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
            <Link href={sanitizeHref(subdomain, store.announcementLink)} className="underline-offset-2 hover:underline">
              {store.announcementText}
            </Link>
          ) : (
            <span>{store.announcementText}</span>
          )}
        </div>
      )}

      {isOwnerDraftPreview && (
        <div className="bg-black px-4 py-2 text-center text-xs font-semibold text-neutral-950">
          Draft preview — Only you can see this store. Checkout is disabled until your store goes live.
        </div>
      )}

      {store.maintenanceMode && isStoreMember && (
        <div className="bg-neutral-900 px-4 py-1.5 text-center text-xs font-semibold text-neutral-200">
          Maintenance mode is ON — shoppers currently see a 503 maintenance notice.
        </div>
      )}

      {headerLinks.length > 0 && (
        <nav
          aria-label="Store custom navigation"
          className="border-b border-neutral-100 bg-neutral-50/70 px-6 py-2 text-xs font-semibold text-neutral-700"
        >
          <div className="mx-auto flex max-w-5xl flex-wrap justify-center gap-5">
            {headerLinks.map((item) => (
              <Link key={item.id} href={sanitizeHref(subdomain, item.url)} className="hover:text-neutral-900 hover:underline">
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
              <Link key={item.id} href={sanitizeHref(subdomain, item.url)} className="hover:text-neutral-900 hover:underline">
                {item.label}
              </Link>
            ))}
            <Link href={`/storefront/${subdomain}/track`} className="hover:text-neutral-900 hover:underline">
              Track order
            </Link>
            <Link href={`/storefront/${subdomain}/contact`} className="hover:text-neutral-900 hover:underline">
              Contact us
            </Link>
            {policies.map((p) => (
              <Link
                key={p.slug}
                href={`/storefront/${subdomain}/policies/${p.slug}`}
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
