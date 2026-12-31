"use client";

import type { SectionOf } from "../../core/define";
import type { ThemeGlobals } from "../globals";
import type { recentlyViewed } from "../sections";
import { RecentlyViewedList } from "../shop-client";
import { ProductGrid } from "../cards";
import { Band, Heading } from "../ui";

export function RecentlyViewed({ section, globals, exclude }: { section: SectionOf<typeof recentlyViewed>; globals: ThemeGlobals; exclude?: string }) {
  const { settings: s } = section;
  return (
    <RecentlyViewedList
      limit={s.limit}
      exclude={exclude}
      render={(products) => (
        <Band id={section.id} settings={s} label={s.heading}>
          <Heading className="mb-6">{s.heading}</Heading>
          <ProductGrid products={products} globals={globals} />
        </Band>
      )}
    />
  );
}
