import { AdminLoginForm } from "@/components/admin/admin-login-form";

export default function AdminLoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-neutral-800 bg-white p-8 shadow-xl">
        <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Shopit Platform</p>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-900">Super-Admin Sign In</h1>
        <p className="mt-1 mb-6 text-xs text-neutral-500">
          Isolated platform operations surface. Merchant credentials are rejected here.
        </p>
        <AdminLoginForm />
      </div>
    </div>
  );
}
