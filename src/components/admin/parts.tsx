import type { ReactNode } from "react";

export const field = "min-h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm";
export const when = (d: Date | null | undefined) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "-");
export const dayOf = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" }) : "-");

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}
export function Table({ label, head, rows, empty }: { label: string; head: string[]; rows: ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-neutral-600">{empty}</p>;
  return (
    <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-neutral-200 text-xs text-neutral-600"><tr>{head.map((h, i) => <th key={i} className="py-2 pr-4 font-medium">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
        <tbody className="divide-y divide-neutral-100">{rows.map((cells, r) => <tr key={r}>{cells.map((cell, c) => <td key={c} className="py-2.5 pr-4 align-top">{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
export const Facts = ({ facts }: { facts: [string, ReactNode][] }) => (
  <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">{facts.map(([name, value]) => <div key={name}><dt className="text-neutral-600">{name}</dt><dd className="font-medium break-words">{value || "-"}</dd></div>)}</dl>
);
