import type { Metadata } from "next";
import Link from "next/link";
import { adminLogoutAction } from "@/lib/actions/admin-actions";
import { requireAdmin } from "@/lib/admin-auth";

export const metadata: Metadata = { title: "Shopit admin", robots: { index: false } };
const ROLE = { SUPER_ADMIN: "Super admin", SUPPORT: "Support", FINANCE: "Finance" } as Record<string, string>;

export default async function AdminAreaLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <p className="font-bold">Shopit admin</p>
          <nav aria-label="Admin" className="flex flex-1 flex-wrap gap-x-5 text-sm">
            {[["/admin", "Overview"], ["/admin/stores", "Stores"], ["/admin/plans", "Plans"], ["/admin/system", "System"], ["/admin/team", "Team and record"]].map(([href, label]) => <Link key={href} href={href} prefetch={false} className="inline-flex min-h-10 items-center hover:underline">{label}</Link>)}
          </nav>
          <p className="text-xs text-neutral-600">{admin.email}, {ROLE[admin.role] ?? admin.role}</p>
          <form action={adminLogoutAction}><button type="submit" className="min-h-10 text-sm underline">Sign out</button></form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">{children}</main>
    </div>
  );
}
