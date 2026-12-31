import localFont from "next/font/local";
import type { FontKey } from "../core/settings";

/**
 * The fonts a merchant can choose from. The files are part of the project (src/fonts, open licences),
 * so a build needs no download and shoppers never contact another company for a font.
 * "preload: false": a browser downloads a font only when the page uses it.
 */
const jost = localFont({ src: "../../fonts/jost.woff2", weight: "100 900", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-jost" });
const dmSans = localFont({ src: "../../fonts/dm-sans.woff2", weight: "100 1000", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-dm-sans" });
const playfairDisplay = localFont({ src: "../../fonts/playfair-display.woff2", weight: "400 900", display: "swap", preload: false, adjustFontFallback: "Times New Roman", variable: "--f-playfair-display" });
const poppins = localFont({ src: [{ path: "../../fonts/poppins-400.woff2", weight: "400" }, { path: "../../fonts/poppins-500.woff2", weight: "500" }, { path: "../../fonts/poppins-600.woff2", weight: "600" }], display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-poppins" });
const inter = localFont({ src: "../../fonts/inter.woff2", weight: "100 900", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-inter" });
const lato = localFont({ src: [{ path: "../../fonts/lato-400.woff2", weight: "400" }, { path: "../../fonts/lato-700.woff2", weight: "700" }], display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-lato" });
const montserrat = localFont({ src: "../../fonts/montserrat.woff2", weight: "100 900", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-montserrat" });
const nunitoSans = localFont({ src: "../../fonts/nunito-sans.woff2", weight: "200 1000", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-nunito-sans" });
const workSans = localFont({ src: "../../fonts/work-sans.woff2", weight: "100 900", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-work-sans" });
const cormorantGaramond = localFont({ src: "../../fonts/cormorant-garamond.woff2", weight: "300 700", display: "swap", preload: false, adjustFontFallback: "Times New Roman", variable: "--f-cormorant-garamond" });
const lora = localFont({ src: "../../fonts/lora.woff2", weight: "400 700", display: "swap", preload: false, adjustFontFallback: "Times New Roman", variable: "--f-lora" });
const libreBaskerville = localFont({ src: "../../fonts/libre-baskerville.woff2", weight: "400 700", display: "swap", preload: false, adjustFontFallback: "Times New Roman", variable: "--f-libre-baskerville" });
const marcellus = localFont({ src: [{ path: "../../fonts/marcellus-400.woff2", weight: "400" }], display: "swap", preload: false, adjustFontFallback: "Times New Roman", variable: "--f-marcellus" });
const karla = localFont({ src: "../../fonts/karla.woff2", weight: "200 800", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-karla" });
const anton = localFont({ src: [{ path: "../../fonts/anton-400.woff2", weight: "400" }], display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-anton" });
const spaceGrotesk = localFont({ src: "../../fonts/space-grotesk.woff2", weight: "300 700", display: "swap", preload: false, adjustFontFallback: "Arial", variable: "--f-space-grotesk" });

const CLASSES: Record<FontKey, string> = {
  "jost": jost.variable,
  "dm-sans": dmSans.variable,
  "playfair-display": playfairDisplay.variable,
  "poppins": poppins.variable,
  "inter": inter.variable,
  "lato": lato.variable,
  "montserrat": montserrat.variable,
  "nunito-sans": nunitoSans.variable,
  "work-sans": workSans.variable,
  "cormorant-garamond": cormorantGaramond.variable,
  "lora": lora.variable,
  "libre-baskerville": libreBaskerville.variable,
  "marcellus": marcellus.variable,
  "karla": karla.variable,
  "anton": anton.variable,
  "space-grotesk": spaceGrotesk.variable,
};

/** Class names that make the chosen fonts available below the element. */
export const fontClasses = (keys: FontKey[]): string => [...new Set(keys)].map((key) => CLASSES[key]).join(" ");
