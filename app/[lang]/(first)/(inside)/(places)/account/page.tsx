import { AccountScreen } from "@/app/first/account-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("account");

export default function Page() {
  return <AccountScreen />;
}
