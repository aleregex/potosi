import { MovementsScreen } from "@/app/first/movements-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("movements");

export default function Page() {
  return <MovementsScreen />;
}
