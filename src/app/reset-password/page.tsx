import { AuthCard } from "@/components/auth/auth-card";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const sp = await searchParams;
  return (
    <AuthCard title="Choose a new password" subtitle="All existing sessions will be signed out once saved">
      <ResetPasswordForm token={sp.token ?? ""} />
    </AuthCard>
  );
}
