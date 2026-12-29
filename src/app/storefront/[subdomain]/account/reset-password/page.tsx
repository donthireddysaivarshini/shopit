import { redirect } from "next/navigation";
import { ResetPasswordForm } from "@/components/storefront/account-forms";
import { SignInPage } from "@/components/storefront/sign-in-page";
import { getShopperFlowAction } from "@/lib/actions/shopper-auth-actions";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "New password" };

export default async function ResetPasswordPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const flow = await getShopperFlowAction(subdomain);
  if (flow?.purpose !== "SHOPPER_PASSWORD_RESET") redirect(storefrontPath(subdomain, "/account/forgot-password"));
  return (
    <SignInPage title="Choose a new password" intro={<>If <strong>{flow.email}</strong> has an account here, a code is on its way. It works for 10 minutes.</>}>
      <ResetPasswordForm param={subdomain} devCode={flow.devCode} />
    </SignInPage>
  );
}
