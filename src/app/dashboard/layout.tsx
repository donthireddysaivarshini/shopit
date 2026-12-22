import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { logoutAction } from "@/lib/actions/auth-actions";
import { brandGradientText } from "@/lib/design-tokens";
import { ToastProvider } from "@/components/ui/toast";
import clsx from "clsx";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <ToastProvider>
      <div className="min-h-screen bg-neutral-50">
        <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/80 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
            <Link href="/dashboard" className={clsx("text-lg font-extrabold", brandGradientText)}>
              Shopit
            </Link>
            <div className="flex items-center gap-4 text-sm text-neutral-600">
              <span className="hidden sm:inline">{user.email}</span>
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="font-semibold text-neutral-900 transition-colors hover:text-brand-600"
                >
                  Sign out
                </button>
              </form>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">{children}</main>
      </div>
    </ToastProvider>
  );
}
