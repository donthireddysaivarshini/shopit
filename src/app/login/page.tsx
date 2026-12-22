import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string }>;
}) {
  const sp = await searchParams;
  return (
    <AuthCard title="Welcome back" subtitle="Sign in to manage your stores">
      <LoginForm resetSuccess={sp.reset === "1"} />
    </AuthCard>
  );
}
