import { YieldScreen } from "@/app/first/yield-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("yield");

export default function Page() {
  return <YieldScreen />;
}
