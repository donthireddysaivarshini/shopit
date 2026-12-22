import { ButtonHTMLAttributes } from "react";
import clsx from "clsx";
import { pressable } from "@/lib/design-tokens";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-linear-to-br from-brand-600 to-accent-500 text-white shadow-lift hover:shadow-glow hover:-translate-y-0.5",
  secondary: "bg-neutral-900 text-white hover:bg-neutral-700 hover:-translate-y-0.5",
  ghost: "bg-transparent text-neutral-900 hover:bg-neutral-100 border border-neutral-300",
  danger: "bg-linear-to-br from-red-600 to-rose-500 text-white hover:shadow-lift hover:-translate-y-0.5",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition-all duration-(--duration-fast) ease-out disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0",
        pressable,
        variantClasses[variant],
        className
      )}
      {...props}
    />
  );
}
