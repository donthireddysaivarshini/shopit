import { InputHTMLAttributes } from "react";
import clsx from "clsx";

export function Input({ className, type, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type={type}
      className={clsx(
        type === "color"
          ? "h-11 w-full cursor-pointer rounded-lg border border-neutral-300 bg-white p-1 transition-colors focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          : "w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-400 transition-colors duration-(--duration-fast) ease-out focus:border-black focus:outline-none focus:ring-1 focus:ring-black",
        className
      )}
      {...props}
    />
  );
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-neutral-600">
      {children}
    </label>
  );
}
