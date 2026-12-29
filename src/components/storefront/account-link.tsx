import Link from "next/link";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { storefrontPath } from "@/lib/storefront-url";

export async function AccountLink({ storeId, subdomainParam }: { storeId: string; subdomainParam: string }) {
  const session = await getAuthenticatedShopper(storeId);
  return (
    <Link href={storefrontPath(subdomainParam, "/account")} className="text-sm font-medium hover:opacity-75">
      {session ? "Account" : "Sign in"}
    </Link>
  );
}
