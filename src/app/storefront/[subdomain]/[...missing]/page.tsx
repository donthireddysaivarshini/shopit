import { notFound } from "next/navigation";

/** Any other address of a store: the "not found" page below, inside the design of the store. */
export default function MissingPage() {
  notFound();
}
