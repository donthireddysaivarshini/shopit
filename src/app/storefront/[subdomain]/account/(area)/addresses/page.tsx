import { AddressBook } from "@/components/storefront/account-forms";
import { requireShopper } from "@/lib/customers/guard";
import { prisma } from "@/lib/db";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";

export const metadata = { ...PRIVATE_PAGE, title: "My addresses" };

export default async function AddressesPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const { store, shopper } = await requireShopper(subdomain, "/account/addresses");
  const addresses = await prisma.customerAddress.findMany({
    where: { storeId: store.id, customerId: shopper.id }, orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    select: { id: true, label: true, recipientName: true, phone: true, addressLine: true, addressLine2: true, landmark: true, city: true, state: true, pincode: true, isDefault: true },
  });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">My addresses</h1>
      <AddressBook param={subdomain} addresses={addresses} name={shopper.name ?? ""} phone={shopper.phone ?? ""} />
    </div>
  );
}
