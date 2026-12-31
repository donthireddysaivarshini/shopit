import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { imageSrcSet } from "@/lib/image-sizes";
import type { ColorScheme, ResolvedImage, ResolvedLink } from "../core/settings";
import { schemeStyle } from "./css";
import type { ThemeGlobals } from "./globals";

const SPACE = { none: 0, small: 1.5, medium: 3.5, large: 6 } as const;
type Space = keyof typeof SPACE;
const space = (size: Space) => `calc(${SPACE[size]}rem * var(--gap-section))`;

type Frame = { colorScheme: ColorScheme; paddingTop: Space; paddingBottom: Space; visibility: "all" | "desktop" | "mobile"; animate: boolean };

/** The band around a free section: colours, space, on which screens it shows. */
export function Band({ id, settings, wide = false, label, children }: { id: string; settings: Frame; wide?: boolean; label?: string; children: ReactNode }) {
  return (
    <section
      data-section={id}
      aria-label={label || undefined}
      className={clsx(settings.visibility === "desktop" && "max-md:hidden", settings.visibility === "mobile" && "md:hidden", settings.animate && "theme-reveal")}
      style={{ ...schemeStyle(settings.colorScheme), paddingTop: space(settings.paddingTop), paddingBottom: space(settings.paddingBottom) }}
    >
      {wide ? children : <Container>{children}</Container>}
    </section>
  );
}

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("mx-auto w-full max-w-(--container) px-4 md:px-6", className)}>{children}</div>;
}

export function Heading({ level = 2, size = "md", children, className }: { level?: 1 | 2 | 3; size?: "sm" | "md" | "lg" | "xl"; children: ReactNode; className?: string }) {
  if (!children) return null;
  const Tag = `h${level}` as const;
  const rem = { sm: "clamp(0.95rem, 1.2vw, 1.1rem)", md: "clamp(1.2rem, 2vw, 1.6rem)", lg: "clamp(1.6rem, 3vw, 2.4rem)", xl: "clamp(2rem, 5vw, 3.75rem)" }[size];
  return (
    <Tag className={clsx("font-(family-name:--font-heading) leading-tight font-medium text-balance", className)} style={{ fontSize: `calc(${rem} * var(--fs-scale))`, textTransform: "var(--heading-case)" as never, letterSpacing: "var(--heading-spacing)" }}>
      {children}
    </Tag>
  );
}

export function SectionTitle({ heading, subheading, link, linkLabel }: { heading: string; subheading?: string; link?: ResolvedLink | null; linkLabel?: string }) {
  if (!heading && !subheading) return null;
  return (
    <div className="mb-6 flex items-end justify-between gap-4 md:mb-8">
      <div>
        <Heading>{heading}</Heading>
        {subheading && <p className="mt-2 text-(--quiet)">{subheading}</p>}
      </div>
      {link && linkLabel && (
        <SmartLink link={link} className="shrink-0 py-2 text-[0.85em] underline underline-offset-4">
          {linkLabel}
        </SmartLink>
      )}
    </div>
  );
}

export function SmartLink({ link, className, children, label }: { link: ResolvedLink; className?: string; children: ReactNode; label?: string }) {
  if (/^(https?:|mailto:|tel:)/.test(link.href)) {
    return (
      <a href={link.href} aria-label={label} className={className} {...(link.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {children}
      </a>
    );
  }
  return (
    <Link href={link.href} aria-label={label} className={className}>
      {children}
    </Link>
  );
}

export const buttonClass = (style: "solid" | "outline", className?: string) =>
  clsx(
    "inline-flex min-h-11 items-center justify-center rounded-(--r-button) border px-7 py-2.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-40 [letter-spacing:var(--button-spacing)] [text-transform:var(--button-case)]",
    style === "solid" ? "border-(--c-primary) bg-(--c-primary) text-(--c-primary-text)" : "border-current bg-transparent text-current",
    className
  );

/** On a band in the main colour a filled button would be invisible, so it takes the colours of the text. */
export function ButtonLink({ link, label, globals, scheme = "default", className }: { link: ResolvedLink | null; label: string; globals: ThemeGlobals; scheme?: ColorScheme | "photo"; className?: string }) {
  if (!link || !label) return null;
  const inverted = scheme === "inverse" && globals.buttons.style === "solid";
  return (
    <SmartLink link={link} className={clsx(buttonClass(globals.buttons.style), inverted && "!border-(--fg) !bg-(--fg) !text-(--bg)", className)}>
      {label}
    </SmartLink>
  );
}

/** A photo with its size known in advance, so the page does not jump while it loads. */
export function Photo({ image, sizes, className, priority = false, alt, contain = false }: { image: ResolvedImage; sizes: string; className?: string; priority?: boolean; alt?: string; contain?: boolean }) {
  const srcSet = imageSrcSet(image.url);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the sizes were made at upload; photos come from any configured CDN host
    <img
      src={image.url}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt ?? image.alt}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={clsx(contain ? "object-contain" : "object-cover", className)}
      style={{ objectPosition: image.position, ...(image.blurDataUrl ? { backgroundImage: `url("${image.blurDataUrl}")`, backgroundSize: "cover" } : {}) }}
    />
  );
}

export function PhotoPlaceholder({ className, label }: { className?: string; label?: string }) {
  return (
    <div className={clsx("flex items-center justify-center bg-(--c-surface) p-4 text-center text-xs text-(--c-muted)", className)} aria-hidden={label ? undefined : true}>
      {label}
    </div>
  );
}

export function Stars({ value, label }: { value: number; label: string }) {
  return (
    <span role="img" aria-label={label} className="inline-block text-[0.95em] leading-none tracking-wider text-(--mark)">
      <span aria-hidden>{"★".repeat(Math.round(value))}<span className="opacity-30">{"★".repeat(5 - Math.round(value))}</span></span>
    </span>
  );
}

/** Plain text with **bold**, *italic*, links, lists and paragraphs. Built from React elements, so no HTML can be typed in. */
export { RichText } from "@/components/storefront/rich-text";
