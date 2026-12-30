import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { ThemeEditor } from "@/components/dashboard/theme-editor/theme-editor";
import { loadEditorData } from "@/lib/themes/editor-data";
import { listThemeVersions } from "@/lib/themes/store-themes";
import { getManifest } from "@/templates/registry";
import { SimpleDesign } from "@/components/dashboard/simple-design";
import { getStorefrontUrl, storefrontHostLabel } from "@/lib/storefront-url";

/** Templates made of sections. The older ones keep the simple form below. */
async function SectionedEditor({ storeId, templateKey }: { storeId: string; templateKey: string }) {
  const visible = { storeId, status: "ACTIVE" as const, isActive: true, deletedAt: null };
  const [{ theme, choices, library }, versions, templates, product, page, policy] = await Promise.all([
    loadEditorData(storeId, templateKey),
    listThemeVersions(storeId, templateKey),
    prisma.template.findMany({ where: { isEnabled: true }, orderBy: { createdAt: "asc" }, select: { key: true, name: true } }),
    prisma.product.findFirst({ where: visible, orderBy: [{ media: { _count: "desc" } }, { createdAt: "desc" }], select: { slug: true } }),
    prisma.page.findFirst({ where: { storeId }, select: { slug: true } }),
    prisma.policyPage.findFirst({ where: { storeId, isPublished: true }, select: { slug: true } }),
  ]);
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
      choices={choices}
      library={library}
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

      <SimpleDesign store={store} />
    </div>
  );
}
