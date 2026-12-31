import { AboutPage } from "@/app/reading/about-page";
import { isLocale } from "@/lib/i18n";
import { COPY, pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("about");

export default async function Page({ params }: PageProps<"/[lang]/about">) {
  const { lang } = await params;
  return isLocale(lang) ? <AboutPage t={COPY[lang].about} seal={COPY[lang].enter.coin} /> : null;
}
