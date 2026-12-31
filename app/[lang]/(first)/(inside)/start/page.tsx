import { StartScreen } from "@/app/first/start-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("start");

export default function Page() {
  return <StartScreen />;
}
