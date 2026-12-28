import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, IBM_Plex_Serif } from "next/font/google";
import { notFound } from "next/navigation";
import { CopyProvider } from "@/app/copy";
import { PotosiProvider } from "@/app/potosi-provider";
import { resolveMode } from "@/lib/potosi";
import { LOCALES, isLocale } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import "../globals.css";

const serif = IBM_Plex_Serif({ variable: "--font-plex-serif", subsets: ["latin"], weight: "600" });
const sans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const mono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

export const generateStaticParams = () => LOCALES.map((lang) => ({ lang }));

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
    <html lang={lang} data-potosi-mode={resolveMode()} className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <CopyProvider locale={lang} copy={COPY[lang]}>
          <PotosiProvider>{children}</PotosiProvider>
        </CopyProvider>
      </body>
    </html>
  );
}
