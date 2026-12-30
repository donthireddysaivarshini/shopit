import { redirect } from "next/navigation";
import { EnrolForm } from "@/components/admin/admin-login-form";
import { readEnrolment } from "@/lib/admin-auth";

export default async function AdminEnrolPage() {
  const enrolment = await readEnrolment();
  if (!enrolment) redirect("/admin/login");
  const { admin, secret } = enrolment;
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8">
        <h1 className="mb-4 text-2xl font-extrabold">Connect an authenticator app</h1>
        <EnrolForm secret={secret} uri={`otpauth://totp/${encodeURIComponent(`Shopit admin:${admin.email}`)}?secret=${secret}&issuer=${encodeURIComponent("Shopit admin")}`} />
      </div>
    </main>
  );
}
