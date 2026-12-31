import { OperationsScreen } from "@/app/first/operations-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("operations");

export default function Page() {
  return <OperationsScreen />;
}
