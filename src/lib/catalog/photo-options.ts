import type { Prisma } from "@/generated/prisma/client";

/** What to load with a product photo to know which choices it shows. */
export const PHOTO_OPTIONS = { select: { optionValue: { select: { value: true, option: { select: { name: true } } } } } } satisfies Prisma.ProductMedia$shownForArgs;
type Linked = { shownFor: { optionValue: { value: string; option: { name: string } } }[] };

/** { Colour: "Red", "Clothing type": "Feeding" }; empty when the photo fits every variant. */
export const photoOptions = (photo: Linked): Record<string, string> => Object.fromEntries(photo.shownFor.map(({ optionValue }) => [optionValue.option.name, optionValue.value]));
