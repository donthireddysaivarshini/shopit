import { notFound } from "next/navigation";
import { getStoreByParam } from "@/lib/store-resolution";
import { storeMetadata } from "@/lib/storefront-seo";
import type { Metadata } from "next";
import { ThemeShell } from "@/components/storefront/theme-shell";
import { DemoNotice } from "@/components/storefront/demo-notice";
import { isDemoStore } from "@/lib/demo-stores";
import { Tags } from "@/components/storefront/tags";
import { VisitCounter } from "@/components/storefront/visit-counter";
import { loadTags } from "@/lib/tracking/load";
import { isPreviewParam, isSharedPreviewParam } from "@/lib/preview";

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

  const notice = isDemoStore(store.subdomain) && !isPreview ? <DemoNotice templateKey={store.template.key} /> : isPreview && (
        <div role="status" className="bg-black px-4 py-2 text-center text-xs font-semibold text-white in-data-in-editor:hidden">
          Preview with unpublished changes. {isSharedPreviewParam(subdomain) ? "Only people with this private link can see this page, and orders are turned off." : "Only your team can see this page, and orders are turned off."}
          {store.status !== "ACTIVE" && " Your store is not live yet."}
          {isSharedPreviewParam(subdomain) && (
            <>
              {" "}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the proxy ends the preview; a client transition would skip it */}
              <a href="/?preview=exit" className="underline">Leave the preview</a>
            </>
          )}
          {store.maintenanceMode && " Maintenance mode is on: shoppers see a notice."}
        </div>
      );

  const tags = isPreview ? null : await loadTags(store);

  return (
    <ThemeShell store={store} param={subdomain} notice={notice}>
      {children}
      {!isPreview && <VisitCounter />}
      {tags && <Tags {...tags} param={subdomain} />}
    </ThemeShell>
  );
}
