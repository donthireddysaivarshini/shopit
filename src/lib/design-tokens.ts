/**
 * Shared visual building blocks for the "bold & vibrant" design system.
 * Import these instead of re-deriving arbitrary Tailwind values per component.
 */

export const brandGradient = "bg-linear-to-br from-brand-600 via-brand-500 to-accent-500";
export const brandGradientText = "text-gradient-brand font-extrabold";

export const liftCard =
  "transition-all duration-(--duration-base) ease-out hover:-translate-y-1 hover:shadow-pop";

export const glowRing = "shadow-glow";

export const pressable = "transition-transform duration-(--duration-fast) ease-bounce active:scale-95";

export const fadeUpIn = "animate-fade-up";
export const scaleIn = "animate-scale-in";
