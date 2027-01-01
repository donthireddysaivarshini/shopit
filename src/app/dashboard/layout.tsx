import Link from "next/link";
import { SupportBanner } from "@/components/dashboard/support-banner";
import { requireUser } from "@/lib/dal";
import { getSupportView } from "@/lib/support-view";
import { logoutAction } from "@/lib/actions/auth-actions";
import { ToastProvider } from "@/components/ui/toast";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const support = await getSupportView();
  const user = support ? { email: "Shopit support" } : await requireUser();

  return (
    <ToastProvider>
      {support && <SupportBanner until={support.expiresAt} />}
      <div className="group/page min-h-screen bg-neutral-50">
        <header className="sticky top-0 z-20 h-15 border-b border-neutral-200 bg-white/95 backdrop-blur">
          {/* The pages of a store use the whole window; lists and the account stay narrow. */}
          <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 group-has-data-store-pages/page:max-w-none sm:px-6">
            <Link href="/dashboard" className="text-lg font-medium tracking-tight text-black">
              <span className="font-editorial italic text-xl">Shopit</span>
            </Link>
            <div className="flex items-center gap-5 text-sm text-neutral-600">
              <span className="hidden font-mono text-xs text-neutral-500 sm:inline">{user.email}</span>
              {!support && <><Link
                href="/dashboard/account"
                prefetch={false}
                className="text-xs font-medium uppercase tracking-wider text-neutral-600 transition-opacity hover:text-black"
              >
                Account
              </Link>
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="text-xs font-medium uppercase tracking-wider text-black transition-opacity hover:opacity-65"
                >
                  Sign out
                </button>
              </form></>}
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10 has-data-store-pages:max-w-none has-data-store-pages:py-0 md:has-data-store-pages:pl-0">{children}</main>
      </div>
    </ToastProvider>
  );
}
