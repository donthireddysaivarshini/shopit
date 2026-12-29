"use client";

import type { SectionOf } from "../../core/define";
import type { FashionGlobals } from "../manifest";
import type { recentlyViewed } from "../sections";
import { RecentlyViewedList } from "../shop-client";
import { Band, Heading, ProductGrid } from "../ui";

export function RecentlyViewed({ section, globals, exclude }: { section: SectionOf<typeof recentlyViewed>; globals: FashionGlobals; exclude?: string }) {
  const { settings: s } = section;
  return (
    <RecentlyViewedList
      limit={s.limit}
      exclude={exclude}
      render={(products) => (
        <Band id={section.id} settings={{ ...s, animate: false }} label={s.heading}>
          <Heading className="mb-6">{s.heading}</Heading>
          <ProductGrid products={products} globals={globals} />
        </Band>
      )}
    />
  );
}
