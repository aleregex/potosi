import { BuildersPage } from "@/app/reading/builders-page";
import { isLocale } from "@/lib/i18n";
import { COPY, pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("builders");

export default async function Page({ params }: PageProps<"/[lang]/builders">) {
  const { lang } = await params;
  return isLocale(lang) ? <BuildersPage t={COPY[lang].builders} /> : null;
}
