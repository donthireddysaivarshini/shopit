import { ForgotPasswordForm } from "@/components/storefront/account-forms";
import { SignInPage } from "@/components/storefront/sign-in-page";
import { openSignInPage } from "@/lib/customers/guard";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";

export const metadata = { ...PRIVATE_PAGE, title: "Forgot password" };

export default async function ForgotPasswordPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  await openSignInPage(subdomain, "/account/forgot-password");
  return (
    <SignInPage title="Forgot your password?" intro="We send a code to your email. With it you choose a new password.">
      <ForgotPasswordForm param={subdomain} />
    </SignInPage>
  );
}
