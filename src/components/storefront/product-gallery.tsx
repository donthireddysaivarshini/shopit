"use client";

import { useState } from "react";
import clsx from "clsx";
import { ProductImage } from "@/components/storefront/product-image";

export function ProductGallery({
  images,
  alt,
  className,
}: {
  images: string[];
  alt: string;
  className?: string;
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  return (
    <div>
      <ProductImage
        src={images[selectedIndex]}
        alt={alt}
        className={className ?? "aspect-square w-full rounded-md shadow-(--store-glow)"}
      />
      {images.length > 1 && (
        <div className="mt-3 flex gap-2">
          {images.map((src, i) => (
            <button
              key={src + i}
              type="button"
              onClick={() => setSelectedIndex(i)}
              className={clsx(
                "h-16 w-16 overflow-hidden rounded-lg ring-2 transition-all duration-(--duration-fast)",
                i === selectedIndex ? "ring-(--store-primary)" : "ring-transparent opacity-70 hover:opacity-100"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- thumbnail of a user-provided image URL */}
              <img src={src} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
