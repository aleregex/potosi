import { cachedAccounts } from "@/app/first/accounts";
import { AccountsPage } from "@/app/first/accounts-page";
import { isLocale } from "@/lib/i18n";
import { COPY, pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("accounts");

export default async function Page({ params }: PageProps<"/[lang]/accounts">) {
  const { lang } = await params;
  if (!isLocale(lang)) return null;
  return <AccountsPage copy={COPY[lang]} locale={lang} shown={await cachedAccounts()} />;
}
