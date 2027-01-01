import type { ReactNode } from "react";
import { HomeOnly } from "@/components/storefront/home-only";
import { PreviewBridge } from "@/components/storefront/preview-bridge";
import { isPreviewParam, isSharedPreviewParam } from "@/lib/preview";
import { loadThemeFrame } from "@/lib/themes/page";
import { storefrontPath } from "@/lib/storefront-url";
import { BagDrawer } from "@/templates/shared/bag-drawer";
import { CompareTray } from "@/templates/shared/card-client";
import { Header } from "@/templates/shared/headers";
import { AnnouncementBar, FloatingButtons, Footer, PageRoot } from "@/templates/shared/layout";

/** The frame of every page of a store made of sections. */
export async function ThemeShell({ store, param, notice, children }: { store: Parameters<typeof loadThemeFrame>[0]; param: string; notice: ReactNode; children: ReactNode }) {
  const { globals, sections, frame, wishlist } = await loadThemeFrame(store, param);
  const editing = isPreviewParam(param) && !isSharedPreviewParam(param);
  return (
    <PageRoot globals={globals} editing={editing} shop={{ param, storeId: store.id, wishlist, cartHref: frame.paths.cart, drawer: globals.layout.afterAdd === "drawer" }}>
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
      {globals.design === "electronics" && <CompareTray href={frame.paths.compare} />}
      {globals.layout.afterAdd === "drawer" && <BagDrawer checkoutHref={storefrontPath(param, "/checkout")} name={globals.design === "food" ? "order" : ["classic", "electronics"].includes(globals.design ?? "") ? "cart" : "bag"} />}
      <FloatingButtons globals={globals} frame={frame} />
    </PageRoot>
  );
}
