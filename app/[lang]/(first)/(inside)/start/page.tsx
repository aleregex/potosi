import { StartScreen } from "@/app/first/start-screen";
import { pageTitle } from "@/lib/i18n/load";
import { TestnetOnly } from "@/app/ui/testnet-only";

export const generateMetadata = pageTitle("start");

export default function Page() {
  return <TestnetOnly><StartScreen /></TestnetOnly>;
}
