import { FreeScreen } from "@/app/first/free-screen";
import { pageTitle } from "@/lib/i18n/load";
import { TestnetOnly } from "@/app/ui/testnet-only";

export const generateMetadata = pageTitle("free");

export default function Page() {
  return <TestnetOnly><FreeScreen /></TestnetOnly>;
}
