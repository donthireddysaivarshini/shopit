import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { sanitizeCallbackUrl } from "@/lib/auth-guards";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string; callbackUrl?: string }>;
}) {
  const sp = await searchParams;
  const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const smsOtpEnabled = Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID);
  return (
    <AuthCard title="Welcome back" subtitle="Sign in to manage your stores">
      <LoginForm
        resetSuccess={sp.reset === "1"}
        callbackUrl={sanitizeCallbackUrl(sp.callbackUrl)}
        googleEnabled={googleEnabled}
        smsOtpEnabled={smsOtpEnabled}
      />
    </AuthCard>
  );
}
