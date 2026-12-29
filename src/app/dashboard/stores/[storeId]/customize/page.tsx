import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { parseStoreTheme } from "@/lib/theme";
import { ThemeEditor } from "@/components/dashboard/theme-editor/theme-editor";
import { getPhotoLibrary } from "@/lib/catalog/form-data";
import { getLinkChoices } from "@/lib/link-choices";
import { getThemeForEditing, listThemeVersions } from "@/lib/themes/store-themes";
import { getManifest } from "@/templates/registry";
import { CustomizerStudio } from "@/components/dashboard/customizer-studio";
import { getStorefrontUrl, storefrontHostLabel } from "@/lib/storefront-url";

/** Templates made of sections. The older ones keep the simple form below. */
async function SectionedEditor({ storeId, templateKey }: { storeId: string; templateKey: string }) {
  const visible = { storeId, status: "ACTIVE" as const, isActive: true, deletedAt: null };
  const [theme, versions, templates, links, menus, product, page, policy] = await Promise.all([
    getThemeForEditing(storeId, templateKey),
    listThemeVersions(storeId, templateKey),
    prisma.template.findMany({ where: { isEnabled: true }, orderBy: { createdAt: "asc" }, select: { key: true, name: true } }),
    getLinkChoices(storeId),
    prisma.menu.findMany({ where: { storeId }, orderBy: { createdAt: "asc" }, select: { handle: true, name: true } }),
    prisma.product.findFirst({ where: visible, orderBy: [{ media: { _count: "desc" } }, { createdAt: "desc" }], select: { slug: true } }),
    prisma.page.findFirst({ where: { storeId }, select: { slug: true } }),
    prisma.policyPage.findFirst({ where: { storeId, isPublished: true }, select: { slug: true } }),
  ]);
  const used = [...JSON.stringify(theme.document).matchAll(/"mediaId":"([^"]+)"/g)].map((m) => m[1]);
  return (
    <ThemeEditor
      // Another template is another design: start again.
      key={templateKey}
      storeId={storeId}
      templateKey={templateKey}
      templates={templates}
      document={theme.document}
      revision={theme.revision}
      hasChanges={theme.hasChanges}
      publishedAt={theme.publishedAt?.toISOString() ?? null}
      versions={versions}
      choices={{ ...links, menus }}
      library={await getPhotoLibrary(storeId, used)}
      samplePaths={{
        home: "/", collection: "/products", search: product ? `/search?q=${encodeURIComponent(product.slug.split("-")[0].padEnd(2, "a"))}` : "/search", cart: "/cart", notFound: "/page-that-does-not-exist",
        ...(product ? { product: `/products/${product.slug}` } : {}), ...(page ? { page: `/pages/${page.slug}` } : {}), ...(policy ? { policy: `/policies/${policy.slug}` } : {}),
      }}
    />
  );
}

export default async function CustomizeStorePage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="customize store theme" />;
  }
  const { store } = ctx;
  if (getManifest(store.template.key)) return <SectionedEditor storeId={storeId} templateKey={store.template.key} />;

  const [templates, sections] = await Promise.all([
    prisma.template.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, key: true, name: true } }),
    prisma.themeSection.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" } }),
  ]);

  const activeDraftTheme = parseStoreTheme(store.draftTheme ?? store.theme);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Storefront Customiser</h1>
        <p className="mt-1 text-sm text-neutral-500">
          The preview shows your unpublished changes. Shoppers see them at{" "}
          <a href={getStorefrontUrl(store.subdomain)} target="_blank" rel="noreferrer" className="underline">
            {storefrontHostLabel(store.subdomain)}
          </a>{" "}
          only after you publish.
        </p>
      </div>

      <CustomizerStudio
        storeId={storeId}
        initialTheme={activeDraftTheme}
        templateId={store.draftTemplateId ?? store.templateId}
        productCardStyle={store.productCardStyle}
        templates={templates}
        announcementEnabled={store.announcementEnabled}
        announcementText={store.announcementText ?? ""}
        announcementLink={store.announcementLink ?? ""}
        maintenanceMode={store.maintenanceMode}
        maintenanceMessage={store.maintenanceMessage ?? ""}
        sections={sections.map((s) => ({
          id: s.id,
          type: s.type,
          title: s.title,
          isEnabled: s.isEnabled,
        }))}
      />
    </div>
  );
}
