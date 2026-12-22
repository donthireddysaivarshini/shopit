import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { parseStoreTheme } from "@/lib/theme";
import { CustomizerStudio } from "@/components/dashboard/customizer-studio";
import { getStorefrontUrl } from "@/lib/storefront-url";

export default async function CustomizeStorePage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="customize store theme" />;
  }
  const { store } = ctx;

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
          Preview drafts side-by-side at{" "}
          <a href={getStorefrontUrl(store.subdomain)} target="_blank" rel="noreferrer" className="underline">
            {store.subdomain}.shopit.app
          </a>{" "}
          before publishing live.
        </p>
      </div>

      <CustomizerStudio
        storeId={storeId}
        subdomain={store.subdomain}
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
