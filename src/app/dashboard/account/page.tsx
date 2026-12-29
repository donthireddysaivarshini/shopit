import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { AccountSecurityForm } from "@/components/auth/account-security-form";

export default async function AccountSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const passwordChanged = Boolean((await searchParams)["password-changed"]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-medium tracking-tight text-black">Account security</h1>
          <p className="mt-1 text-sm text-neutral-500">Manage your password and active sessions.</p>
        </div>
        <Link
          href="/dashboard"
          prefetch={false}
          className="text-xs font-medium uppercase tracking-wider text-neutral-600 underline-offset-4 hover:text-black hover:underline"
        >
          Back to dashboard
        </Link>
      </div>

      <AccountSecurityForm email={user.email ?? ""} passwordChanged={passwordChanged} />
    </div>
  );
}
