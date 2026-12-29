import { AuthCard } from "@/components/auth/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { sanitizeCallbackUrl } from "@/lib/auth-guards";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const smsOtpEnabled = Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID);
  const notice = sp.reset
    ? "Password updated. Sign in with your new password."
    : sp["email-changed"]
      ? "Your email address was changed. Sign in with the new one."
      : sp.error
        ? "Google sign-in did not work. Please try again or use your password."
        : null;
  return (
    <AuthCard title="Welcome back" subtitle="Sign in to manage your stores">
      <LoginForm
        notice={notice}
        callbackUrl={sanitizeCallbackUrl(sp.callbackUrl)}
        googleEnabled={googleEnabled}
        smsOtpEnabled={smsOtpEnabled}
      />
    </AuthCard>
  );
}
