import type { SellerDetails } from "@/components/dashboard/seller-details-form";
import { prisma } from "@/lib/db";

/** What the store details form starts with. */
export async function loadSellerDetails(store: { id: string; name: string }): Promise<SellerDetails> {
  const [p, tax] = await Promise.all([prisma.storeProfile.findUnique({ where: { storeId: store.id } }), prisma.taxSettings.findUnique({ where: { storeId: store.id } })]);
  const address = (p?.registeredAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const gstin = tax?.gstin ?? p?.gstin ?? "";
  const said = (p?.checklistState ?? {}) as { gstAnswer?: string | null };
  return {
    storeName: store.name, businessCategory: p?.businessCategory ?? "General Retail", businessLegalName: p?.businessLegalName ?? "", addressLine: address.addressLine ?? "", city: address.city ?? "", pincode: address.pincode ?? "",
    stateCode: tax?.stateCode ?? p?.stateCode ?? "", gstRegistered: gstin ? "yes" : said.gstAnswer === "NOT_REGISTERED" ? "no" : "", gstin,
    supportEmail: p?.supportEmail ?? "", supportPhone: p?.supportPhone ?? "", whatsappNumber: p?.whatsappNumber ?? "", supportHours: p?.supportHours ?? "", grievanceOfficerName: p?.grievanceOfficerName ?? "", grievanceOfficerContact: p?.grievanceOfficerContact ?? "",
  };
}
