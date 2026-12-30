import { AdminLoginForm } from "@/components/admin/admin-login-form";

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8">
        <h1 className="mb-1 text-2xl font-extrabold">Shopit admin sign in</h1>
        <p className="mb-6 text-sm text-neutral-600">For the Shopit team. Merchant accounts do not work here.</p>
        <AdminLoginForm />
      </div>
    </main>
  );
}
