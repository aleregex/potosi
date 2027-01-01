import { CashScreen } from "@/app/cash/cash-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("cash");

export default function Page() {
  return <CashScreen />;
}
