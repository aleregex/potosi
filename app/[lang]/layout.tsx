import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { notFound } from "next/navigation";
import { CopyProvider } from "@/app/copy";
import { PollarQuestion } from "@/app/ui/pollar-question";
import { PotosiProvider } from "@/app/potosi-provider";
import { NETWORK_SCRIPT, mainnetOn, resolveMode } from "@/lib/potosi";
import { LOCALES, isLocale } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import { MAINNET_COPY } from "@/lib/i18n/mainnet";
import { THEME_SCRIPT } from "@/app/ui/theme-script";
import "../globals.css";

// IBM Plex from the files in app/fonts (latin, SIL OFL: app/fonts/OFL.txt), so the build needs no network.
const plexSerif = localFont({
  variable: "--font-plex-serif",
  src: "../fonts/ibm-plex-serif-latin-600-normal.woff2",
  weight: "600",
  adjustFontFallback: "Times New Roman",
});
// One variable file for the three weights the app uses.
const plexSans = localFont({
  variable: "--font-plex-sans",
  src: "../fonts/ibm-plex-sans-latin-wght-normal.woff2",
  weight: "400 600",
});
const plexMono = localFont({
  variable: "--font-plex-mono",
  src: [
    { path: "../fonts/ibm-plex-mono-latin-400-normal.woff2", weight: "400" },
    { path: "../fonts/ibm-plex-mono-latin-500-normal.woff2", weight: "500" },
  ],
});

export const generateStaticParams = () => LOCALES.map((lang) => ({ lang }));

/** Up to the edges of the display: only then a phone tells how much of its foot is its own, which the bar of places stays clear of. */
export const viewport: Viewport = { viewportFit: "cover" };

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  return {
    title: { default: "Potosí", template: "%s · Potosí" },
    description: isLocale(lang) ? COPY[lang].meta.description : undefined,
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <html lang={lang} data-potosi-mode={resolveMode()} className={`${plexSerif.variable} ${plexSans.variable} ${plexMono.variable}`} suppressHydrationWarning>
      <head>
        {/* The light chosen before, set before anything is painted. */}
        <script dangerouslySetInnerHTML={{ __html: mainnetOn() ? THEME_SCRIPT + ";" + NETWORK_SCRIPT : THEME_SCRIPT }} />
      </head>
      <body>
        <CopyProvider locale={lang} copy={COPY[lang]} mainnet={mainnetOn() ? MAINNET_COPY[lang] : undefined}>
          <PotosiProvider>
            {children}
            <PollarQuestion />
          </PotosiProvider>
        </CopyProvider>
      </body>
    </html>
  );
}
