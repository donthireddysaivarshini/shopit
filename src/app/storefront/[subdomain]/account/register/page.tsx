import { RegisterForm } from "@/components/storefront/account-forms";
import { GoogleButton } from "@/components/storefront/google-button";
import { SignInPage } from "@/components/storefront/sign-in-page";
import { storeAllowsGoogle } from "@/lib/customers/google";
import { openSignInPage } from "@/lib/customers/guard";
import { safeReturnTo } from "@/lib/customers/return-to";
import { prisma } from "@/lib/db";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "Create an account" };

export default async function RegisterPage({ params, searchParams }: { params: Promise<{ subdomain: string }>; searchParams: Promise<{ returnTo?: string; google?: string }> }) {
  const [{ subdomain }, sp] = await Promise.all([params, searchParams]);
  const returnTo = safeReturnTo([sp.returnTo].flat()[0]);
  const store = await openSignInPage(subdomain, "/account/register");
  const privacy = await prisma.policyPage.count({ where: { storeId: store.id, slug: "privacy-policy", isPublished: true } });
  return (
    <SignInPage title="Create an account" intro={`For ${store.name}. See your orders and check out faster.`}>
      {(await storeAllowsGoogle(store.id)) && <GoogleButton param={subdomain} returnTo={returnTo} />}
      <RegisterForm param={subdomain} returnTo={returnTo} loginPath={storefrontPath(subdomain, "/account/login")} privacyPath={privacy > 0 ? storefrontPath(subdomain, "/policies/privacy-policy") : null} />
    </SignInPage>
  );
}
