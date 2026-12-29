import {
  Cormorant_Garamond, DM_Sans, Inter, Jost, Karla, Lato, Libre_Baskerville, Lora, Marcellus, Montserrat, Nunito_Sans, Playfair_Display, Poppins, Work_Sans,
} from "next/font/google";
import type { FontKey } from "../core/settings";

/**
 * The fonts a merchant can choose from. Next.js copies them into the build, so shoppers never contact
 * Google. "preload: false": a browser downloads a font only when the page uses it.
 */
const jost = Jost({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-jost" });
const dmSans = DM_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-dm-sans" });
const playfair = Playfair_Display({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-playfair-display" });
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600"], display: "swap", preload: false, variable: "--f-poppins" });
const inter = Inter({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-inter" });
const lato = Lato({ subsets: ["latin"], weight: ["400", "700"], display: "swap", preload: false, variable: "--f-lato" });
const montserrat = Montserrat({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-montserrat" });
const nunito = Nunito_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-nunito-sans" });
const workSans = Work_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-work-sans" });
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["400", "500", "600"], display: "swap", preload: false, variable: "--f-cormorant-garamond" });
const lora = Lora({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-lora" });
const baskerville = Libre_Baskerville({ subsets: ["latin"], weight: ["400", "700"], display: "swap", preload: false, variable: "--f-libre-baskerville" });
const marcellus = Marcellus({ subsets: ["latin"], weight: "400", display: "swap", preload: false, variable: "--f-marcellus" });
const karla = Karla({ subsets: ["latin"], display: "swap", preload: false, variable: "--f-karla" });

const CLASSES: Record<FontKey, string> = {
  jost: jost.variable, "dm-sans": dmSans.variable, "playfair-display": playfair.variable, poppins: poppins.variable, inter: inter.variable,
  lato: lato.variable, montserrat: montserrat.variable, "nunito-sans": nunito.variable, "work-sans": workSans.variable,
  "cormorant-garamond": cormorant.variable, lora: lora.variable, "libre-baskerville": baskerville.variable, marcellus: marcellus.variable, karla: karla.variable,
};

/** Class names that make the chosen fonts available below the element. */
export const fontClasses = (keys: FontKey[]): string => [...new Set(keys)].map((key) => CLASSES[key]).join(" ");
