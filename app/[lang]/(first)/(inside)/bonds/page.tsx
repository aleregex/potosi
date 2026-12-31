import { BondsScreen } from "@/app/first/bonds-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("bonds");

export default function Page() {
  return <BondsScreen />;
}
