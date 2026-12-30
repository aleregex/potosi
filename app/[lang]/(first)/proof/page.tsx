import { cachedLoan, overLimitAttempt, refusedAttempt } from "@/app/first/proof";
import { ProofPage } from "@/app/first/proof-page";
import { isLocale } from "@/lib/i18n";
import { COPY, pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("proof");

/** Written in the language of its address, so no shell of it can be shared by the links to its two languages. It may block. */
export const instant = false;

export default async function Page({ params }: PageProps<"/[lang]/proof">) {
  const { lang } = await params;
  if (!isLocale(lang)) return null;
  return <ProofPage copy={COPY[lang]} locale={lang} shown={await cachedLoan()} refused={refusedAttempt()} overLimit={overLimitAttempt()} />;
}
