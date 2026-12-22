import { AuthCard } from "@/components/auth/auth-card";
import { SignupForm } from "@/components/auth/signup-form";

export default function SignupPage() {
  return (
    <AuthCard title="Create your account" subtitle="Start selling online in minutes">
      <SignupForm />
    </AuthCard>
  );
}
