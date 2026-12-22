import Link from "next/link";
import { brandGradientText, fadeUpIn, scaleIn } from "@/lib/design-tokens";
import clsx from "clsx";

export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-neutral-50 px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 bg-linear-to-br from-brand-100 via-fuchsia-50 to-accent-500/10 blur-3xl"
      />
      <div className={clsx("w-full max-w-sm", fadeUpIn)}>
        <div className="mb-8 text-center">
          <Link href="/" className={clsx("text-2xl font-extrabold", brandGradientText)}>
            Shopit
          </Link>
          <h1 className="mt-4 text-xl font-bold text-neutral-900">{title}</h1>
          <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>
        </div>
        <div className={clsx("rounded-2xl border border-neutral-200 bg-white p-6 shadow-pop", scaleIn)}>
          {children}
        </div>
      </div>
    </div>
  );
}
