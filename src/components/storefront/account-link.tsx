import Link from "next/link";
import { getShopperSession } from "@/lib/shopper-auth";

export async function AccountLink({ storeId, subdomainParam }: { storeId: string; subdomainParam: string }) {
  const session = await getShopperSession(storeId);
  return (
    <Link href={`/storefront/${subdomainParam}/account`} className="text-sm font-medium hover:opacity-75">
      {session ? "Account" : "Sign in"}
    </Link>
  );
}
