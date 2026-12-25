import { AdvancedIndex } from "@/app/reading/advanced-index";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("advanced");

export default function Page() {
  return <AdvancedIndex />;
}
