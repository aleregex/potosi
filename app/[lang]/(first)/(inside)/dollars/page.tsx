import { DollarsScreen } from "@/app/first/dollars-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("dollars");

export default function Page() {
  return <DollarsScreen />;
}
