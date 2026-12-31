import { GetScreen } from "@/app/first/get-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("get");

export default function Page() {
  return <GetScreen />;
}
