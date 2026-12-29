import { notFound } from "next/navigation";
import { ThemeDocumentEditor } from "@/components/dashboard/theme-document-editor";
import { checkPagePermission } from "@/lib/dal";
import { getThemeForEditing } from "@/lib/themes/store-themes";
import { getManifest } from "@/templates/registry";

/** For developers and tests only: the draft as text. Merchants get the editor of Phase 6. */
export default async function ThemeDocumentPage({ params }: { params: Promise<{ storeId: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed || !getManifest(ctx.store.template.key)) notFound();
  const theme = await getThemeForEditing(storeId, ctx.store.template.key);
  return <ThemeDocumentEditor key={theme.revision} storeId={storeId} document={theme.document} revision={theme.revision} />;
}
