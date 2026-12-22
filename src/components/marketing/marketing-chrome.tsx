import Link from "next/link";
import { Button } from "@/components/ui/button";

export function MarketingHeader() {
  return (
    <header className="relative z-10 border-b border-neutral-100 bg-white/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="text-lg font-extrabold tracking-tight text-neutral-900">
          Shopit
        </Link>
        <nav className="flex items-center gap-5 text-sm font-medium">
          <Link href="/#templates" className="hidden text-neutral-600 hover:text-neutral-900 sm:inline">
            Templates
          </Link>
          <Link href="/pricing" className="text-neutral-600 hover:text-neutral-900">
            Pricing
          </Link>
          <Link href="/storefront/demo" className="hidden text-neutral-600 hover:text-neutral-900 sm:inline">
            Live demo
          </Link>
          <Link href="/login" className="text-neutral-600 hover:text-neutral-900">
            Sign in
          </Link>
          <Link href="/signup">
            <Button>Start 14-day free trial</Button>
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-neutral-100 bg-neutral-50/70 py-10 text-xs text-neutral-500">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 sm:flex-row">
        <p className="font-medium text-neutral-700">Shopit — Built in India for modern D2C merchants.</p>
        <div className="flex flex-wrap items-center gap-5">
          <Link href="/pricing" className="hover:text-neutral-900">
            Pricing
          </Link>
          <Link href="/terms" className="hover:text-neutral-900">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-neutral-900">
            Privacy
          </Link>
          <Link href="/refund-policy" className="hover:text-neutral-900">
            Refund Policy
          </Link>
          <Link href="/acceptable-use" className="hover:text-neutral-900">
            Acceptable Use
          </Link>
          <Link href="/contact" className="hover:text-neutral-900">
            Contact
          </Link>
        </div>
      </div>
    </footer>
  );
}
