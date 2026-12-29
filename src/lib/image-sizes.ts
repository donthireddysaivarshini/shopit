/** Widths every uploaded photo is stored in (FASHION_TEMPLATE_SPECIFICATION §10). Safe for browser code. */
export const IMAGE_WIDTHS = [320, 480, 768, 1080, 1600, 2400] as const;

const STORED = /^(.*\/media\/[A-Za-z0-9_-]+\/)(\d+)\.webp$/;

/** Photos live at ".../media/<id>/<width>.webp"; the address names the largest one that exists. */
export function imageSrcSet(url: string | undefined): string | undefined {
  const match = url?.match(STORED);
  if (!match) return undefined;
  const largest = Number(match[2]);
  return IMAGE_WIDTHS.filter((w) => w <= largest)
    .map((w) => `${match[1]}${w}.webp ${w}w`)
    .join(", ");
}

/** A small version for lists and thumbnails; outside images are returned as they are. */
export function thumbnailUrl(url: string): string {
  return url.replace(STORED, `$1${IMAGE_WIDTHS[0]}.webp`);
}
