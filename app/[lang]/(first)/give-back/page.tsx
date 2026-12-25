import { GiveBackScreen } from "@/app/first/give-back-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("giveBack");

export default function Page() {
  return <GiveBackScreen />;
}
