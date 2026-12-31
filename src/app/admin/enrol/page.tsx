import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { EnrolForm } from "@/components/admin/admin-login-form";
import { ADMIN_COOKIE, readEnrolment, verifyAdminToken } from "@/lib/admin-auth";

export default async function AdminEnrolPage() {
  const enrolment = await readEnrolment();
  // Right after connecting, Next.js draws this page once more. The form has to stay, because it shows the recovery codes.
  if (!enrolment && !verifyAdminToken((await cookies()).get(ADMIN_COOKIE)?.value)) redirect("/admin/login");
  const secret = enrolment?.secret ?? null;
  const uri = enrolment ? `otpauth://totp/${encodeURIComponent(`Shopit admin:${enrolment.admin.email}`)}?secret=${secret}&issuer=${encodeURIComponent("Shopit admin")}` : "";
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8">
        <h1 className="mb-4 text-2xl font-extrabold">Connect an authenticator app</h1>
        <EnrolForm secret={secret} uri={uri} />
      </div>
    </main>
  );
}
