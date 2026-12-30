import { notFound } from "next/navigation";
import { storefrontPath } from "@/lib/storefront-url";
import Link from "next/link";
import { getStoreByParam } from "@/lib/store-resolution";
import { prisma } from "@/lib/db";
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
  const p = await prisma.storeProfile.findUnique({ where: { storeId: store.id } });
  const address = (p?.registeredAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const place = [address.addressLine, [address.city, address.pincode].filter(Boolean).join(" "), p?.stateName].filter(Boolean).join(", ");
  const rows: [string, React.ReactNode][] = [
    ["Email", p?.supportEmail && <a href={`mailto:${p.supportEmail}`} className="underline">{p.supportEmail}</a>],
    ["Phone", p?.supportPhone && <a href={`tel:${p.supportPhone}`} className="underline">{p.supportPhone}</a>],
    ["WhatsApp", p?.whatsappNumber && <a href={`https://wa.me/${p.whatsappNumber.replace(/\D/g, "")}`} className="underline">{p.whatsappNumber}</a>],
    ["Hours", p?.supportHours],
    ["Address", place && `${p?.businessLegalName || store.name}, ${place}`],
    ["Complaints", [p?.grievanceOfficerName, p?.grievanceOfficerContact].filter(Boolean).join(", ")],
  ];

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 space-y-6">
      <div>
        <Link href={storefrontPath(subdomain)} className="text-xs font-semibold text-neutral-500 hover:underline">
          ← Back to {store.name}
        </Link>
        <h1 className="mt-3 text-3xl font-extrabold text-neutral-900">Contact {store.name}</h1>
        <p className="mt-1 text-sm text-neutral-500">Have a question about an order or product? Send us a note.</p>
      </div>
      <dl className="space-y-2 text-sm">
        {rows.filter(([, value]) => value).map(([label, value]) => <div key={label} className="flex gap-4"><dt className="w-24 shrink-0 font-semibold">{label}</dt><dd className="min-w-0 break-words">{value}</dd></div>)}
      </dl>
      <StoreContactForm subdomainParam={subdomain} />
    </div>
  );
}
