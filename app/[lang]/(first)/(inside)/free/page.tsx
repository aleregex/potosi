import { FreeScreen } from "@/app/first/free-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("free");

export default function Page() {
  return <FreeScreen />;
}
