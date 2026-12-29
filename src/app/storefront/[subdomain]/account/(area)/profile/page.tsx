import { DeleteAccount, PasswordForm, ProfileForm } from "@/components/storefront/account-forms";
import { accountLink } from "@/components/storefront/account-styles";
import { requireShopper } from "@/lib/customers/guard";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "My details" };

export default async function ProfilePage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const { shopper } = await requireShopper(subdomain, "/account/profile");
  const { firstName, lastName, phone, acceptsMarketing } = shopper;
  const title = "mb-4 text-lg font-medium";
  return (
    <div className="max-w-xl space-y-12">
      <section>
        <h1 className="mb-1 text-2xl font-semibold">My details</h1>
        <p className="mb-6 text-sm">You sign in with {shopper.email}.</p>
        <ProfileForm param={subdomain} profile={{ firstName, lastName, phone, acceptsMarketing }} />
      </section>
      <section><h2 className={title}>Password</h2><PasswordForm param={subdomain} hasPassword={shopper.passwordHash !== null} /></section>
      <section>
        <h2 className={title}>My data</h2>
        <a href={storefrontPath(subdomain, "/account/export")} download className={accountLink}>Download everything this store keeps about me</a>
      </section>
      <section><h2 className={title}>Delete account</h2><DeleteAccount param={subdomain} /></section>
    </div>
  );
}
