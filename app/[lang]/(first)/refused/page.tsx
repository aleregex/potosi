import { RefusedScreen } from "@/app/first/refused-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("refused");

export default function Page() {
  return <RefusedScreen />;
}
