import type { ReactNode } from "react";

export function SignInPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {intro && <p className="mt-2 text-sm">{intro}</p>}
      <div className="mt-8">{children}</div>
    </div>
  );
}
