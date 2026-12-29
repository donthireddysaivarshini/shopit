import { AuthCard } from "@/components/auth/auth-card";
import { SignupForm } from "@/components/auth/signup-form";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ template?: string; callbackUrl?: string }>;
}) {
  const { template, callbackUrl } = await searchParams;
  const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  return (
    <AuthCard title="Create your account" subtitle="Start selling online in minutes">
      <SignupForm googleEnabled={googleEnabled} template={template} callbackUrl={callbackUrl} />
    </AuthCard>
  );
}
