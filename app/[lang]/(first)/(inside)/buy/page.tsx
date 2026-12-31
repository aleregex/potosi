import { BuyScreen } from "@/app/first/buy-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("buy");

export default function Page() {
  return <BuyScreen />;
}
