import { LoginForms } from "@/components/storefront/account-forms";
import { GoogleButton } from "@/components/storefront/google-button";
import { SignInPage } from "@/components/storefront/sign-in-page";
import { storeAllowsGoogle } from "@/lib/customers/google";
import { openSignInPage } from "@/lib/customers/guard";
import { safeReturnTo } from "@/lib/customers/return-to";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "Sign in" };

export default async function LoginPage({ params, searchParams }: { params: Promise<{ subdomain: string }>; searchParams: Promise<{ returnTo?: string; google?: string }> }) {
  const [{ subdomain }, sp] = await Promise.all([params, searchParams]);
  const returnTo = safeReturnTo([sp.returnTo].flat()[0]);
  const query = returnTo === "/account" ? "" : `?returnTo=${encodeURIComponent(returnTo)}`;
  const store = await openSignInPage(subdomain, `/account/login${query}`);
  return (
    <SignInPage title="Sign in">
      {(await storeAllowsGoogle(store.id)) && <GoogleButton param={subdomain} returnTo={returnTo} note={[sp.google].flat()[0]} />}
      <LoginForms param={subdomain} returnTo={returnTo} paths={{ register: storefrontPath(subdomain, `/account/register${query}`), forgot: storefrontPath(subdomain, "/account/forgot-password") }} />
    </SignInPage>
  );
}
