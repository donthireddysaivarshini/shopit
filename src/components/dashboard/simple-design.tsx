import type { Store } from "@/generated/prisma/client";
import { CustomizerStudio } from "@/components/dashboard/customizer-studio";
import { prisma } from "@/lib/db";
import { inTemplateOrder } from "@/lib/demo-stores";
import { readSimpleDraft } from "@/lib/themes/simple-draft";

/** Design of the templates without sections; on the design page and in the setup wizard. */
export async function SimpleDesign({ store }: { store: Store }) {
  const [templates, sections] = await Promise.all([
    prisma.template.findMany({ where: { isEnabled: true }, orderBy: { createdAt: "asc" }, select: { id: true, key: true, name: true } }),
    prisma.themeSection.findMany({ where: { storeId: store.id }, orderBy: { sortOrder: "asc" }, select: { id: true, type: true, title: true, isEnabled: true } }),
  ]);
  const { theme, extras } = readSimpleDraft(store);
  return (
    <CustomizerStudio
      storeId={store.id}
      isLive={store.status === "ACTIVE"}
      initialTheme={theme}
      templateId={store.draftTemplateId ?? store.templateId}
      templates={inTemplateOrder(templates)}
      sections={sections}
      {...extras}
      announcementText={extras.announcementText ?? ""}
      announcementLink={extras.announcementLink ?? ""}
      maintenanceMessage={extras.maintenanceMessage ?? ""}
    />
  );
}
