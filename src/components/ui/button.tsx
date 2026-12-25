import { ButtonHTMLAttributes } from "react";
import clsx from "clsx";
import { pressable } from "@/lib/design-tokens";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "inverted" | "inverted-outline";

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-black text-white hover:bg-neutral-800 border border-black",
  secondary:
    "bg-neutral-100 text-neutral-950 hover:bg-neutral-200 border border-neutral-200",
  ghost:
    "bg-white text-neutral-950 hover:border-black border border-neutral-300",
  danger:
    "bg-neutral-950 text-white hover:bg-neutral-800 border border-black underline decoration-neutral-400 underline-offset-4",
  inverted:
    "bg-white text-black hover:bg-neutral-200 border border-white",
  "inverted-outline":
    "bg-transparent text-white hover:border-white border border-neutral-600",
};

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium tracking-tight transition-colors duration-(--duration-fast) ease-out disabled:opacity-40 disabled:cursor-not-allowed",
        pressable,
        variantClasses[variant],
        className
      )}
      {...props}
    />
  );
}
