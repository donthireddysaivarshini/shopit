import { notFound } from "next/navigation";
import { storefrontPath } from "@/lib/storefront-url";
import Link from "next/link";
import { getStoreByParam } from "@/lib/store-resolution";
import { pageMetadata } from "@/lib/storefront-seo";
import { StoreContactForm } from "@/components/storefront/contact-form";

export const metadata = pageMetadata({ title: "Contact us", path: "/contact" });

export default async function StorefrontContactPage({
  params,
}: {
  params: Promise<{ subdomain: string }>;
}) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 space-y-6">
      <div>
        <Link href={storefrontPath(subdomain)} className="text-xs font-semibold text-neutral-500 hover:underline">
          ← Back to {store.name}
        </Link>
        <h1 className="mt-3 text-3xl font-extrabold text-neutral-900">Contact {store.name}</h1>
        <p className="mt-1 text-sm text-neutral-500">Have a question about an order or product? Send us a note.</p>
      </div>
      <StoreContactForm subdomainParam={subdomain} />
    </div>
  );
}
