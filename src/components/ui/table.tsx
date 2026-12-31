import clsx from "clsx";

/** "relative" keeps labels for screen readers inside the scrolling box; without it they make the whole page wider. */
export function TableContainer({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx("relative overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-lift", className)}>
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  );
}

export function TableHead({ children }: { children: React.ReactNode }) {
  return (
    <thead className="border-b border-neutral-200 bg-neutral-50 text-xs font-semibold uppercase tracking-wide text-neutral-500">
      {children}
    </thead>
  );
}

export function TableBody({ children }: { children: React.ReactNode }) {
  return <tbody className="divide-y divide-neutral-100">{children}</tbody>;
}
