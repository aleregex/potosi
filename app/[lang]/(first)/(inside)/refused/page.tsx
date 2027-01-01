import { RefusedScreen } from "@/app/first/refused-screen";
import { pageTitle } from "@/lib/i18n/load";
import { TestnetOnly } from "@/app/ui/testnet-only";

export const generateMetadata = pageTitle("refused");

export default function Page() {
  return <TestnetOnly><RefusedScreen /></TestnetOnly>;
}
