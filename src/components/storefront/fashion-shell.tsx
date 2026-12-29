import type { ReactNode } from "react";
import { HomeOnly } from "@/components/storefront/home-only";
import { PreviewBridge } from "@/components/storefront/preview-bridge";
import { isPreviewParam, isSharedPreviewParam } from "@/lib/preview";
import { loadThemeFrame } from "@/lib/themes/page";
import { AnnouncementBar, FloatingButtons, Footer, Header, PageRoot } from "@/templates/fashion/layout";

/** The frame of every page of a store with the fashion template. */
export async function FashionShell({ store, param, notice, children }: { store: Parameters<typeof loadThemeFrame>[0]; param: string; notice: ReactNode; children: ReactNode }) {
  const { globals, sections, frame, wishlist } = await loadThemeFrame(store, param);
  const editing = isPreviewParam(param) && !isSharedPreviewParam(param);
  return (
    <PageRoot globals={globals} editing={editing} shop={{ param, storeId: store.id, wishlist }}>
      {editing && <PreviewBridge />}
      {notice}
      {sections.header.map((section) => {
        const s = section as never;
        if (section.type === "announcement_bar" && !section.empty) {
          const bar = <AnnouncementBar key={section.id} section={s} frame={frame} />;
          return section.settings.showOn === "home" ? <HomeOnly key={section.id} homePath={frame.paths.home}>{bar}</HomeOnly> : bar;
        }
        return section.type === "header" ? <Header key={section.id} section={s} globals={globals} frame={frame} /> : null;
      })}
      <main id="main" className="flex-1">{children}</main>
      {sections.footer.map((section) => (section.type === "footer" ? <Footer key={section.id} section={section as never} globals={globals} frame={frame} /> : null))}
      <FloatingButtons globals={globals} frame={frame} />
    </PageRoot>
  );
}
