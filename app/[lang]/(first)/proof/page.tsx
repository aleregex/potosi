import { cachedLoan, overLimitAttempt, refusedAttempt } from "@/app/first/proof";
import { ProofPage } from "@/app/first/proof-page";
import { connection } from "next/server";
import { isLocale } from "@/lib/i18n";
import { COPY, pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("proof");

/**
 * Written in the language of its address, so no shell of it can be shared by the links to its two languages.
 * It may block: it is made when it is asked for, so that what it read is never older than it says.
 */
export const instant = false;

export default async function Page({ params }: PageProps<"/[lang]/proof">) {
  const { lang } = await params;
  if (!isLocale(lang)) return null;
  // Shown on mainnet too: it says of each part which network it is from, and nothing in it is pressed.
  // Not built ahead: the host may serve a page made ahead long after its cache life, to whoever comes first.
  await connection();
  return <ProofPage copy={COPY[lang]} locale={lang} shown={await cachedLoan()} refused={refusedAttempt()} overLimit={overLimitAttempt()} />;
}
