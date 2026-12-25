import Link from "next/link";
import { fadeUpIn, scaleIn } from "@/lib/design-tokens";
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
    <div className="relative flex min-h-screen items-center justify-center bg-neutral-50 px-4 py-12">
      <div className={clsx("w-full max-w-sm", fadeUpIn)}>
        <div className="mb-8 text-center">
          <Link href="/" className="inline-flex items-center gap-2 text-lg font-medium tracking-tight text-black">
            <span className="font-editorial italic text-2xl">Shopit</span>
          </Link>
          <h1 className="mt-4 text-2xl font-light tracking-tight text-neutral-950">{title}</h1>
          <p className="mt-1.5 text-sm text-neutral-500">{subtitle}</p>
        </div>
        <div className={clsx("rounded-xl border border-neutral-200 bg-white p-6 shadow-lift", scaleIn)}>
          {children}
        </div>
      </div>
    </div>
  );
}
