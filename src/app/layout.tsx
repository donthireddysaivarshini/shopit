import type { Metadata } from "next";
import localFont from "next/font/local";
import { connection } from "next/server";
import "./globals.css";

// Files of the project, so a build never depends on a download (src/fonts, open licences).
const plusJakarta = localFont({ src: "../fonts/plus-jakarta-sans.woff2", weight: "200 800", variable: "--font-sans-jakarta" });
const instrumentSerif = localFont({
  src: [{ path: "../fonts/instrument-serif-400.woff2", weight: "400", style: "normal" }, { path: "../fonts/instrument-serif-400-italic.woff2", weight: "400", style: "italic" }],
  adjustFontFallback: "Times New Roman", variable: "--font-serif-editorial",
});
const geistMono = localFont({ src: "../fonts/geist-mono.woff2", weight: "100 900", variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: "Shopit — Luxury Commerce Infrastructure for Indian D2C Brands",
  description:
    "Launch your online store in under 30 minutes with 0% transaction fees, BYO payment gateways, automated GST invoicing, and custom domains.",
};

/** Every page is made on request: the key for its scripts is new each time and cannot be baked into a file. */
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${instrumentSerif.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-white text-neutral-950 selection:bg-black selection:text-white">
        {children}
      </body>
    </html>
  );
}
