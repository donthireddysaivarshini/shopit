import { redirect } from "next/navigation";
import { VerifyForm } from "@/components/storefront/account-forms";
import { SignInPage } from "@/components/storefront/sign-in-page";
import { getShopperFlowAction } from "@/lib/actions/shopper-auth-actions";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "Enter your code" };

export default async function VerifyPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const flow = await getShopperFlowAction(subdomain);
  if (!flow || flow.purpose === "SHOPPER_PASSWORD_RESET") redirect(storefrontPath(subdomain, "/account/login"));
  return (
    <SignInPage title="Check your email" intro={<>We sent an email to <strong>{flow.email}</strong>. Enter the code from it. It works for 10 minutes.</>}>
      <VerifyForm param={subdomain} devCode={flow.devCode} />
    </SignInPage>
  );
}
