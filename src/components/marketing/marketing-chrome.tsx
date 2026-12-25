import Link from "next/link";
import { Button } from "@/components/ui/button";

export function BrandMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className={className} aria-hidden>
      <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" />
    </svg>
  );
}

export function MarketingHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="inline-flex items-center gap-2.5 text-base font-medium tracking-tight text-black">
          <BrandMark className="h-5 w-5 text-black" />
          <span>Shopit</span>
        </Link>
        <nav className="flex items-center gap-5 text-sm font-normal sm:gap-6">
          <Link href="/#how-it-works" className="hidden text-neutral-600 transition-colors hover:text-black md:inline">
            How it works
          </Link>
          <Link href="/#features" className="hidden text-neutral-600 transition-colors hover:text-black md:inline">
            Features
          </Link>
          <Link href="/#templates" className="hidden text-neutral-600 transition-colors hover:text-black sm:inline">
            Examples
          </Link>
          <Link href="/pricing" className="text-neutral-600 transition-colors hover:text-black">
            Pricing
          </Link>
          <Link href="/login" className="text-neutral-600 transition-colors hover:text-black">
            Sign in
          </Link>
          <Link href="/signup">
            <Button className="px-4 py-2 text-xs font-medium tracking-tight">
              Start free trial ↗
            </Button>
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-neutral-200 bg-white py-12 text-xs text-neutral-500">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2.5 text-neutral-900">
          <BrandMark className="h-4 w-4" />
          <p className="font-medium">Shopit — Simple online stores for Indian businesses.</p>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <Link href="/pricing" className="transition-colors hover:text-black">
            Pricing
          </Link>
          <Link href="/terms" className="transition-colors hover:text-black">
            Terms
          </Link>
          <Link href="/privacy" className="transition-colors hover:text-black">
            Privacy
          </Link>
          <Link href="/refund-policy" className="transition-colors hover:text-black">
            Refund Policy
          </Link>
          <Link href="/acceptable-use" className="transition-colors hover:text-black">
            Acceptable Use
          </Link>
          <Link href="/contact" className="transition-colors hover:text-black">
            Contact
          </Link>
        </div>
      </div>
    </footer>
  );
}
